import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, type Auth } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import { getHubFirestore } from './hubAuthService';
import {
  extractFirebaseErrorCode,
  handleFirestoreError,
  OperationType,
  translateFirebaseError,
} from './hubFirestoreError';
import type { PublicFirebaseWebConfig } from './tenantSessionManager';

/**
 * MK Building Manager — Per-Client Sovereign Firebase Project Connector (Phase 1)
 *
 * Allows every client / association to run their building on THEIR OWN isolated
 * Firebase project (Spark Free or Blaze) at runtime — with ZERO building financial
 * data stored in the central shared Hub project.
 *
 * Central Hub stores ONLY the non-secret routing map:
 *   /users/{uid}/sovereignProjects/{projectId} -> { projectId, buildingName, publicConfig, mode }
 *
 * Supports:
 *  - Delivery Codes (`MKC-...`)
 *  - Shareable Setup Links (`?cfg=MKC-...`)
 *  - Direct Firebase Web Config JSON paste
 *  - Live connectivity & rules diagnostics for all 5 lifecycle edge cases
 */

export interface SovereignDeliveryPayload {
  v: 1;
  projectId: string;
  apiKey: string;
  authDomain: string;
  appId: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
  buildingName?: string;
  mode: 'spark-live' | 'sovereign-blaze';
  region?: string;
}

export interface SovereignProjectRecord {
  projectId: string;
  buildingName: string;
  mode: 'spark-live' | 'sovereign-blaze';
  publicConfig: PublicFirebaseWebConfig & { firestoreDatabaseId?: string; region?: string };
  connectedAt?: string;
}

export type SovereignTestStatus =
  | 'connected'
  | 'rules_or_auth_needed'
  | 'project_not_found'
  | 'invalid_config'
  | 'network_error';

export interface SovereignConnectionCheck {
  ok: boolean;
  status: SovereignTestStatus;
  message: string;
  hint?: string;
}

const DELIVERY_PREFIX = 'MKC-';
const LOCAL_SOVEREIGN_STORAGE_KEY_PREFIX = 'mk_bm_sovereign_projects_v1_';

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function validateSovereignPayload(
  raw: unknown
): { ok: true; payload: SovereignDeliveryPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'صيغة إعدادات مشروع Firebase غير صالحة.' };
  }
  const obj = raw as Record<string, unknown>;
  const projectId = String(obj.projectId ?? '').trim();
  const apiKey = String(obj.apiKey ?? '').trim();
  const authDomain = String(obj.authDomain ?? '').trim();
  const appId = String(obj.appId ?? '').trim();
  const storageBucket = String(obj.storageBucket ?? '').trim() || undefined;
  const firestoreDatabaseId = String(obj.firestoreDatabaseId ?? '').trim() || undefined;
  const buildingName = String(obj.buildingName ?? '').trim().slice(0, 120) || undefined;
  const region = String(obj.region ?? '').trim() || undefined;
  const mode: 'spark-live' | 'sovereign-blaze' =
    obj.mode === 'sovereign-blaze' ? 'sovereign-blaze' : 'spark-live';

  if (!/^[a-z0-9][a-z0-9-]{3,62}$/.test(projectId)) {
    return {
      ok: false,
      error: 'معرّف المشروع (projectId) غير صالح. يجب أن يحتوي على حروف إنجليزية صغيرة وأرقام وشرطات فقط.',
    };
  }
  if (apiKey.length < 16 || apiKey.length > 160 || /\s/.test(apiKey)) {
    return { ok: false, error: 'مفتاح الويب (apiKey) غير مكتمل أو غير صالح.' };
  }
  if (!authDomain || authDomain.length > 160 || /[^a-zA-Z0-9.-]/.test(authDomain)) {
    return { ok: false, error: 'نطاق المصادقة (authDomain) غير صالح.' };
  }
  if (!appId || appId.length < 10 || appId.length > 160 || /\s/.test(appId)) {
    return { ok: false, error: 'معرّف التطبيق (appId) غير صالح.' };
  }

  return {
    ok: true,
    payload: {
      v: 1,
      projectId,
      apiKey,
      authDomain,
      appId,
      ...(storageBucket ? { storageBucket } : {}),
      ...(firestoreDatabaseId && firestoreDatabaseId !== '(default)'
        ? { firestoreDatabaseId }
        : {}),
      ...(buildingName ? { buildingName } : {}),
      ...(region ? { region } : {}),
      mode,
    },
  };
}

