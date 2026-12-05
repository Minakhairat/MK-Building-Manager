import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import {
  buildCanonicalTenantFunctionUrl,
  executeCancelPairingSession,
  executeCompleteTenantPairing,
  executeConfirmOwnerLiveAccess,
  executeCreateBuildingPairingSession,
  type HubBuildingDirectoryDoc,
  type HubTransactionalStore,
  type HubTxContext,
} from '../../src/pairingCore';

/**
 * MK Building Manager — Central Hub Cloud Functions v2 Entrypoints
 *
 * Strictly manages Global Identity directory and Sovereign Building Auto-Pairing.
 * ZERO customer-building financial records, receipts, or IAM keys ever touch this project.
 */

const hubApp = admin.initializeApp();
const HUB_DB_ID = (process.env.MK_HUB_FIRESTORE_DATABASE_ID ?? '').trim();
const db = HUB_DB_ID && HUB_DB_ID !== '(default)' ? getFirestore(hubApp, HUB_DB_ID) : getFirestore(hubApp);

const HUB_PROJECT_ID = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? '';
const HUB_PAIRING_PEPPER = (process.env.MK_HUB_PAIRING_PEPPER ?? '').trim();
const ALLOWED_ORIGINS = (process.env.ALLOWED_PWA_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter((o) => /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(o));

const HUB_CALLABLE_OPTS = {
  region: process.env.MK_HUB_REGION ?? 'europe-west3',
  enforceAppCheck: true,
  maxInstances: 10,
  cors: ALLOWED_ORIGINS.length > 0 ? ALLOWED_ORIGINS : false,
};

function createHubStore(): HubTransactionalStore {
  return {
    async runTransaction<R>(fn: (tx: HubTxContext) => Promise<R>): Promise<R> {
      return db.runTransaction(async (fsTx) => {
        const ctx: HubTxContext = {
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

const hubStore = createHubStore();

function requireHubUser(req: CallableRequest): { uid: string; email: string } {
  if (!req.auth?.uid || !req.auth.token?.email || req.auth.token.email_verified !== true) {
    throw new HttpsError('unauthenticated', 'Verified Hub email session required.');
  }
  return { uid: req.auth.uid, email: String(req.auth.token.email) };
}

function requireHubPepper(): string {
  if (!HUB_PAIRING_PEPPER || HUB_PAIRING_PEPPER.length < 32) {
    throw new HttpsError('failed-precondition', 'MK_HUB_PAIRING_PEPPER secret is not configured.');
  }
  return HUB_PAIRING_PEPPER;
}

export const createBuildingPairingSession = onCall(HUB_CALLABLE_OPTS, async (req) => {
  const user = requireHubUser(req);
  const pepper = requireHubPepper();
  return executeCreateBuildingPairingSession(hubStore, {
    ownerUid: user.uid,
    ownerEmail: user.email,
    buildingName: String(req.data?.buildingName ?? ''),
    city: String(req.data?.city ?? ''),
    district: String(req.data?.district ?? ''),
    deploymentMode: req.data?.deploymentMode === 'spark-sandbox' ? 'spark-sandbox' : 'sovereign-blaze',
    hubPepper: pepper,
  });
});

export const completeTenantPairing = onCall(
  {
    region: HUB_CALLABLE_OPTS.region,
    maxInstances: 10,
    cors: false, // Called directly from owner's Cloud Shell via curl, never cross-origin browser
  },
  async (req) => {
    const pepper = requireHubPepper();
    return executeCompleteTenantPairing(hubStore, {
      sessionId: String(req.data?.sessionId ?? ''),
      pairingToken: String(req.data?.pairingToken ?? ''),
      publicConfig: req.data?.publicConfig,
      hubPepper: pepper,
      hubProjectId: HUB_PROJECT_ID,
      googleAccountEmail: req.data?.googleAccountEmail ? String(req.data.googleAccountEmail) : undefined,
      attestationJwt: req.data?.attestationJwt ? String(req.data.attestationJwt) : undefined,
      verifyAttestation: async ({ tenantProjectId, region, expectedChallenge, expectedBuildingId }) => {
        // SSRF-safe canonical Google endpoint call to Tenant's getPairingAttestation
        const url = buildCanonicalTenantFunctionUrl(tenantProjectId, region, 'getPairingAttestation');
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: { challenge: expectedChallenge, buildingId: expectedBuildingId } }),
        });
        if (!res.ok) {
          return { valid: false, reason: `Attestation endpoint returned HTTP ${res.status}` };
        }
        const json = (await res.json()) as { result?: { tenantProjectId?: string; attestationToken?: string } };
        const attestedProjectId = json.result?.tenantProjectId;
        if (!attestedProjectId || attestedProjectId !== tenantProjectId || !json.result?.attestationToken) {
          return { valid: false, reason: 'Invalid attestation response payload.' };
        }
        return {
          valid: true,
          attestedProjectId,
          attestedChallenge: expectedChallenge,
          attestedHubProjectId: HUB_PROJECT_ID,
        };
      },
    });
  }
);

export const confirmOwnerLiveAccess = onCall(HUB_CALLABLE_OPTS, async (req) => {
  const user = requireHubUser(req);
  return executeConfirmOwnerLiveAccess(hubStore, {
    actorUid: user.uid,
    sessionId: String(req.data?.sessionId ?? ''),
    confirmedProjectId: String(req.data?.confirmedProjectId ?? ''),
    acknowledgeEmailMismatch: Boolean(req.data?.acknowledgeEmailMismatch),
  });
});

export const cancelPairingSession = onCall(HUB_CALLABLE_OPTS, async (req) => {
  const user = requireHubUser(req);
  return executeCancelPairingSession(hubStore, {
    actorUid: user.uid,
    sessionId: String(req.data?.sessionId ?? ''),
  });
});

/**
 * Resolves a single building's public connection config during invitation join without exposing list access.
 */
export const resolveBuildingForJoin = onCall(HUB_CALLABLE_OPTS, async (req) => {
  requireHubUser(req);
  const buildingId = String(req.data?.buildingId ?? '').trim();
  if (!/^BLD-[A-F0-9]{12}$/.test(buildingId)) {
    throw new HttpsError('invalid-argument', 'Invalid buildingId format.');
  }
  const snap = await db.collection('buildings').doc(buildingId).get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Building not found.');
  }
  const doc = snap.data() as HubBuildingDirectoryDoc;
  if (doc.status !== 'active' || !doc.publicConfig) {
    throw new HttpsError('failed-precondition', 'Building is not active for joining.');
  }
  return {
    buildingId: doc.buildingId,
    buildingName: doc.buildingName,
    publicConfig: doc.publicConfig,
    deploymentMode: doc.deploymentMode,
  };
});
