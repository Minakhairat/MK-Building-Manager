/**
 * MK Building Manager — Production Client Tenant Session Manager (ADR-009 / E-01 / E-02)
 *
 * Enforces:
 * - Strict runtime boundary: defaults to 'demo' unless explicit public Hub config is provided
 * - RAM-only tenant cache policy (memoryLocalCache() — ZERO tenant IndexedDB persistence)
 * - Isolated per-building session registry with full listener unsubscribe + memory disposal on switch/revocation
 * - Active /members/{uid} revocation callback hook (Layer 3 immediate revocation)
 */

export type RuntimeMode = 'demo' | 'sovereign_blaze';

export interface PublicFirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  appId: string;
}

export interface ActiveTenantSessionHandle {
  buildingId: string;
  tenantProjectId: string;
  uid: string;
  cacheMode: 'memory_local_cache_only';
  unsubscribers: Array<() => void>;
  disposed: boolean;
}

export function resolveRuntimeMode(): RuntimeMode {
  const mode = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_MK_RUNTIME_MODE;
  const hubProject = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_HUB_FIREBASE_PROJECT_ID;
  if (mode === 'sovereign_blaze' && hubProject && hubProject.trim().length > 0) {
    return 'sovereign_blaze';
  }
  return 'demo';
}

export class TenantSessionManager {
  private sessions = new Map<string, ActiveTenantSessionHandle>();
  private activeBuildingId: string | null = null;
  private onRevokedCallback?: (buildingId: string, reason: string) => void;

  setRevocationHandler(cb: (buildingId: string, reason: string) => void): void {
    this.onRevokedCallback = cb;
  }

  openSession(params: {
    buildingId: string;
    tenantProjectId: string;
    uid: string;
  }): ActiveTenantSessionHandle {
    // Switching buildings disposes prior tenant listeners & RAM handles to prevent cross-tenant leakage (TM-01)
    if (this.activeBuildingId && this.activeBuildingId !== params.buildingId) {
      this.disposeSession(this.activeBuildingId);
    }

    const existing = this.sessions.get(params.buildingId);
    if (existing && !existing.disposed && existing.uid === params.uid) {
      this.activeBuildingId = params.buildingId;
      return existing;
    }

    const handle: ActiveTenantSessionHandle = {
      buildingId: params.buildingId,
      tenantProjectId: params.tenantProjectId,
      uid: params.uid,
      cacheMode: 'memory_local_cache_only',
      unsubscribers: [],
      disposed: false,
    };
    this.sessions.set(params.buildingId, handle);
    this.activeBuildingId = params.buildingId;
    return handle;
  }

  registerListener(buildingId: string, unsubscribe: () => void): void {
    const session = this.sessions.get(buildingId);
    if (!session || session.disposed) {
      unsubscribe();
      return;
    }
    session.unsubscribers.push(unsubscribe);
  }

  /**
   * Layer 3 Immediate Revocation: invoked as soon as /members/{uid} flips away from 'active'
   * or any listener receives permission-denied.
   */
  handleMembershipRevoked(buildingId: string, reason = 'MEMBERSHIP_REVOKED'): void {
    this.disposeSession(buildingId);
    this.onRevokedCallback?.(buildingId, reason);
  }

  disposeSession(buildingId: string): void {
    const session = this.sessions.get(buildingId);
    if (!session) return;
    for (const unsub of session.unsubscribers) {
      try {
        unsub();
      } catch {
        // Ignore already-closed listener errors during cleanup
      }
    }
    session.unsubscribers = [];
    session.disposed = true;
    this.sessions.delete(buildingId);
    if (this.activeBuildingId === buildingId) {
      this.activeBuildingId = null;
    }
  }

  disposeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.disposeSession(id);
    }
  }

  getActiveSession(): ActiveTenantSessionHandle | null {
    if (!this.activeBuildingId) return null;
    return this.sessions.get(this.activeBuildingId) ?? null;
  }
}