export function encodeSovereignDeliveryCode(payload: SovereignDeliveryPayload): string {
  const checked = validateSovereignPayload(payload);
  if (!checked.ok) {
    throw new Error(checked.error);
  }
  return `${DELIVERY_PREFIX}${toBase64Url(JSON.stringify(checked.payload))}`;
}

export function buildSovereignSetupUrl(payload: SovereignDeliveryPayload): string {
  const code = encodeSovereignDeliveryCode(payload);
  if (typeof window === 'undefined') {
    return `?cfg=${encodeURIComponent(code)}`;
  }
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?cfg=${encodeURIComponent(code)}`;
}

/**
 * Decodes a Delivery Code (`MKC-...`), a full setup URL (`?cfg=MKC-...`),
 * or a raw Firebase Web Config JSON / JS object snippet copied from Firebase Console.
 */
export function decodeSovereignInput(
  rawInput: string
): { ok: true; payload: SovereignDeliveryPayload } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'يرجى لصق كود التسليم (MKC-...) أو رابط الإعداد أو كود إعدادات Firebase.' };
  }

  // 1. Check URL containing ?cfg=...
  if (trimmed.includes('cfg=')) {
    try {
      const parsedUrl = new URL(trimmed.startsWith('http') ? trimmed : `https://example.local/?${trimmed.replace(/^\?/, '')}`);
      const cfgParam = parsedUrl.searchParams.get('cfg');
      if (cfgParam) {
        return decodeSovereignInput(cfgParam);
      }
    } catch {
      const match = /[?&]cfg=([^&\s]+)/.exec(trimmed);
      if (match) {
        return decodeSovereignInput(decodeURIComponent(match[1]));
      }
    }
  }

  // 2. Check Delivery Code (MKC-...)
  if (trimmed.toUpperCase().startsWith(DELIVERY_PREFIX)) {
    try {
      const jsonStr = fromBase64Url(trimmed.slice(DELIVERY_PREFIX.length));
      const parsed = JSON.parse(jsonStr);
      return validateSovereignPayload(parsed);
    } catch {
      return {
        ok: false,
        error: 'كود التسليم غير صالح أو تالف. تأكد من نسخ الكود كاملاً بدون مسافات زائدة.',
      };
    }
  }

  // 3. Check raw JSON or Firebase Console JS object literal
  try {
    const startIdx = trimmed.indexOf('{');
    const endIdx = trimmed.lastIndexOf('}');
    if (startIdx >= 0 && endIdx > startIdx) {
      let jsonCandidate = trimmed.slice(startIdx, endIdx + 1);
      // Support Firebase Console unquoted JS object keys like: apiKey: "..."
      jsonCandidate = jsonCandidate
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/'/g, '"')
        .replace(/,\s*}/g, '}');
      const parsed = JSON.parse(jsonCandidate);
      return validateSovereignPayload(parsed);
    }
  } catch {
    // Fall through to error
  }

  return {
    ok: false,
    error:
      'تعذر قراءة بيانات المشروع. الصق كود التسليم (يبدأ بـ MKC-) أو رابط الإعداد أو كائن firebaseConfig من لوحة Firebase.',
  };
}

export function readInitialSovereignConfigParam(): SovereignDeliveryPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const cfg = url.searchParams.get('cfg');
    if (!cfg) return null;
    const decoded = decodeSovereignInput(cfg);
    return decoded.ok ? decoded.payload : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Dynamic Runtime Firebase App Pool for Client Sovereign Projects
// ---------------------------------------------------------------------------

interface SovereignAppHandle {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  config: PublicFirebaseWebConfig & { firestoreDatabaseId?: string };
}

const sovereignAppPool = new Map<string, SovereignAppHandle>();

export function getOrCreateSovereignApp(
  config: PublicFirebaseWebConfig & { firestoreDatabaseId?: string }
): SovereignAppHandle {
  const key = `${config.projectId}::${config.firestoreDatabaseId || '(default)'}`;
  const existing = sovereignAppPool.get(key);
  if (existing) return existing;

  const appName = `mk-sovereign-${config.projectId}`;
  const existingApp = getApps().find((a) => a.name === appName);
  const app =
    existingApp ??
    initializeApp(
      {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        storageBucket: config.storageBucket,
        appId: config.appId,
      },
      appName
    );

  const auth = getAuth(app);
  let db: Firestore;
  try {
    db = config.firestoreDatabaseId
      ? initializeFirestore(app, { localCache: memoryLocalCache() }, config.firestoreDatabaseId)
      : initializeFirestore(app, { localCache: memoryLocalCache() });
  } catch {
    db = config.firestoreDatabaseId
      ? getFirestore(app, config.firestoreDatabaseId)
      : getFirestore(app);
  }

  const handle: SovereignAppHandle = { app, auth, db, config };
  sovereignAppPool.set(key, handle);
  return handle;
}

