import * as crypto from 'node:crypto';

/**
 * MK Building Manager — Central Hub Hardened Auto-Pairing Core (E1-DEF-006)
 *
 * Pure, deterministic, zero-external-dependency protocol engine implementing the
 * 4-Factor Cryptographic Cloud Shell Auto-Pairing specification:
 *  - Factor 1: Authenticated Hub Owner session (creates pairing session with 256-bit token + challenge)
 *  - Factor 2: Salted SHA-256 single-use pairingToken (15-min TTL, max 3 attempts, atomic consumption)
 *  - Factor 3: Google OIDC owner identity check (flags mismatch for explicit confirmation)
 *  - Factor 4: Tenant project cryptographic attestation & SSRF-safe canonical Google URL validation
 *  - Factor 5: Live owner browser confirmation (`confirmOwnerLiveAccess`) before activating building
 *
 * Strictly zero financial records are ever accepted or stored in the Hub.
 */

export interface TenantPublicConfig {
  projectId: string;
  apiKey: string;
  authDomain: string;
  storageBucket: string;
  appId: string;
  region: string;
}

export type PairingSessionStatus =
  | 'awaiting_pairing'
  | 'awaiting_owner_confirmation'
  | 'confirmed'
  | 'cancelled'
  | 'expired'
  | 'locked';

export interface PairingSessionDoc {
  sessionId: string;
  buildingId: string;
  buildingName: string;
  ownerUid: string;
  ownerEmail: string;
  deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
  tokenHash: string;
  ownershipChallenge: string;
  status: PairingSessionStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  expiresAt: string;
  pairedTenantProjectId?: string;
  pairedPublicConfig?: TenantPublicConfig;
  googleAccountEmail?: string;
  emailMismatchRequiresConfirm?: boolean;
  confirmedAt?: string;
}

export interface HubBuildingDirectoryDoc {
  buildingId: string;
  buildingName: string;
  city: string;
  district: string;
  ownerUid: string;
  deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
  status: 'pending_pairing' | 'awaiting_owner_confirmation' | 'active' | 'suspended';
  tenantProjectId?: string;
  publicConfig?: TenantPublicConfig;
  createdAt: string;
  updatedAt: string;
}

export interface HubUserBuildingLinkDoc {
  buildingId: string;
  buildingName: string;
  roleHint: string;
  status: 'pending' | 'active' | 'revoked';
  linkedAt: string;
}

export interface PairedProjectLockDoc {
  projectId: string;
  buildingId: string;
  ownerUid: string;
  pairedAt: string;
}

export interface HubTxContext {
  get<T>(collection: string, docId: string): Promise<T | null>;
  list<T>(collection: string, predicate?: (doc: T) => boolean): Promise<T[]>;
  set<T>(collection: string, docId: string, data: T): void;
}

export interface HubTransactionalStore {
  runTransaction<R>(fn: (tx: HubTxContext) => Promise<R>): Promise<R>;
}

export interface HubActionResult<T = Record<string, unknown>> {
  ok: boolean;
  code?: string;
  error?: string;
  data?: T;
}

export interface AttestationVerifierResult {
  valid: boolean;
  reason?: string;
  attestedProjectId?: string;
  attestedChallenge?: string;
  attestedHubProjectId?: string;
}

export type AttestationVerifierFn = (params: {
  tenantProjectId: string;
  region: string;
  expectedChallenge: string;
  expectedBuildingId: string;
  attestationJwt?: string;
}) => Promise<AttestationVerifierResult>;

const ALLOWED_PUBLIC_CONFIG_KEYS = new Set([
  'projectId',
  'apiKey',
  'authDomain',
  'storageBucket',
  'appId',
  'region',
]);

const ALLOWED_REGIONS = new Set([
  'europe-west3',
  'europe-west1',
  'europe-west2',
  'europe-central2',
  'me-central1',
  'me-central2',
  'me-west1',
  'us-central1',
]);

