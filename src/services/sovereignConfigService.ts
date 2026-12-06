import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  type Auth,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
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
 * MK Building Manager — Per-Client Sovereign Firebase Project Connector
 *
 * Allows every client / association to run their building on THEIR OWN isolated
 * Firebase project (Spark Free or Blaze) at runtime — with ZERO building financial
 * data stored in the central shared Hub project.
 *
 * Required fields: projectId, apiKey, authDomain, appId
 * Optional fields: storageBucket, firestoreDatabaseId, buildingName, region, mode
 * Accepted input formats: MKC-... delivery code, ?cfg=... setup link, or pasted firebaseConfig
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

export type PreflightStepStatus = 'pass' | 'warn' | 'fail' | 'pending';

export interface SovereignPreflightStep {
  id: 'fields' | 'firestore' | 'google_auth' | 'authorized_domain' | 'security_rules';
  label: string;
  status: PreflightStepStatus;
  detail: string;
}

export interface SovereignPreflightReport {
  ok: boolean;
  payload?: SovereignDeliveryPayload;
  error?: string;
  steps: SovereignPreflightStep[];
}

export type InitialSovereignConfigResult =
  | { present: false }
  | { present: true; ok: true; payload: SovereignDeliveryPayload; raw: string }
  | { present: true; ok: false; error: string; raw: string };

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
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      error:
        'صيغة إعدادات مشروع Firebase غير صالحة. يجب أن تحتوي على الحقول الإلزامية: projectId و apiKey و authDomain و appId.',
    };
  }
  const obj = raw as Record<string, unknown>;
  const projectId = String(obj.projectId ?? '').trim();
  const apiKey = String(obj.apiKey ?? '').trim();
  const authDomain = String(obj.authDomain ?? '').trim();
  const appId = String(obj.appId ?? '').trim();

  // Required fields — explicit error naming each missing or invalid field
  if (!projectId) {
    return { ok: false, error: 'الحقل الإلزامي «projectId» مفقود.' };
  }
  if (!/^[a-z0-9][a-z0-9-]{3,62}$/.test(projectId)) {
    return {
      ok: false,
      error:
        'الحقل «projectId» غير صالح: يجب أن يحتوي على حروف إنجليزية صغيرة وأرقام وشرطات فقط (4 إلى 63 حرفاً).',
    };
  }
  if (!apiKey) {
    return { ok: false, error: 'الحقل الإلزامي «apiKey» مفقود.' };
  }
  if (apiKey.length < 16 || apiKey.length > 160 || /\s/.test(apiKey)) {
    return { ok: false, error: 'الحقل «apiKey» غير مكتمل أو يحتوي على مسافات غير صالحة.' };
  }
  if (!authDomain) {
    return { ok: false, error: 'الحقل الإلزامي «authDomain» مفقود.' };
  }
  if (authDomain.length > 160 || /[^a-zA-Z0-9.-]/.test(authDomain) || !authDomain.includes('.')) {
    return { ok: false, error: 'الحقل «authDomain» غير صالح (مثال: my-project.firebaseapp.com).' };
  }
  if (!appId) {
    return { ok: false, error: 'الحقل الإلزامي «appId» مفقود.' };
  }
  if (appId.length < 10 || appId.length > 160 || /\s/.test(appId)) {
    return { ok: false, error: 'الحقل «appId» غير مكتمل أو غير صالح.' };
  }

  // Optional fields — validate format when provided
  const rawStorageBucket = obj.storageBucket;
  const storageBucket =
    rawStorageBucket !== undefined && rawStorageBucket !== null && String(rawStorageBucket).trim() !== ''
      ? String(rawStorageBucket).trim()
      : undefined;
  if (storageBucket && (storageBucket.length > 160 || /\s/.test(storageBucket))) {
    return { ok: false, error: 'الحقل الاختياري «storageBucket» يحتوي على صيغة غير صالحة.' };
  }

  const rawDbId = obj.firestoreDatabaseId;
  const firestoreDatabaseId =
    rawDbId !== undefined && rawDbId !== null && String(rawDbId).trim() !== ''
      ? String(rawDbId).trim()
      : undefined;
  if (
    firestoreDatabaseId &&
    firestoreDatabaseId !== '(default)' &&
    !/^[a-zA-Z0-9_-]{1,64}$/.test(firestoreDatabaseId)
  ) {
    return { ok: false, error: 'الحقل الاختياري «firestoreDatabaseId» غير صالح.' };
  }

  const rawBuildingName = obj.buildingName;
  const buildingName =
    rawBuildingName !== undefined && rawBuildingName !== null && String(rawBuildingName).trim() !== ''
      ? String(rawBuildingName).trim().slice(0, 120)
      : undefined;

  const rawRegion = obj.region;
  const region =
    rawRegion !== undefined && rawRegion !== null && String(rawRegion).trim() !== ''
      ? String(rawRegion).trim()
      : undefined;
  if (region && !/^[a-z0-9-]{2,40}$/.test(region)) {
    return { ok: false, error: 'الحقل الاختياري «region» غير صالح (مثال: europe-west3).' };
  }

  const rawMode = obj.mode;
  let mode: 'spark-live' | 'sovereign-blaze' = 'spark-live';
  if (rawMode !== undefined && rawMode !== null && String(rawMode).trim() !== '') {
    const m = String(rawMode).trim();
    if (m === 'sovereign-blaze' || m === 'blaze') {
      mode = 'sovereign-blaze';
    } else if (m === 'spark-live' || m === 'spark') {
      mode = 'spark-live';
    } else {
      return {
        ok: false,
        error: 'الحقل الاختياري «mode» غير صالح (القيم المقبولة: spark-live أو sovereign-blaze).',
      };
    }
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
 * Always returns an explicit Arabic error naming the broken/missing field on failure.
 */
export function decodeSovereignInput(
  rawInput: string
): { ok: true; payload: SovereignDeliveryPayload } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error:
        'حقل الإعدادات فارغ. يرجى لصق كود التسليم (MKC-...) أو رابط يحتوي على ?cfg= أو كائن firebaseConfig.',
    };
  }

  // 1. Check URL or query containing cfg=
  if (/(^|[?&])cfg=/.test(trimmed)) {
    try {
      const parsedUrl = new URL(
        trimmed.startsWith('http')
          ? trimmed
          : `https://example.local/?${trimmed.replace(/^\?/, '')}`
      );
      const cfgParam = parsedUrl.searchParams.get('cfg');
      if (!cfgParam || !cfgParam.trim()) {
        return {
          ok: false,
          error: 'معامل الرابط «cfg» فارغ أو غير مكتمل. تأكد من نسخ رابط الإعداد كاملاً.',
        };
      }
      return decodeSovereignInput(cfgParam);
    } catch {
      const match = /[?&]cfg=([^&\s]+)/.exec(trimmed);
      if (match && match[1]) {
        try {
          return decodeSovereignInput(decodeURIComponent(match[1]));
        } catch {
          return {
            ok: false,
            error: 'تعذر فك ترميز معامل الرابط «cfg». تأكد من سلامة الرابط.',
          };
        }
      }
      return {
        ok: false,
        error: 'معامل الرابط «cfg» غير مكتمل أو غير صالح.',
      };
    }
  }

  // 2. Check Delivery Code (MKC-...)
  if (trimmed.toUpperCase().startsWith(DELIVERY_PREFIX)) {
    const body = trimmed.slice(DELIVERY_PREFIX.length).trim();
    if (!body) {
      return {
        ok: false,
        error: 'كود التسليم «MKC-» ناقص ولا يحتوي على بيانات الإعدادات.',
      };
    }
    try {
      const jsonStr = fromBase64Url(body);
      const parsed = JSON.parse(jsonStr);
      return validateSovereignPayload(parsed);
    } catch {
      return {
        ok: false,
        error:
          'كود التسليم (MKC) تالف أو ناقص وتعذر فك تشفيره. تأكد من نسخ الكود كاملاً بدون قص أو مسافات زائدة.',
      };
    }
  }

  // 3. Check raw JSON or Firebase Console JS object literal (`const firebaseConfig = { ... };`)
  const startIdx = trimmed.indexOf('{');
  const endIdx = trimmed.lastIndexOf('}');
  if (startIdx >= 0 && endIdx > startIdx) {
    try {
      let jsonCandidate = trimmed.slice(startIdx, endIdx + 1);
      // Remove JS comments if pasted from Firebase Console
      jsonCandidate = jsonCandidate
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      // Quote unquoted keys safely (only keys preceded by { or ,)
      jsonCandidate = jsonCandidate
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/'/g, '"')
        .replace(/,\s*}/g, '}');
      const parsed = JSON.parse(jsonCandidate);
      return validateSovereignPayload(parsed);
    } catch {
      return {
        ok: false,
        error:
          'تعذر تحليل كائن «firebaseConfig» الملصوق (تأكد من وجود الأقواس وعلامات التنصيص والحقول: projectId و apiKey و authDomain و appId).',
      };
    }
  }

  return {
    ok: false,
    error:
      'صيغة الإدخال غير معروفة. الصيغ المقبولة فقط: كود تسليم (MKC-...) أو رابط (?cfg=...) أو كائن firebaseConfig يحتوي على projectId و apiKey و authDomain و appId.',
  };
}

