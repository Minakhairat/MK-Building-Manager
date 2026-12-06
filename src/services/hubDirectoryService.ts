import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  type Unsubscribe,
} from 'firebase/firestore';
import { callHubFunction, ensureHubReady } from './hubAuthService';
import { OperationType, handleFirestoreError, translateFirebaseError } from './hubFirestoreError';
import type { PublicFirebaseWebConfig } from './tenantSessionManager';

/**
 * MK Building Manager — Central Hub Directory & Live Auto-Pairing Client
 *
 * Strictly manages non-financial building routing links and owner pairing sessions.
 * ZERO building financial records ever exist in or pass through the Hub.
 */

export interface HubBuildingLink {
  buildingId: string;
  buildingName: string;
  roleHint: string;
  status: 'pending' | 'active' | 'revoked';
  mode?: 'spark-live' | 'sovereign-blaze';
  sovereignProjectId?: string;
  sovereignConfig?: PublicFirebaseWebConfig & { firestoreDatabaseId?: string; region?: string };
  linkedAt: string;
}

export interface ResolvedHubBuilding {
  buildingId: string;
  buildingName: string;
  city?: string;
  district?: string;
  deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
  status: 'pending_pairing' | 'awaiting_owner_confirmation' | 'active' | 'suspended';
  publicConfig?: PublicFirebaseWebConfig & { region: string };
}

export interface LivePairingSessionResponse {
  ok: boolean;
  code?: string;
  error?: string;
  data?: {
    sessionId: string;
    buildingId: string;
    pairingToken: string;
    ownershipChallenge: string;
    expiresAt: string;
  };
}

export async function listUserHubBuildings(uid: string): Promise<HubBuildingLink[]> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('تعذر تهيئة اتصال قاعدة البيانات لقراءة قائمة العمارات.');
  }
  const path = `users/${uid}/buildingLinks`;
  try {
    const q = query(collection(sdk.db, 'users', uid, 'buildingLinks'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as HubBuildingLink);
  } catch (error) {
    handleFirestoreError(sdk.auth, error, OperationType.LIST, path);
  }
}

/**
 * Real-time subscription to users/{uid}/buildingLinks so the building directory
 * displays a proper loading state, re-renders automatically when data arrives or changes,
 * and surfaces read errors instead of turning failures into an empty list.
 */
export function subscribeUserHubBuildings(
  uid: string,
  callbacks: {
    onData: (links: HubBuildingLink[]) => void;
    onError: (message: string) => void;
  }
): () => void {
  let active = true;
  let unsub: Unsubscribe | null = null;

  void ensureHubReady()
    .then((sdk) => {
      if (!active) return;
      if (!sdk) {
        callbacks.onError('تعذر الاتصال بخدمة قاعدة البيانات لتحميل قائمة العمارات.');
        return;
      }
      const q = query(collection(sdk.db, 'users', uid, 'buildingLinks'), limit(50));
      unsub = onSnapshot(
        q,
        (snap) => {
          if (!active) return;
          callbacks.onData(snap.docs.map((d) => d.data() as HubBuildingLink));
        },
        (error) => {
          if (!active) return;
          callbacks.onError(
            translateFirebaseError(
              error,
              'تعذر قراءة قائمة العمارات المرتبطة بحسابك. تحقق من الاتصال وصلاحيات قواعد الأمان.'
            )
          );
        }
      );
    })
    .catch((error) => {
      if (!active) return;
      callbacks.onError(
        translateFirebaseError(error, 'تعذر قراءة قائمة العمارات المرتبطة بحسابك.')
      );
    });

  return () => {
    active = false;
    unsub?.();
  };
}

export async function getHubBuildingDetails(buildingId: string): Promise<ResolvedHubBuilding | null> {
  const sdk = await ensureHubReady();
  if (!sdk) return null;
  const path = `buildings/${buildingId}`;
  try {
    const snap = await getDoc(doc(sdk.db, 'buildings', buildingId));
    if (!snap.exists()) return null;
    return snap.data() as ResolvedHubBuilding;
  } catch (error) {
    handleFirestoreError(sdk.auth, error, OperationType.GET, path);
  }
}

export async function resolveBuildingForJoinLive(buildingId: string): Promise<{
  buildingId: string;
  buildingName: string;
  publicConfig: PublicFirebaseWebConfig & { region: string };
  deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
}> {
  return callHubFunction<
    { buildingId: string },
    {
      buildingId: string;
      buildingName: string;
      publicConfig: PublicFirebaseWebConfig & { region: string };
      deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
    }
  >('resolveBuildingForJoin', { buildingId });
}

export async function createLiveBuildingPairingSession(params: {
  buildingName: string;
  city: string;
  district: string;
  deploymentMode: 'sovereign-blaze' | 'spark-sandbox';
}): Promise<LivePairingSessionResponse> {
  return callHubFunction<typeof params, LivePairingSessionResponse>(
    'createBuildingPairingSession',
    params
  );
}

export async function confirmLiveOwnerAccess(params: {
  sessionId: string;
  confirmedProjectId: string;
  acknowledgeEmailMismatch?: boolean;
}): Promise<{ ok: boolean; code?: string; error?: string; data?: { buildingId: string; status: 'active' } }> {
  return callHubFunction('confirmOwnerLiveAccess', params);
}

export async function cancelLivePairingSession(
  sessionId: string
): Promise<{ ok: boolean; code?: string; error?: string }> {
  return callHubFunction('cancelPairingSession', { sessionId });
}
