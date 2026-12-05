import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  inMemoryPersistence,
  initializeAuth,
  signInWithCustomToken,
  signOut,
  type Auth,
} from 'firebase/auth';
import { ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check';
import {
  doc,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { getBlob, getStorage, ref, type FirebaseStorage } from 'firebase/storage';
import { TenantSessionManager, type PublicFirebaseWebConfig } from './tenantSessionManager';

/**
 * MK Building Manager — Sovereign Tenant Firebase Client (Phase E.1 Hardened)
 *
 * Security Guarantees Enforced in Code:
 *  1. E1-DEF-001 (Split Persistence): Tenant Auth strictly uses `inMemoryPersistence`
 *     (ZERO tenant auth tokens persisted in IndexedDB or localStorage).
 *  2. RAM-Only Financial Cache: Tenant Firestore strictly uses `memoryLocalCache()`
 *     (ZERO financial ledger documents persisted in browser disk storage).
 *  3. Layer 3 Immediate Revocation: Attaches a real-time `/members/{uid}` snapshot watcher;
 *     if `status !== 'active'` or `permission-denied`, immediately unsubscribes all listeners,
 *     calls `terminate(db)`, `signOut(auth)`, and `deleteApp(app)`.
 *  4. E1-DEF-008 (No Long-Lived Attachment URLs): Strictly forbids `getDownloadURL()`.
 *     Protected proof receipts & expense invoices are loaded via authenticated `getBlob()`
 *     into ephemeral RAM object URLs and revoked immediately on disposal.
 */

export interface ConnectedTenantClient {
  buildingId: string;
  tenantProjectId: string;
  uid: string;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  storage: FirebaseStorage;
  functions: Functions;
  revokeAllObjectUrls: () => void;
}

const activeClients = new Map<string, ConnectedTenantClient>();
const sessionObjectUrls = new Map<string, Set<string>>();

export const globalTenantSessionManager = new TenantSessionManager();

export async function connectToSovereignTenant(params: {
  buildingId: string;
  publicConfig: PublicFirebaseWebConfig & { region?: string; recaptchaSiteKey?: string };
  hubPlatformIdToken: string;
  onRevoked?: (buildingId: string, reason: string) => void;
}): Promise<ConnectedTenantClient> {
  const { buildingId, publicConfig, hubPlatformIdToken, onRevoked } = params;
  const appName = `mk-tenant-${buildingId}`;

  // Tear down any other connected tenant first so two buildings NEVER coexist in RAM
  for (const existingId of Array.from(activeClients.keys())) {
    if (existingId !== buildingId) {
      await disconnectSovereignTenant(existingId);
    }
  }

  const existingApp = getApps().find((a) => a.name === appName);
  if (existingApp) {
    await deleteApp(existingApp);
  }

  const app = initializeApp(
    {
      apiKey: publicConfig.apiKey,
      authDomain: publicConfig.authDomain,
      projectId: publicConfig.projectId,
      storageBucket: publicConfig.storageBucket,
      appId: publicConfig.appId,
    },
    appName
  );

  // E1-DEF-001: Strictly in-memory Tenant Auth (ZERO disk persistence)
  const auth = initializeAuth(app, {
    persistence: inMemoryPersistence,
  });

  // Strictly memory-only Tenant Firestore cache (ZERO financial IndexedDB persistence)
  const db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
  });

  if (publicConfig.recaptchaSiteKey && typeof window !== 'undefined') {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(publicConfig.recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // Ignore if already initialized
    }
  }

  const functions = getFunctions(app, publicConfig.region ?? 'europe-west3');
  const storage = getStorage(app);

  // Sovereign Model A: Exchange Hub PlatformIdToken locally on the Tenant's Cloud Function
  const exchangeFn = httpsCallable<
    { platformIdToken: string },
    { tenantCustomToken: string; uid: string }
  >(functions, 'exchangePlatformToken');

  const exchangeResult = await exchangeFn({ platformIdToken: hubPlatformIdToken });
  const { tenantCustomToken, uid } = exchangeResult.data;

  await signInWithCustomToken(auth, tenantCustomToken);

  if (onRevoked) {
    globalTenantSessionManager.setRevocationHandler(onRevoked);
  }

  globalTenantSessionManager.openSession({
    buildingId,
    tenantProjectId: publicConfig.projectId,
    uid,
  });

  const urlSet = new Set<string>();
  sessionObjectUrls.set(buildingId, urlSet);

  const client: ConnectedTenantClient = {
    buildingId,
    tenantProjectId: publicConfig.projectId,
    uid,
    app,
    auth,
    db,
    storage,
    functions,
    revokeAllObjectUrls: () => {
      for (const u of urlSet) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore
        }
      }
      urlSet.clear();
    },
  };
  activeClients.set(buildingId, client);

  // Layer 3 Immediate Revocation Watcher on `/members/{uid}`
  const memberRef = doc(db, 'members', uid);
  const unsubWatcher = onSnapshot(
    memberRef,
    (snap) => {
      const data = snap.data() as { status?: string } | undefined;
      if (!snap.exists() || data?.status !== 'active') {
        void disconnectSovereignTenant(buildingId).then(() => {
          globalTenantSessionManager.handleMembershipRevoked(
            buildingId,
            data?.status ? `STATUS_${data.status.toUpperCase()}` : 'MEMBERSHIP_REMOVED'
          );
        });
      }
    },
    () => {
      void disconnectSovereignTenant(buildingId).then(() => {
        globalTenantSessionManager.handleMembershipRevoked(buildingId, 'PERMISSION_DENIED');
      });
    }
  );

  globalTenantSessionManager.registerListener(buildingId, unsubWatcher);
  return client;
}

/**
 * E1-DEF-008: Authenticated RAM-only attachment loader using Storage `getBlob()`.
 * NEVER generates public/long-lived download token URLs.
 */
export async function fetchProtectedAttachmentBlob(
  buildingId: string,
  storagePath: string
): Promise<{ blob: Blob; objectUrl: string; revoke: () => void }> {
  const client = activeClients.get(buildingId);
  if (!client) {
    throw new Error('NO_ACTIVE_TENANT_SESSION');
  }
  const storageRef = ref(client.storage, storagePath);
  const blob = await getBlob(storageRef);
  const objectUrl = URL.createObjectURL(blob);
  const urlSet = sessionObjectUrls.get(buildingId);
  urlSet?.add(objectUrl);

  return {
    blob,
    objectUrl,
    revoke: () => {
      URL.revokeObjectURL(objectUrl);
      urlSet?.delete(objectUrl);
    },
  };
}

export async function disconnectSovereignTenant(buildingId: string): Promise<void> {
  globalTenantSessionManager.disposeSession(buildingId);
  const client = activeClients.get(buildingId);
  if (!client) return;
  activeClients.delete(buildingId);

  client.revokeAllObjectUrls();
  sessionObjectUrls.delete(buildingId);

  try {
    await terminate(client.db);
  } catch {
    // Ignore if already terminated
  }
  try {
    await signOut(client.auth);
  } catch {
    // Ignore
  }
  try {
    await deleteApp(client.app);
  } catch {
    // Ignore
  }
}

export async function disconnectAllSovereignTenants(): Promise<void> {
  for (const id of Array.from(activeClients.keys())) {
    await disconnectSovereignTenant(id);
  }
}

export function getConnectedTenantClient(buildingId: string): ConnectedTenantClient | null {
  return activeClients.get(buildingId) ?? null;
}