/**
 * Inspects the initial URL `?cfg=` parameter WITHOUT silently swallowing malformed values.
 * If `?cfg=` is present and fails parsing or field validation, returns `{ present: true, ok: false, error, raw }`
 * so the app immediately shows the field-specific error and NEVER drops into the normal login screen.
 */
export function readInitialSovereignConfigResult(): InitialSovereignConfigResult {
  if (typeof window === 'undefined') return { present: false };
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('cfg')) return { present: false };
    const cfg = url.searchParams.get('cfg') ?? '';
    if (!cfg.trim()) {
      return {
        present: true,
        ok: false,
        raw: '',
        error: 'رابط الإعداد يحتوي على معامل «cfg» فارغ. يرجى نسخ رابط الإعداد الصحيح أو لصق كود MKC مكتمل.',
      };
    }
    const decoded = decodeSovereignInput(cfg);
    if (!decoded.ok) {
      return {
        present: true,
        ok: false,
        raw: cfg,
        error: `رابط الإعداد (?cfg=) غير صالح: ${decoded.error}`,
      };
    }
    return { present: true, ok: true, payload: decoded.payload, raw: cfg };
  } catch {
    return {
      present: true,
      ok: false,
      raw: '',
      error: 'تعذر قراءة معامل الإعداد (?cfg=) من الرابط.',
    };
  }
}

