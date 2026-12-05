import * as admin from 'firebase-admin';
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import {
  executeApplyAssessmentRun,
  executeApprovePaymentSubmission,
  executeApprovePendingExpense,
  executeCloseFiscalPeriod,
  executeCreateMemberInvite,
  executeInitializeOwnerMembership,
  executePostExpense,
  executeRedeemMemberInvite,
  executeReversePayment,
  executeRevokeMemberAccess,
  executeUpsertBudgetLine,
} from './core/ledgerCore';
import type { TenantMemberDoc, TransactionalStore, TxContext } from './types';

/**
 * MK Building Manager — Sovereign Blaze Tenant Cloud Functions v2 Entrypoints
 *
 * Security Invariants Enforced:
 * - Explicit least-privilege serviceAccount (`mk-tenant-fn-sa`, E1-DEF-004)
 * - enforceAppCheck: true on EVERY callable endpoint
 * - maxInstances: 5 per function (Denial-of-Wallet protection, TM-12)
 * - Strict CORS allowlist via ALLOWED_PWA_ORIGINS env var (fail closed if empty)
 * - verifyIdToken(token, true) checking server-side token revocation
 * - Strict Hub PlatformIdToken iss/aud/sub/email_verified/non-anonymous/1h-lifetime check (E1-DEF-003)
 * - Zero Platform Hub IAM on Tenant Project (exchangePlatformToken signs tenant-locally)
 */

admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();

const TENANT_PROJECT_ID = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? '';
const TENANT_SERVICE_ACCOUNT = TENANT_PROJECT_ID
  ? `mk-tenant-fn-sa@${TENANT_PROJECT_ID}.iam.gserviceaccount.com`
  : undefined;

const ALLOWED_ORIGINS = (process.env.ALLOWED_PWA_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter((o) => /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(o));

const HUB_PROJECT_ID = (process.env.MK_HUB_PROJECT_ID ?? '').trim();

const CALLABLE_OPTS = {
  region: process.env.MK_FUNCTION_REGION ?? 'europe-west3',
  serviceAccount: TENANT_SERVICE_ACCOUNT,
  enforceAppCheck: true,
  maxInstances: 5,
  cors: ALLOWED_ORIGINS.length > 0 ? ALLOWED_ORIGINS : false,
};

function createFirestoreTransactionalStore(): TransactionalStore {
  return {
    async runTransaction<R>(fn: (tx: TxContext) => Promise<R>): Promise<R> {
      return db.runTransaction(async (fsTx) => {
        const ctx: TxContext = {
          async get<T>(collection: string, docId: string): Promise<T | null> {
            const snap = await fsTx.get(db.collection(collection).doc(docId));
            return snap.exists ? (snap.data() as T) : null;
          },
          async list<T>(collection: string, predicate?: (doc: T) => boolean): Promise<T[]> {
            const snap = await fsTx.get(db.collection(collection));
            const docs = snap.docs.map((d) => d.data() as T);
            return predicate ? docs.filter(predicate) : docs;
          },
          set<T>(collection: string, docId: string, data: T): void {
            fsTx.set(db.collection(collection).doc(docId), data as admin.firestore.DocumentData);
          },
        };
        return fn(ctx);
      });
    },
  };
}

const store = createFirestoreTransactionalStore();

async function requireVerifiedTenantUid(req: CallableRequest): Promise<string> {
  if (!req.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authenticated Tenant Firebase Auth session required.');
  }
  const authHeader = req.rawRequest.headers.authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match || !match[1]) {
    throw new HttpsError('unauthenticated', 'Missing Bearer ID token for revocation verification.');
  }
  try {
    const verified = await auth.verifyIdToken(match[1], true); // checkRevoked = true (Layer 2 revocation)
    if (verified.uid !== req.auth.uid) {
      throw new Error('UID_MISMATCH');
    }
  } catch {
    throw new HttpsError('unauthenticated', 'Session token expired or revoked.');
  }
  return req.auth.uid;
}

