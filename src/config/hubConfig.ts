import firebaseAppletConfig from '../../firebase-applet-config.json';

/**
 * MK Building Manager — Central Hub Public Configuration Loader
 *
 * Zero-configuration for end users:
 *  1. Reads build-time `VITE_HUB_FIREBASE_*` overrides if provided.
 *  2. Automatically loads the provisioned `firebase-applet-config.json` (zero manual key entry).
 *  3. On Firebase Hosting, falls back to `/__/firebase/init.json`.
 *
 * Notice: Firebase Web config contains ONLY public routing identifiers (never secrets).
 * Every customer building still connects strictly to its OWN independent Sovereign Firebase project.
 */

export interface HubPublicConfig {
  projectId: string;
  apiKey: string;
  authDomain: string;
  appId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  recaptchaSiteKey?: string;
  region: string;
}

let cachedHubConfig: HubPublicConfig | null | undefined = undefined;

function readEnvConfig(): HubPublicConfig | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const projectId = (env.VITE_HUB_FIREBASE_PROJECT_ID ?? '').trim();
  const apiKey = (env.VITE_HUB_FIREBASE_API_KEY ?? '').trim();
  const authDomain = (env.VITE_HUB_FIREBASE_AUTH_DOMAIN ?? '').trim();
  const appId = (env.VITE_HUB_FIREBASE_APP_ID ?? '').trim();

  if (!projectId || !apiKey || !authDomain || !appId) {
    return null;
  }
  return {
    projectId,
    apiKey,
    authDomain,
    appId,
    firestoreDatabaseId: (env.VITE_HUB_FIRESTORE_DATABASE_ID ?? '').trim() || undefined,
    storageBucket: (env.VITE_HUB_FIREBASE_STORAGE_BUCKET ?? `${projectId}.firebasestorage.app`).trim(),
    recaptchaSiteKey: (env.VITE_HUB_RECAPTCHA_SITE_KEY ?? '').trim() || undefined,
    region: (env.VITE_HUB_REGION ?? 'europe-west3').trim(),
  };
}

function readProvisionedAppletConfig(): HubPublicConfig | null {
  const cfg = firebaseAppletConfig as Partial<{
    projectId: string;
    apiKey: string;
    authDomain: string;
    appId: string;
    firestoreDatabaseId: string;
    storageBucket: string;
    recaptchaSiteKey: string;
  }>;

  const projectId = (cfg.projectId ?? '').trim();
  const apiKey = (cfg.apiKey ?? '').trim();
  const authDomain = (cfg.authDomain ?? '').trim();
  const appId = (cfg.appId ?? '').trim();

  if (!projectId || projectId === 'remixed-project-id' || !apiKey || !authDomain || !appId) {
    return null;
  }

  return {
    projectId,
    apiKey,
    authDomain,
    appId,
    firestoreDatabaseId: (cfg.firestoreDatabaseId ?? '').trim() || undefined,
    storageBucket: (cfg.storageBucket ?? `${projectId}.firebasestorage.app`).trim(),
    recaptchaSiteKey: (cfg.recaptchaSiteKey ?? '').trim() || undefined,
    region: 'europe-west3',
  };
}

export function getSyncHubConfig(): HubPublicConfig | null {
  if (cachedHubConfig !== undefined) return cachedHubConfig;

  const envCfg = readEnvConfig();
  if (envCfg) {
    cachedHubConfig = envCfg;
    return envCfg;
  }

  const appletCfg = readProvisionedAppletConfig();
  if (appletCfg) {
    cachedHubConfig = appletCfg;
    return appletCfg;
  }

  return null;
}

export async function resolveHubConfig(): Promise<HubPublicConfig | null> {
  const syncCfg = getSyncHubConfig();
  if (syncCfg) return syncCfg;

  // Firebase Hosting automatic zero-config endpoint (safe fail-closed fetch)
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const res = await fetch('/__/firebase/init.json', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as Partial<HubPublicConfig>;
        if (data.projectId && data.apiKey && data.authDomain && data.appId) {
          cachedHubConfig = {
            projectId: data.projectId,
            apiKey: data.apiKey,
            authDomain: data.authDomain,
            appId: data.appId,
            firestoreDatabaseId: data.firestoreDatabaseId,
            storageBucket: data.storageBucket,
            region: 'europe-west3',
          };
          return cachedHubConfig;
        }
      }
    } catch {
      // Expected outside Firebase Hosting
    }
  }

  cachedHubConfig = null;
  return null;
}

export function isHubConfiguredSync(): boolean {
  return getSyncHubConfig() !== null;
}