export function readInitialSovereignConfigParam(): SovereignDeliveryPayload | null {
  const res = readInitialSovereignConfigResult();
  return res.present && res.ok ? res.payload : null;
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
        displayName:
          handle.auth.currentUser.displayName ?? handle.auth.currentUser.email ?? 'عضو',
        db: handle.db,
      };
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(handle.auth, provider, browserPopupRedirectResolver);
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
 * 5-Step Pre-Login Verification executed AT INPUT TIME (before any Google sign-in):
 *   1. Fields validation (projectId, apiKey, authDomain, appId + optional fields)
 *   2. Firestore database existence & project/API-key match (via fast REST probe — never hangs as fake network timeout)
 *   3. Firebase Auth & Google Sign-In availability
 *   4. Current hostname present in Authorized Domains
 *   5. Security Rules (firestore.rules) deployed and enforcing default-deny
 */
export async function runSovereignPreFlightChecks(
  rawInput: string
): Promise<SovereignPreflightReport> {
  const steps: SovereignPreflightStep[] = [
    { id: 'fields', label: '1. التحقق من الحقول المطلوبة والاختيارية', status: 'pending', detail: '' },
    { id: 'firestore', label: '2. وجود المشروع وقاعدة بيانات Firestore', status: 'pending', detail: '' },
    { id: 'google_auth', label: '3. تفعيل Firebase Authentication ومزوّد Google', status: 'pending', detail: '' },
    { id: 'authorized_domain', label: '4. وجود النطاق الحالي في Authorized Domains', status: 'pending', detail: '' },
    { id: 'security_rules', label: '5. نشر قواعد الأمان (firestore.rules)', status: 'pending', detail: '' },
  ];

  // Step 1: Fields
  const decoded = decodeSovereignInput(rawInput);
  if (!decoded.ok) {
    steps[0] = { ...steps[0], status: 'fail', detail: decoded.error };
    steps[1] = { ...steps[1], status: 'pending', detail: 'بانتظار تصحيح الحقول أولاً.' };
    steps[2] = { ...steps[2], status: 'pending', detail: 'بانتظار تصحيح الحقول أولاً.' };
    steps[3] = { ...steps[3], status: 'pending', detail: 'بانتظار تصحيح الحقول أولاً.' };
    steps[4] = { ...steps[4], status: 'pending', detail: 'بانتظار تصحيح الحقول أولاً.' };
    return { ok: false, error: decoded.error, steps };
  }

  const payload = decoded.payload;
  steps[0] = {
    ...steps[0],
    status: 'pass',
    detail: `الحقول الإلزامية مكتملة وسليمة للمشروع (${payload.projectId}).`,
  };

  const fetchWithTimeout = async (url: string, init?: RequestInit, ms = 8000): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
  const dbId = payload.firestoreDatabaseId?.trim() || '(default)';

  let firestoreOk = false;
  let authOk = false;
  let domainOk = false;
  let rulesStatus: PreflightStepStatus = 'fail';
  let rulesDetail = '';

  // Probe A: Identity Toolkit getProjectConfig (immediately detects invalid API key, non-existent project, or Auth config)
  let apiKeyInvalid = false;
  let apiKeyBelongsToOtherProject = false;
  let authNetworkFailed = false;
  let authDomains: string[] = [];

  try {
    const cfgResp = await fetchWithTimeout(
      `https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${encodeURIComponent(
        payload.apiKey
      )}`
    );
    const cfgJson = (await cfgResp.json().catch(() => ({}))) as {
      projectId?: string;
      authorizedDomains?: string[];
      error?: { message?: string };
    };

    if (!cfgResp.ok || cfgJson.error) {
      const errMsg = String(cfgJson.error?.message ?? '');
      const errUpper = errMsg.toUpperCase();
      if (
        errUpper.includes('API_KEY_INVALID') ||
        errUpper.includes('INVALID_API_KEY') ||
        errUpper.includes('API KEY NOT VALID')
      ) {
        apiKeyInvalid = true;
        steps[2] = {
          ...steps[2],
          status: 'fail',
          detail: `مفتاح «apiKey» غير صالح أو لا يتبع لمشروع Firebase موجود (${payload.projectId}).`,
        };
        steps[3] = {
          ...steps[3],
          status: 'fail',
          detail: `تعذر فحص النطاقات المصرح بها لأن المشروع (${payload.projectId}) غير موجود أو مفتاح apiKey غير صالح.`,
        };
      } else if (errUpper.includes('CONFIGURATION_NOT_FOUND')) {
        steps[2] = {
          ...steps[2],
          status: 'fail',
          detail:
            'خدمة Firebase Authentication غير مفعّلة في هذا المشروع بعد. افتح Authentication ← Get Started ← فعّل مزوّد Google.',
        };
        steps[3] = {
          ...steps[3],
          status: 'fail',
          detail: 'يجب تفعيل Authentication أولاً ثم إضافة النطاق الحالي إلى Authorized Domains.',
        };
      } else {
        steps[2] = {
          ...steps[2],
          status: 'fail',
          detail: `تعذر التحقق من إعدادات Firebase Authentication للمشروع (${payload.projectId})${errMsg ? `: ${errMsg}` : ''}.`,
        };
        steps[3] = {
          ...steps[3],
          status: 'fail',
          detail: `تعذر قراءة قائمة Authorized Domains للمشروع (${payload.projectId}).`,
        };
      }
    } else {
      authDomains = Array.isArray(cfgJson.authorizedDomains)
        ? cfgJson.authorizedDomains.map((d) => String(d).toLowerCase())
        : [];

      // Cross-check that this API key actually belongs to payload.projectId
      const expectedFirebaseAppDomain = `${payload.projectId.toLowerCase()}.firebaseapp.com`;
      const expectedWebAppDomain = `${payload.projectId.toLowerCase()}.web.app`;
      const hasAnyFirebaseDomain = authDomains.some(
        (d) => d.endsWith('.firebaseapp.com') || d.endsWith('.web.app')
      );
      if (
        hasAnyFirebaseDomain &&
        !authDomains.includes(expectedFirebaseAppDomain) &&
        !authDomains.includes(expectedWebAppDomain)
      ) {
        apiKeyBelongsToOtherProject = true;
      }

      const isHostAllowed =
        !currentHost ||
        authDomains.includes(currentHost) ||
        authDomains.some((d) => currentHost.endsWith(`.${d}`));

      if (apiKeyBelongsToOtherProject) {
        domainOk = false;
        steps[3] = {
          ...steps[3],
          status: 'fail',
          detail: `مفتاح «apiKey» لا يتبع للمشروع (${payload.projectId}) — تأكد من مطابقة apiKey مع projectId لنفس المشروع.`,
        };
      } else if (isHostAllowed) {
        domainOk = true;
        steps[3] = {
          ...steps[3],
          status: 'pass',
          detail: currentHost
            ? `النطاق الحالي (${currentHost}) مضاف ومصرّح به في Authorized Domains.`
            : 'قائمة Authorized Domains جاهزة.',
        };
      } else {
        domainOk = false;
        steps[3] = {
          ...steps[3],
          status: 'fail',
          detail: `النطاق الحالي (${currentHost}) غير موجود في Authorized Domains! أضفه من Firebase Console ← Authentication ← Settings ← Authorized domains.`,
        };
      }

      // Probe Google Sign-In provider status (best-effort, never requires login)
      if (apiKeyBelongsToOtherProject) {
        authOk = false;
        steps[2] = {
          ...steps[2],
          status: 'fail',
          detail: `مفتاح «apiKey» تابع لمشروع آخر ولا يطابق projectId (${payload.projectId}).`,
        };
      } else {
        try {
          const probeResp = await fetchWithTimeout(
            `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(
              payload.apiKey
            )}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                identifier: 'google-provider-check@gmail.com',
                continueUri:
                  typeof window !== 'undefined' ? window.location.origin : 'https://localhost',
              }),
            }
          );
          const probeJson = (await probeResp.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          const probeErr = String(probeJson.error?.message ?? '').toUpperCase();
          if (probeErr.includes('OPERATION_NOT_ALLOWED')) {
            authOk = false;
            steps[2] = {
              ...steps[2],
              status: 'fail',
              detail:
                'مزوّد تسجيل الدخول بحساب Google غير مفعّل في هذا المشروع. افتح Authentication ← Sign-in method ← Google ← Enable.',
            };
          } else if (probeErr.includes('API_KEY_INVALID') || probeErr.includes('INVALID_API_KEY')) {
            authOk = false;
            steps[2] = {
              ...steps[2],
              status: 'fail',
              detail: 'مفتاح «apiKey» غير صالح لخدمة Firebase Authentication.',
            };
          } else {
            authOk = true;
            steps[2] = {
              ...steps[2],
              status: 'pass',
              detail:
                'خدمة Firebase Authentication مفعّلة على المشروع وجاهزة لتسجيل الدخول بحساب Google.',
            };
          }
        } catch {
          authOk = false;
          steps[2] = {
            ...steps[2],
            status: 'fail',
            detail: 'فشل الاتصال بالشبكة أثناء فحص مزوّد Google. تحقق من الإنترنت وأعد المحاولة.',
          };
        }
      }
    }
  } catch {
    authNetworkFailed = true;
    steps[2] = {
      ...steps[2],
      status: 'fail',
      detail: 'فشل الاتصال بالشبكة أثناء التواصل مع خوادم Firebase Authentication. تحقق من اتصالك بالإنترنت.',
    };
    steps[3] = {
      ...steps[3],
      status: 'fail',
      detail: 'تعذر فحص Authorized Domains بسبب انقطاع الاتصال بالشبكة.',
    };
  }

  // Probe B: Fast Firestore REST API check (strictly distinguishes non-existent project / invalid apiKey / missing DB / open rules / active rules / genuine network failure)
  if (apiKeyInvalid) {
    steps[1] = {
      ...steps[1],
      status: 'fail',
      detail: `المشروع (${payload.projectId}) غير موجود أو أن مفتاح «apiKey» غير صالح ولا يتبع له.`,
    };
    rulesStatus = 'fail';
    rulesDetail = `تعذر التحقق من قواعد الأمان لأن المشروع (${payload.projectId}) غير موجود أو مفتاح apiKey غير صالح.`;
  } else if (apiKeyBelongsToOtherProject) {
    steps[1] = {
      ...steps[1],
      status: 'fail',
      detail: `مفتاح «apiKey» المدخل لا يتبع للمشروع (${payload.projectId}). تأكد من نسخ كامل إعدادات نفس المشروع.`,
    };
    rulesStatus = 'fail';
    rulesDetail = 'صحّح مطابقة apiKey مع projectId أولاً للتحقق من قواعد الأمان.';
  } else {
    try {
      const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        payload.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/system/healthcheck?key=${encodeURIComponent(
        payload.apiKey
      )}`;
      const fsResp = await fetchWithTimeout(firestoreUrl);
      const fsJson = (await fsResp.json().catch(() => ({}))) as {
        error?: { code?: number; status?: string; message?: string };
      };
      const fsErrMsg = String(fsJson.error?.message ?? '');
      const fsErrLower = fsErrMsg.toLowerCase();
      const fsErrStatus = String(fsJson.error?.status ?? '').toUpperCase();

      if (fsResp.ok) {
        // HTTP 200 without auth => Firestore exists, BUT Security Rules are wide open (Test Mode)
        firestoreOk = true;
        steps[1] = {
          ...steps[1],
          status: 'pass',
          detail: `تم العثور على قاعدة Firestore في المشروع (${payload.projectId}) والاتصال بها بنجاح.`,
        };
        rulesStatus = 'fail';
        rulesDetail =
          'قاعدة البيانات مفتوحة حالياً للقراءة بدون تسجيل دخول (وضع الاختبار). يجب نسخ ونشر قواعد firestore.rules أعلاه أولاً.';
      } else if (fsResp.status === 404 || fsErrStatus === 'NOT_FOUND') {
        if (
          fsErrLower.includes('project') &&
          (fsErrLower.includes('does not exist') || fsErrLower.includes('not found'))
        ) {
          firestoreOk = false;
          steps[1] = {
            ...steps[1],
            status: 'fail',
            detail: `المشروع (${payload.projectId}) غير موجود في Firebase. تأكد من كتابة projectId الصحيح.`,
          };
          rulesStatus = 'fail';
          rulesDetail = `المشروع (${payload.projectId}) غير موجود — لا يمكن التحقق من قواعد الأمان.`;
        } else if (
          fsErrLower.includes('database') &&
          (fsErrLower.includes('does not exist') || fsErrLower.includes('not found'))
        ) {
          firestoreOk = false;
          steps[1] = {
            ...steps[1],
            status: 'fail',
            detail: `المشروع (${payload.projectId}) موجود ولكن قاعدة بيانات Firestore (${dbId}) غير مُنشأة بعد. أنشئ قاعدة Firestore داخل Firebase Console أولاً.`,
          };
          rulesStatus = 'fail';
          rulesDetail = 'لا يمكن التحقق من قواعد الأمان قبل إنشاء قاعدة Firestore.';
        } else {
          // Document "system/healthcheck" not found => unauthenticated read PASSED rules => Test Mode / Open Rules!
          firestoreOk = true;
          steps[1] = {
            ...steps[1],
            status: 'pass',
            detail: `تم الاتصال بنجاح بقاعدة Firestore في المشروع (${payload.projectId}).`,
          };
          rulesStatus = 'fail';
          rulesDetail =
            'قاعدة البيانات مفتوحة حالياً للقراءة بدون تسجيل دخول (وضع الاختبار). يجب نسخ ونشر قواعد firestore.rules أعلاه قبل البدء.';
        }
      } else if (fsResp.status === 403 || fsErrStatus === 'PERMISSION_DENIED') {
        if (
          fsErrLower.includes('api key') ||
          fsErrLower.includes('api_key') ||
          fsErrLower.includes('consumer') ||
          fsErrLower.includes('does not match')
        ) {
          firestoreOk = false;
          steps[1] = {
            ...steps[1],
            status: 'fail',
            detail: `المشروع (${payload.projectId}) غير موجود أو أن مفتاح «apiKey» لا يتبع له.`,
          };
          rulesStatus = 'fail';
          rulesDetail = 'تحقق من مطابقة projectId و apiKey أولاً.';
        } else if (
          fsErrLower.includes('has not been used') ||
          fsErrLower.includes('disabled') ||
          fsErrLower.includes('firestore api')
        ) {
          firestoreOk = false;
          steps[1] = {
            ...steps[1],
            status: 'fail',
            detail: `خدمة Cloud Firestore غير مفعّلة في المشروع (${payload.projectId}). فعّل Firestore من Firebase Console أولاً.`,
          };
          rulesStatus = 'fail';
          rulesDetail = 'فعّل قاعدة بيانات Firestore أولاً ثم انشر قواعد الأمان.';
        } else if (fsErrLower.includes('project') && fsErrLower.includes('not found')) {
          firestoreOk = false;
          steps[1] = {
            ...steps[1],
            status: 'fail',
            detail: `المشروع (${payload.projectId}) غير موجود في Firebase.`,
          };
          rulesStatus = 'fail';
          rulesDetail = 'المشروع غير موجود.';
        } else {
          // Standard Firestore Security Rules denial ("Missing or insufficient permissions.") => DB exists AND rules are active!
          firestoreOk = true;
          steps[1] = {
            ...steps[1],
            status: 'pass',
            detail: `قاعدة Firestore في المشروع (${payload.projectId}) موجودة ونشطة.`,
          };
          rulesStatus = 'pass';
          rulesDetail = 'قواعد الأمان منشورة وتمنع الوصول غير المصرح به (Default-Deny نشط).';
        }
      } else if (fsResp.status === 400 || fsErrStatus === 'INVALID_ARGUMENT') {
        firestoreOk = false;
        steps[1] = {
          ...steps[1],
          status: 'fail',
          detail: `المشروع (${payload.projectId}) غير موجود أو أن مفتاح «apiKey» غير صالح لهذا المشروع.`,
        };
        rulesStatus = 'fail';
        rulesDetail = 'صحّح projectId و apiKey أولاً.';
      } else {
        firestoreOk = false;
        steps[1] = {
          ...steps[1],
          status: 'fail',
          detail: `المشروع (${payload.projectId}) غير متاح أو رفض الاتصال (${fsResp.status}${fsErrMsg ? ` — ${fsErrMsg}` : ''}).`,
        };
        rulesStatus = 'fail';
        rulesDetail = 'تعذر التحقق من قواعد الأمان.';
      }
    } catch {
      firestoreOk = false;
      steps[1] = {
        ...steps[1],
        status: 'fail',
        detail: authNetworkFailed
          ? 'فشل الاتصال بالشبكة — تعذر الوصول إلى خوادم Firebase. تأكد من اتصالك بالإنترنت ثم أعد المحاولة.'
          : 'فشل الاتصال بالشبكة أثناء فحص قاعدة بيانات Firestore. تحقق من اتصالك بالإنترنت وأعد المحاولة.',
      };
      rulesStatus = 'fail';
      rulesDetail = 'تعذر التحقق من قواعد الأمان بسبب فشل الاتصال بالشبكة.';
    }
  }

  steps[4] = {
    ...steps[4],
    status: rulesStatus,
    detail: rulesDetail,
  };

  // STRICT: ALL 5 steps MUST pass ('pass') — no 'warn' or partial pass allowed
  const allPassed =
    firestoreOk &&
    authOk &&
    domainOk &&
    rulesStatus === 'pass' &&
    steps.every((s) => s.status === 'pass');
  const firstFail = steps.find((s) => s.status !== 'pass');

  return {
    ok: allPassed,
    payload,
    error: firstFail ? firstFail.detail : undefined,
    steps,
  };
}

export async function testSovereignProjectConnection(
  payload: SovereignDeliveryPayload
): Promise<SovereignConnectionCheck> {
  const report = await runSovereignPreFlightChecks(encodeSovereignDeliveryCode(payload));
  if (report.ok) {
    return {
      ok: true,
      status: 'connected',
      message: `تم التحقق بنجاح من مشروع العميل (${payload.projectId}): الحقول و Firestore و Authentication و Authorized Domains وقواعد الأمان جاهزة بالكامل.`,
    };
  }
  const failedStep = report.steps.find((s) => s.status === 'fail');
  return {
    ok: false,
    status:
      failedStep?.id === 'fields'
        ? 'invalid_config'
        : failedStep?.id === 'firestore'
          ? 'project_not_found'
          : 'rules_or_auth_needed',
    message: report.error ?? `توجد خطوات إعداد غير مكتملة في المشروع (${payload.projectId}).`,
    hint: 'راجع الخطوات المعلّمة بالأحمر أعلاه وأكملها قبل ربط العمارة.',
  };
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
          mode: record.mode ?? 'spark-live',
          publicConfig: record.publicConfig,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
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