async function verifyHubPlatformToken(platformIdToken: string): Promise<{ uid: string; email?: string }> {
  if (!platformIdToken || !HUB_PROJECT_ID) {
    throw new HttpsError('failed-precondition', 'Missing platformIdToken or MK_HUB_PROJECT_ID config.');
  }
  const hubAppName = 'mk-hub-jwt-verifier';
  const hubApp =
    admin.apps.find((a) => a?.name === hubAppName) ??
    admin.initializeApp({ projectId: HUB_PROJECT_ID }, hubAppName);

  try {
    const decoded = await hubApp.auth().verifyIdToken(platformIdToken, false);
    const expectedIss = `https://securetoken.google.com/${HUB_PROJECT_ID}`;
    const signInProvider = decoded.firebase?.sign_in_provider ?? '';
    const tokenLifetimeSec = Number(decoded.exp) - Number(decoded.iat);

    // E1-DEF-003: Strict cross-project token assertions (fail closed)
    if (
      decoded.iss !== expectedIss ||
      decoded.aud !== HUB_PROJECT_ID ||
      !decoded.sub ||
      decoded.sub !== decoded.uid ||
      decoded.email_verified !== true ||
      signInProvider === 'anonymous' ||
      !Number.isFinite(tokenLifetimeSec) ||
      tokenLifetimeSec <= 0 ||
      tokenLifetimeSec > 3600
    ) {
      throw new Error('HUB_TOKEN_POLICY_VIOLATION');
    }
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    throw new HttpsError('unauthenticated', 'Invalid or unverified Hub PlatformIdToken.');
  }
}

/**
 * Sovereign Blaze Model A: Tenant-Local Token Exchange (Zero Hub IAM on Tenant!)
 * Verifies Hub PlatformIdToken cryptographically via Google public certs (aud == HUB_PROJECT_ID),
 * verifies active Tenant /members/{globalUid}, and mints a tenant-local custom token with TenantAuth.uid === globalUid.
 */
export const exchangePlatformToken = onCall(CALLABLE_OPTS, async (req) => {
  const hubUser = await verifyHubPlatformToken(String(req.data?.platformIdToken ?? ''));

  const memberSnap = await db.collection('members').doc(hubUser.uid).get();
  const member = memberSnap.exists ? (memberSnap.data() as TenantMemberDoc) : null;
  if (!member || member.status !== 'active') {
    throw new HttpsError('permission-denied', 'No active membership in this building.');
  }

  // Same-project local signing using Tenant's own mk-tenant-fn-sa (zero Hub IAM required)
  const tenantCustomToken = await auth.createCustomToken(hubUser.uid, {
    tenantRole: member.role,
    sessionEpoch: member.sessionEpoch,
  });
  return { tenantCustomToken, uid: hubUser.uid };
});

/**
 * One-time Sovereign Owner Bootstrap (permanently locked after first association_president initialization)
 */
export const initializeOwnerMembership = onCall(CALLABLE_OPTS, async (req) => {
  const hubUser = await verifyHubPlatformToken(String(req.data?.platformIdToken ?? ''));
  return executeInitializeOwnerMembership(store, {
    globalUid: hubUser.uid,
    fullName: String(req.data?.fullName ?? ''),
    email: hubUser.email,
  });
});

/**
 * Factor 4 Ownership Attestation Endpoint for Hardened Cloud Shell Auto-Pairing.
 * Returns a tenant-signed JWT proving this deployed project belongs to `TENANT_PROJECT_ID`
 * and is configured for `HUB_PROJECT_ID`.
 */
export const getPairingAttestation = onCall(CALLABLE_OPTS, async (req) => {
  const challenge = String(req.data?.challenge ?? '').trim();
  const buildingId = String(req.data?.buildingId ?? '').trim();
  if (!/^[a-f0-9]{32,128}$/i.test(challenge) || !buildingId || !TENANT_PROJECT_ID || !HUB_PROJECT_ID) {
    throw new HttpsError('invalid-argument', 'Valid pairing challenge, buildingId, and project configuration required.');
  }
  const attestationToken = await auth.createCustomToken(`attest:${buildingId}`, {
    purpose: 'mk_pairing_attestation',
    challenge,
    buildingId,
    tenantProjectId: TENANT_PROJECT_ID,
    hubProjectId: HUB_PROJECT_ID,
    rulesVersion: 'blaze-v1',
  });
  return {
    attestationToken,
    tenantProjectId: TENANT_PROJECT_ID,
    serviceAccount: TENANT_SERVICE_ACCOUNT ?? '',
  };
});