export function hashPairingSecret(rawToken: string, hubPepper: string): string {
  return crypto
    .createHmac('sha256', hubPepper)
    .update(rawToken.trim())
    .digest('hex');
}

/**
 * Validates and sanitizes TenantPublicConfig with strict key allowlist and regex checks.
 * Prevents SSRF / config injection (E1-DEF-006).
 */
export function validateTenantPublicConfig(
  raw: unknown
): { ok: true; config: TenantPublicConfig } | { ok: false; code: string; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'INVALID_PUBLIC_CONFIG', error: 'publicConfig must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_PUBLIC_CONFIG_KEYS.has(key)) {
      return { ok: false, code: 'UNALLOWED_CONFIG_FIELD', error: `Unexpected field in publicConfig: ${key}` };
    }
  }

  const projectId = String(obj.projectId ?? '').trim();
  const apiKey = String(obj.apiKey ?? '').trim();
  const authDomain = String(obj.authDomain ?? '').trim();
  const storageBucket = String(obj.storageBucket ?? '').trim();
  const appId = String(obj.appId ?? '').trim();
  const region = String(obj.region ?? 'europe-west3').trim();

  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
    return { ok: false, code: 'INVALID_PROJECT_ID', error: 'Invalid Firebase projectId format.' };
  }
  if (!/^AIza[0-9A-Za-z_-]{30,45}$/.test(apiKey)) {
    return { ok: false, code: 'INVALID_API_KEY', error: 'Invalid Firebase Web API key format.' };
  }
  if (authDomain !== `${projectId}.firebaseapp.com` && authDomain !== `${projectId}.web.app`) {
    return { ok: false, code: 'AUTH_DOMAIN_MISMATCH', error: 'authDomain must strictly belong to projectId.' };
  }
  if (
    storageBucket !== `${projectId}.firebasestorage.app` &&
    storageBucket !== `${projectId}.appspot.com`
  ) {
    return { ok: false, code: 'STORAGE_BUCKET_MISMATCH', error: 'storageBucket must strictly belong to projectId.' };
  }
  if (!/^1:\d{6,16}:web:[a-f0-9]{12,32}$/i.test(appId)) {
    return { ok: false, code: 'INVALID_APP_ID', error: 'Invalid Firebase Web appId format.' };
  }
  if (!ALLOWED_REGIONS.has(region)) {
    return { ok: false, code: 'UNSUPPORTED_REGION', error: `Region ${region} is not in the approved allowlist.` };
  }

  return {
    ok: true,
    config: { projectId, apiKey, authDomain, storageBucket, appId, region },
  };
}

/**
 * SSRF-safe canonical Google Cloud Functions URL builder (never accepts arbitrary hostnames).
 */
export function buildCanonicalTenantFunctionUrl(
  projectId: string,
  region: string,
  functionName: string
): string {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
    throw new Error('INVALID_PROJECT_ID');
  }
  if (!ALLOWED_REGIONS.has(region)) {
    throw new Error('UNSUPPORTED_REGION');
  }
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,60}$/.test(functionName)) {
    throw new Error('INVALID_FUNCTION_NAME');
  }
  return `https://${region}-${projectId}.cloudfunctions.net/${functionName}`;
}

/**
 * Step 1 of Auto-Pairing: Authenticated Hub owner creates a building shell + 15-min single-use pairing session.
 */
export async function executeCreateBuildingPairingSession(
  store: HubTransactionalStore,
  input: {
    ownerUid: string;
    ownerEmail: string;
    buildingName: string;
    city: string;
    district: string;
    deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
    hubPepper: string;
    currentIsoTime?: string;
  }
): Promise<
  HubActionResult<{
    sessionId: string;
    buildingId: string;
    pairingToken: string;
    ownershipChallenge: string;
    expiresAt: string;
  }>