export async function ensureSovereignProjectSignedIn(
  config: PublicFirebaseWebConfig & { firestoreDatabaseId?: string }
): Promise<
  | { ok: true; uid: string; email: string; displayName: string; db: Firestore }
  | { ok: false; error: string }
> {
  try {
    const handle = getOrCreateSovereignApp(config);
    if (handle.auth.currentUser) {
      return {
        ok: true,
        uid: handle.auth.currentUser.uid,
        email: handle.auth.currentUser.email ?? '',
        displayName: handle.auth.currentUser.displayName ?? handle.auth.currentUser.email ?? 'عضو',
        db: handle.db,
      };
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(handle.auth, provider);
    return {
      ok: true,
      uid: cred.user.uid,
      email: cred.user.email ?? '',
      displayName: cred.user.displayName ?? cred.user.email ?? 'عضو',
      db: handle.db,
    };
  } catch (err) {
    return {
      ok: false,
      error: translateFirebaseError(
        err,
        'تعذر تسجيل الدخول في مشروع Firebase الخاص بالعميل. تأكد من تفعيل Google Sign-In وإضافة النطاق في Authorized Domains.'
      ),
    };
  }
}

export async function disposeAllSovereignApps(): Promise<void> {
  const entries = Array.from(sovereignAppPool.entries());
  sovereignAppPool.clear();
  for (const [, handle] of entries) {
    try {
      await handle.auth.signOut();
    } catch {
      // Ignore
    }
    try {
      await deleteApp(handle.app);
    } catch {
      // Ignore
    }
  }
}

/**
 * Tests live connectivity to a client's sovereign Firebase project with clear
 * Arabic diagnostics covering all edge cases (deleted project, invalid key,
 * rules/auth not yet deployed, network error).
 */
export async function testSovereignProjectConnection(
  payload: SovereignDeliveryPayload
): Promise<SovereignConnectionCheck> {
  const tempName = `mk-sovereign-probe-${Date.now()}`;
  let tempApp: FirebaseApp | null = null;
  try {
    tempApp = initializeApp(
      {
        apiKey: payload.apiKey,
        authDomain: payload.authDomain,
        projectId: payload.projectId,
        storageBucket: payload.storageBucket,
        appId: payload.appId,
      },
      tempName
    );
    const db = payload.firestoreDatabaseId
      ? initializeFirestore(tempApp, { localCache: memoryLocalCache() }, payload.firestoreDatabaseId)
      : initializeFirestore(tempApp, { localCache: memoryLocalCache() });

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('deadline-exceeded')), 10000);
    });

    await Promise.race([
      getDoc(doc(db, 'system', 'healthcheck')),
      timeoutPromise,
    ]);

    return {
      ok: true,
      status: 'connected',
      message: `تم الاتصال بنجاح بمشروع العميل (${payload.projectId}) وقاعدة Firestore متاحة وجاهزة.`,
    };
  } catch (err) {
    const code = extractFirebaseErrorCode(err);
    if (code === 'permission-denied' || code === 'firestore/permission-denied') {
      // Permission denied means Firestore IS alive & protected by security rules!
      return {
        ok: true,
        status: 'rules_or_auth_needed',
        message: `المشروع (${payload.projectId}) متصل ويعمل بنجاح ومؤمّن بقواعد Firestore.`,
        hint: 'تأكد فقط من تفعيل Google Sign-In وإضافة نطاق التطبيق في Authorized Domains ونشر ملف firestore.rules على هذا المشروع.',
      };
    }
    if (code === 'not-found' || code === 'firestore/not-found') {
      return {
        ok: false,
        status: 'project_not_found',
        message: `لم يتم العثور على قاعدة بيانات Firestore في المشروع (${payload.projectId}) أو تم حذف المشروع.`,
        hint: 'تأكد من إنشاء قاعدة Firestore داخل Firebase Console لهذا المشروع ومن صحة معرّف قاعدة البيانات.',
      };
    }
    if (code === 'auth/invalid-api-key' || code === 'invalid-argument') {
      return {
        ok: false,
        status: 'invalid_config',
        message: 'بيانات إعدادات المشروع غير صحيحة (تحقق من apiKey و projectId و appId).',
      };
    }
    return {
      ok: false,
      status: 'network_error',
      message: translateFirebaseError(
        err,
        `تعذر الوصول إلى مشروع العميل (${payload.projectId}). تأكد من الاتصال بالإنترنت ومن تفعيل Firestore.`
      ),
    };
  } finally {
    if (tempApp) {
      try {
        await deleteApp(tempApp);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Hub Routing Map Storage (Stores ONLY public config — ZERO building financial data)
// ---------------------------------------------------------------------------

function readLocalSovereignProjects(uid: string): SovereignProjectRecord[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_SOVEREIGN_STORAGE_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SovereignProjectRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalSovereignProjects(uid: string, records: SovereignProjectRecord[]): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      `${LOCAL_SOVEREIGN_STORAGE_KEY_PREFIX}${uid}`,
      JSON.stringify(records)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function listUserSovereignProjects(uid: string): Promise<SovereignProjectRecord[]> {
  if (!uid) return [];
  const local = readLocalSovereignProjects(uid);
  const db = getHubFirestore();
  if (!db) return local;
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'sovereignProjects'));
    const remote: SovereignProjectRecord[] = snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const cfg = data.publicConfig as SovereignProjectRecord['publicConfig'] | undefined;
        if (!cfg?.projectId || !cfg?.apiKey) return null;
        return {
          projectId: String(data.projectId ?? d.id),
          buildingName: String(data.buildingName ?? d.id),
          mode: data.mode === 'sovereign-blaze' ? 'sovereign-blaze' : 'spark-live',
          publicConfig: cfg,
          connectedAt: typeof data.connectedAt === 'string' ? data.connectedAt : undefined,
        } as SovereignProjectRecord;
      })
      .filter((x): x is SovereignProjectRecord => x !== null);

    // Merge remote + local by projectId (remote wins)
    const map = new Map<string, SovereignProjectRecord>();
    for (const item of local) map.set(item.projectId, item);
    for (const item of remote) map.set(item.projectId, item);
    const merged = Array.from(map.values());
    writeLocalSovereignProjects(uid, merged);
    return merged;
  } catch {
    return local;
  }
}