export const applyAssessmentRun = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeApplyAssessmentRun(store, {
    actorUid,
    assessmentRunId: String(req.data?.assessmentRunId ?? ''),
    title: String(req.data?.title ?? ''),
    billingPeriod: String(req.data?.billingPeriod ?? ''),
    dueDate: String(req.data?.dueDate ?? ''),
    liabilityClass: req.data?.liabilityClass === 'occupant_payable' ? 'occupant_payable' : 'owner_only',
    allocationMethod: req.data?.allocationMethod,
    totalTargetMinor: Number(req.data?.totalTargetMinor),
    customMapMinor: req.data?.customMapMinor,
  });
});

export const approvePaymentSubmission = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeApprovePaymentSubmission(store, {
    actorUid,
    submissionId: String(req.data?.submissionId ?? ''),
    idempotencyKey: String(req.data?.idempotencyKey ?? ''),
    postingDate: String(req.data?.postingDate ?? ''),
  });
});

export const reversePayment = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeReversePayment(store, {
    actorUid,
    paymentId: String(req.data?.paymentId ?? ''),
    reason: String(req.data?.reason ?? ''),
    postingDate: String(req.data?.postingDate ?? ''),
    idempotencyKey: String(req.data?.idempotencyKey ?? ''),
  });
});

export const postExpense = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executePostExpense(store, {
    actorUid,
    category: String(req.data?.category ?? ''),
    description: String(req.data?.description ?? ''),
    amountMinor: Number(req.data?.amountMinor),
    paymentAccountId: req.data?.paymentAccountId,
    incurredDate: String(req.data?.incurredDate ?? ''),
    idempotencyKey: String(req.data?.idempotencyKey ?? ''),
    authorizeBankOverdraft: Boolean(req.data?.authorizeBankOverdraft),
    overdraftReason: req.data?.overdraftReason ? String(req.data.overdraftReason) : undefined,
  });
});

export const approvePendingExpense = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeApprovePendingExpense(store, {
    actorUid,
    expenseId: String(req.data?.expenseId ?? ''),
    idempotencyKey: String(req.data?.idempotencyKey ?? ''),
  });
});

export const upsertBudgetLine = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeUpsertBudgetLine(store, {
    actorUid,
    fiscalYear: String(req.data?.fiscalYear ?? ''),
    category: String(req.data?.category ?? ''),
    plannedMinor: Number(req.data?.plannedMinor),
  });
});

export const closeFiscalPeriod = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeCloseFiscalPeriod(store, {
    actorUid,
    periodId: String(req.data?.periodId ?? ''),
  });
});

export const createMemberInvite = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeCreateMemberInvite(store, {
    actorUid,
    intendedRole: req.data?.intendedRole,
    unitIds: Array.isArray(req.data?.unitIds) ? req.data.unitIds.map(String) : [],
    maxUses: req.data?.maxUses !== undefined ? Number(req.data.maxUses) : undefined,
    ttlHours: req.data?.ttlHours !== undefined ? Number(req.data.ttlHours) : undefined,
    requiresAdminApproval: Boolean(req.data?.requiresAdminApproval),
  });
});

export const redeemMemberInvite = onCall(CALLABLE_OPTS, async (req) => {
  // New invitees authenticate with their verified Hub PlatformIdToken before first tenant sign-in
  const hubUser = await verifyHubPlatformToken(String(req.data?.platformIdToken ?? ''));
  return executeRedeemMemberInvite(store, {
    globalUid: hubUser.uid,
    fullName: String(req.data?.fullName ?? ''),
    inviteCode: String(req.data?.inviteCode ?? ''),
  });
});

export const revokeMemberAccess = onCall(CALLABLE_OPTS, async (req) => {
  const actorUid = await requireVerifiedTenantUid(req);
  return executeRevokeMemberAccess(store, {
    actorUid,
    targetUid: String(req.data?.targetUid ?? ''),
    reason: String(req.data?.reason ?? ''),
    onAfterCommitRevokeTokens: async (targetUid) => {
      await auth.revokeRefreshTokens(targetUid);
    },
  });
});