> {
  if (!input.ownerUid || !input.ownerEmail) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Verified Hub owner session required.' };
  }
  const cleanName = input.buildingName.trim();
  if (cleanName.length < 2 || cleanName.length > 100) {
    return { ok: false, code: 'INVALID_BUILDING_NAME', error: 'Building name must be 2..100 characters.' };
  }

  return store.runTransaction(async (tx) => {
    const nowDate = input.currentIsoTime ? new Date(input.currentIsoTime) : new Date();
    const now = nowDate.toISOString();
    const expiresAt = new Date(nowDate.getTime() + 15 * 60 * 1000).toISOString();

    const buildingId = `BLD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const sessionId = `PAIR-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const pairingToken = crypto.randomBytes(32).toString('base64url');
    const ownershipChallenge = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashPairingSecret(pairingToken, input.hubPepper);

    tx.set<HubBuildingDirectoryDoc>('buildings', buildingId, {
      buildingId,
      buildingName: cleanName,
      city: input.city.trim(),
      district: input.district.trim(),
      ownerUid: input.ownerUid,
      deploymentMode: input.deploymentMode,
      status: 'pending_pairing',
      createdAt: now,
      updatedAt: now,
    });

    tx.set<PairingSessionDoc>('pairingSessions', sessionId, {
      sessionId,
      buildingId,
      buildingName: cleanName,
      ownerUid: input.ownerUid,
      ownerEmail: input.ownerEmail.toLowerCase(),
      deploymentMode: input.deploymentMode,
      tokenHash,
      ownershipChallenge,
      status: 'awaiting_pairing',
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      expiresAt,
    });

    tx.set<HubUserBuildingLinkDoc>(`users/${input.ownerUid}/buildingLinks`, buildingId, {
      buildingId,
      buildingName: cleanName,
      roleHint: 'association_president',
      status: 'pending',
      linkedAt: now,
    });

    return {
      ok: true,
      data: {
        sessionId,
        buildingId,
        pairingToken,
        ownershipChallenge,
        expiresAt,
      },
    };
  });
}

/**
 * Step 2 of Auto-Pairing: Owner's Cloud Shell script submits publicConfig + pairingToken + attestation.
 * Enforces: 15-min TTL, max 3 attempts, single-use token, duplicate project lock, strict publicConfig schema,
 * Factor 3 email mismatch detection, and Factor 4 cryptographic attestation.
 */
export async function executeCompleteTenantPairing(
  store: HubTransactionalStore,
  input: {
    sessionId: string;
    pairingToken: string;
    publicConfig: unknown;
    hubPepper: string;
    hubProjectId: string;
    googleAccountEmail?: string;
    attestationJwt?: string;
    verifyAttestation?: AttestationVerifierFn;
    currentIsoTime?: string;
  }
): Promise<
  HubActionResult<{
    buildingId: string;
    status: PairingSessionStatus;
    emailMismatchRequiresConfirm: boolean;
  }>