export async function saveUserSovereignProject(
  uid: string,
  payload: SovereignDeliveryPayload,
  currentUser?: Parameters<typeof handleFirestoreError>[3]
): Promise<SovereignProjectRecord> {
  const record: SovereignProjectRecord = {
    projectId: payload.projectId,
    buildingName: payload.buildingName || payload.projectId,
    mode: payload.mode,
    publicConfig: {
      apiKey: payload.apiKey,
      authDomain: payload.authDomain,
      projectId: payload.projectId,
      appId: payload.appId,
      ...(payload.storageBucket ? { storageBucket: payload.storageBucket } : {}),
      ...(payload.firestoreDatabaseId ? { firestoreDatabaseId: payload.firestoreDatabaseId } : {}),
      ...(payload.region ? { region: payload.region } : {}),
    },
    connectedAt: new Date().toISOString().slice(0, 10),
  };

  const existing = readLocalSovereignProjects(uid).filter((p) => p.projectId !== record.projectId);
  writeLocalSovereignProjects(uid, [record, ...existing]);

  const db = getHubFirestore();
  if (db) {
    const path = `users/${uid}/sovereignProjects/${record.projectId}`;
    try {
      await setDoc(
        doc(db, 'users', uid, 'sovereignProjects', record.projectId),
        {
          projectId: record.projectId,
          buildingName: record.buildingName,
          mode: record.mode ?? 'spark',
          publicConfig: record.publicConfig,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      // If rules haven't been deployed yet on older hub, keep local copy working smoothly
      const code = extractFirebaseErrorCode(err);
      if (code !== 'permission-denied') {
        handleFirestoreError(err, OperationType.WRITE, path, currentUser);
      }
    }
  }
  return record;
}

export async function removeUserSovereignProject(
  uid: string,
  projectId: string
): Promise<void> {
  const remaining = readLocalSovereignProjects(uid).filter((p) => p.projectId !== projectId);
  writeLocalSovereignProjects(uid, remaining);

  const db = getHubFirestore();
  if (db) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'sovereignProjects', projectId));
    } catch {
      // Ignore if not present remotely
    }
  }
}