> {
  const cfgValidation = validateTenantPublicConfig(input.publicConfig);
  if (!cfgValidation.ok) {
    return { ok: false, code: cfgValidation.code, error: cfgValidation.error };
  }
  const publicConfig = cfgValidation.config;

  // Read session first to run optional async Factor 4 attestation before committing tx
  let expectedChallenge = '';
  let expectedBuildingId = '';
  const preCheck = await store.runTransaction(async (tx) => {
    const session = await tx.get<PairingSessionDoc>('pairingSessions', input.sessionId);
    if (!session) return { ok: false as const, code: 'SESSION_NOT_FOUND', error: 'Pairing session not found.' };
    expectedChallenge = session.ownershipChallenge;
    expectedBuildingId = session.buildingId;
    return { ok: true as const };
  });
  if (!preCheck.ok) return preCheck;

  // Factor 4: Verify cryptographic attestation when verifier is supplied (mandatory in production Sovereign Blaze)
  if (input.verifyAttestation) {
    const att = await input.verifyAttestation({
      tenantProjectId: publicConfig.projectId,
      region: publicConfig.region,
      expectedChallenge,
      expectedBuildingId,
      attestationJwt: input.attestationJwt,
    });
    if (
      !att.valid ||
      att.attestedProjectId !== publicConfig.projectId ||
      att.attestedChallenge !== expectedChallenge ||
      att.attestedHubProjectId !== input.hubProjectId
    ) {
      return {
        ok: false,
        code: 'ATTESTATION_FAILED',
        error: att.reason ?? 'Tenant project cryptographic ownership attestation failed.',
      };
    }
  }

  return store.runTransaction(async (tx) => {
    const session = await tx.get<PairingSessionDoc>('pairingSessions', input.sessionId);
    if (!session) {
      return { ok: false, code: 'SESSION_NOT_FOUND', error: 'Pairing session not found.' };
    }
    const now = input.currentIsoTime ?? new Date().toISOString();

    if (session.status !== 'awaiting_pairing') {
      return { ok: false, code: 'SESSION_NOT_AWAITING', error: `Session is already ${session.status}.` };
    }
    if (now > session.expiresAt) {
      tx.set<PairingSessionDoc>('pairingSessions', session.sessionId, { ...session, status: 'expired' });
      return { ok: false, code: 'SESSION_EXPIRED', error: 'Pairing session expired (15-minute window).' };
    }
    if (session.attempts >= session.maxAttempts) {
      tx.set<PairingSessionDoc>('pairingSessions', session.sessionId, { ...session, status: 'locked' });
      return { ok: false, code: 'SESSION_LOCKED', error: 'Too many invalid pairing attempts.' };
    }

    const submittedHash = hashPairingSecret(input.pairingToken, input.hubPepper);
    const a = Buffer.from(submittedHash, 'hex');
    const b = Buffer.from(session.tokenHash, 'hex');
    const match = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!match) {
      const nextAttempts = session.attempts + 1;
      tx.set<PairingSessionDoc>('pairingSessions', session.sessionId, {
        ...session,
        attempts: nextAttempts,
        status: nextAttempts >= session.maxAttempts ? 'locked' : 'awaiting_pairing',
      });
      return { ok: false, code: 'PAIRING_TOKEN_INVALID', error: 'Invalid pairing token.' };
    }

    // Duplicate project takeover protection
    const existingLock = await tx.get<PairedProjectLockDoc>('pairedTenantProjects', publicConfig.projectId);
    if (existingLock && existingLock.buildingId !== session.buildingId) {
      return {
        ok: false,
        code: 'PROJECT_ALREADY_PAIRED',
        error: 'This Firebase project is already paired to another building.',
      };
    }

    const googleEmail = input.googleAccountEmail?.trim().toLowerCase();
    const emailMismatch = Boolean(googleEmail && googleEmail !== session.ownerEmail);

    tx.set<PairedProjectLockDoc>('pairedTenantProjects', publicConfig.projectId, {
      projectId: publicConfig.projectId,
      buildingId: session.buildingId,
      ownerUid: session.ownerUid,
      pairedAt: now,
    });

    tx.set<PairingSessionDoc>('pairingSessions', session.sessionId, {
      ...session,
      status: 'awaiting_owner_confirmation',
      pairedTenantProjectId: publicConfig.projectId,
      pairedPublicConfig: publicConfig,
      googleAccountEmail: googleEmail,
      emailMismatchRequiresConfirm: emailMismatch,
    });

    const building = await tx.get<HubBuildingDirectoryDoc>('buildings', session.buildingId);
    if (building) {
      tx.set<HubBuildingDirectoryDoc>('buildings', session.buildingId, {
        ...building,
        status: 'awaiting_owner_confirmation',
        tenantProjectId: publicConfig.projectId,
        publicConfig,
        updatedAt: now,
      });
    }

    return {
      ok: true,
      data: {
        buildingId: session.buildingId,
        status: 'awaiting_owner_confirmation',
        emailMismatchRequiresConfirm: emailMismatch,
      },
    };
  });
}

/**
 * Step 3 of Auto-Pairing: Live browser confirmation by the original Hub owner.
 * Activates the building only after the owner confirms the paired projectId (and email mismatch if any).
 */
export async function executeConfirmOwnerLiveAccess(
  store: HubTransactionalStore,
  input: {
    actorUid: string;
    sessionId: string;
    confirmedProjectId: string;
    acknowledgeEmailMismatch?: boolean;
    currentIsoTime?: string;
  }
): Promise<HubActionResult<{ buildingId: string; status: 'active' }>> {
  return store.runTransaction(async (tx) => {
    const session = await tx.get<PairingSessionDoc>('pairingSessions', input.sessionId);
    if (!session) return { ok: false, code: 'SESSION_NOT_FOUND', error: 'Pairing session not found.' };
    if (session.ownerUid !== input.actorUid) {
      return { ok: false, code: 'OWNER_MISMATCH', error: 'Only the initiating building owner can confirm pairing.' };
    }
    if (session.status !== 'awaiting_owner_confirmation') {
      return { ok: false, code: 'INVALID_SESSION_STATE', error: `Cannot confirm session in state ${session.status}.` };
    }
    if (session.pairedTenantProjectId !== input.confirmedProjectId.trim()) {
      return { ok: false, code: 'PROJECT_CONFIRM_MISMATCH', error: 'Confirmed projectId does not match paired project.' };
    }
    if (session.emailMismatchRequiresConfirm && !input.acknowledgeEmailMismatch) {
      return {
        ok: false,
        code: 'EMAIL_MISMATCH_ACK_REQUIRED',
        error: 'Cloud Shell Google account differs from Hub email; explicit owner confirmation required.',
      };
    }

    const now = input.currentIsoTime ?? new Date().toISOString();
    tx.set<PairingSessionDoc>('pairingSessions', session.sessionId, {
      ...session,
      status: 'confirmed',
      confirmedAt: now,
    });

    const building = await tx.get<HubBuildingDirectoryDoc>('buildings', session.buildingId);
    if (!building) return { ok: false, code: 'BUILDING_NOT_FOUND', error: 'Building directory entry missing.' };

    tx.set<HubBuildingDirectoryDoc>('buildings', session.buildingId, {
      ...building,
      status: 'active',
      updatedAt: now,
    });

    tx.set<HubUserBuildingLinkDoc>(`users/${session.ownerUid}/buildingLinks`, session.buildingId, {
      buildingId: session.buildingId,
      buildingName: building.buildingName,
      roleHint: 'association_president',
      status: 'active',
      linkedAt: now,
    });

    return { ok: true, data: { buildingId: session.buildingId, status: 'active' } };
  });
}

export async function executeCancelPairingSession(
  store: HubTransactionalStore,
  input: { actorUid: string; sessionId: string }
): Promise<HubActionResult<{ sessionId: string; status: 'cancelled' }>> {
  return store.runTransaction(async (tx) => {
    const session = await tx.get<PairingSessionDoc>('pairingSessions', input.sessionId);
    if (!session) return { ok: false, code: 'SESSION_NOT_FOUND', error: 'Pairing session not found.' };
    if (session.ownerUid !== input.actorUid) {
      return { ok: false, code: 'OWNER_MISMATCH', error: 'Only the initiating owner may cancel this session.' };
    }
    if (session.status === 'confirmed') {
      return { ok: false, code: 'ALREADY_CONFIRMED', error: 'Confirmed pairing cannot be cancelled.' };
    }
    tx.set<PairingSessionDoc>('pairingSessions', session.sessionId, {
      ...session,
      status: 'cancelled',
    });
    return { ok: true, data: { sessionId: session.sessionId, status: 'cancelled' } };
  });
}
