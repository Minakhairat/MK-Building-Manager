import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import { ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check';
import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import {
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { getSyncHubConfig, resolveHubConfig, type HubPublicConfig } from '../config/hubConfig';
import {
  OperationType,
  handleFirestoreError,
  testHubFirestoreConnection,
} from './hubFirestoreError';

/**
 * MK Building Manager — Central Hub Identity Service (Split Persistence Model, E1-DEF-001)
 *
 * Security Architecture:
 * - Hub Auth uses `indexedDBLocalPersistence` strictly for Global Identity convenience
 *   (name, email, building directory links).
 * - Hub Auth NEVER stores or accesses any customer building's financial ledger or documents.
 * - Switching to a building exchanges the Hub ID token for an in-memory Tenant Auth session.
 */

const HUB_APP_NAME = 'mk-building-manager-app';

let hubAppInstance: FirebaseApp | null = null;
let hubAuthInstance: Auth | null = null;
let hubFunctionsInstance: Functions | null = null;
let hubDbInstance: Firestore | null = null;

export interface HubUserProfile {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

function toProfile(user: User | null): HubUserProfile | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? user.email?.split('@')[0] ?? 'مستخدم',
    emailVerified: user.emailVerified,
  };
}

async function syncHubUserProfile(db: Firestore, auth: Auth, user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const fullName = (user.displayName ?? user.email.split('@')[0] ?? 'مستخدم').trim().slice(0, 120) || 'مستخدم';
  const email = user.email.trim().slice(0, 254);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        fullName,
        email,
        preferredLocale: 'ar',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        fullName,
        email,
        preferredLocale: 'ar',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(auth, error, OperationType.WRITE, userPath);
  }
}

function initHubSdk(cfg: HubPublicConfig): {
  app: FirebaseApp;
  auth: Auth;
  functions: Functions;
  db: Firestore;
} {
  if (hubAppInstance && hubAuthInstance && hubFunctionsInstance && hubDbInstance) {
    return {
      app: hubAppInstance,
      auth: hubAuthInstance,
      functions: hubFunctionsInstance,
      db: hubDbInstance,
    };
  }

  const existing = getApps().find((a) => a.name === HUB_APP_NAME);
  const app =
    existing ??
    initializeApp(
      {
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain,
        projectId: cfg.projectId,
        appId: cfg.appId,
        storageBucket: cfg.storageBucket,
      },
      HUB_APP_NAME
    );

  // Split persistence policy: Hub identity persists across PWA restarts for smooth UX;
  // Tenant financial sessions NEVER persist to disk (strictly inMemoryPersistence).
  // Include browserPopupRedirectResolver so signInWithPopup works reliably without auth/argument-error.
  let auth: Auth;
  try {
    auth = initializeAuth(app, {
      persistence: indexedDBLocalPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    auth = getAuth(app);
  }

  if (cfg.recaptchaSiteKey && typeof window !== 'undefined') {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(cfg.recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // App Check already initialized
    }
  }

  const functions = getFunctions(app, cfg.region);
  const db = cfg.firestoreDatabaseId
    ? getFirestore(app, cfg.firestoreDatabaseId)
    : getFirestore(app);

  if (typeof window !== 'undefined') {
    void testHubFirestoreConnection(db);
  }

  hubAppInstance = app;
  hubAuthInstance = auth;
  hubFunctionsInstance = functions;
  hubDbInstance = db;
  return { app, auth, functions, db };
}

export function getHubFirestore(): Firestore | null {
  if (hubDbInstance) return hubDbInstance;
  const cfg = getSyncHubConfig();
  if (!cfg) return null;
  return initHubSdk(cfg).db;
}

export function getHubAuth(): Auth | null {
  if (hubAuthInstance) return hubAuthInstance;
  const cfg = getSyncHubConfig();
  if (!cfg) return null;
  return initHubSdk(cfg).auth;
}

export async function ensureHubReady(): Promise<{
  app: FirebaseApp;
  auth: Auth;
  functions: Functions;
  db: Firestore;
} | null> {
  const cfg = await resolveHubConfig();
  if (!cfg) return null;
  return initHubSdk(cfg);
}

export function subscribeHubAuth(callback: (user: HubUserProfile | null) => void): () => void {
  const cfg = getSyncHubConfig();
  if (cfg) {
    const { auth, db } = initHubSdk(cfg);
    return onAuthStateChanged(auth, (u) => {
      if (u && u.emailVerified) {
        void syncHubUserProfile(db, auth, u).catch(() => {
          // Structured error already logged by handleFirestoreError
        });
      }
      callback(toProfile(u));
    });
  }

  // Async fallback for Firebase Hosting `/__/firebase/init.json` auto-discovery
  let unsub: (() => void) | null = null;
  let cancelled = false;
  void ensureHubReady().then((sdk) => {
    if (cancelled) return;
    if (!sdk) {
      callback(null);
      return;
    }
    unsub = onAuthStateChanged(sdk.auth, (u) => {
      if (u && u.emailVerified) {
        void syncHubUserProfile(sdk.db, sdk.auth, u).catch(() => {
          // Structured error already logged by handleFirestoreError
        });
      }
      callback(toProfile(u));
    });
  });

  return () => {
    cancelled = true;
    unsub?.();
  };
}

export function translateFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');

  if (code === 'auth/operation-not-allowed' || rawMessage.includes('auth/operation-not-allowed')) {
    return 'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل حاليًا على الخادم. يرجى استخدام زر «المتابعة بحساب جوجل».';
  }
  if (code === 'auth/popup-blocked' || rawMessage.includes('auth/popup-blocked')) {
    return 'قام المتصفح بحظر نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مرة أخرى.';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    rawMessage.includes('auth/popup-closed-by-user')
  ) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
  }
  if (code === 'auth/network-request-failed' || rawMessage.includes('auth/network-request-failed')) {
    return 'تعذر الاتصال بالخادم. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    rawMessage.includes('auth/invalid-credential')
  ) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  }
  if (code === 'auth/invalid-email' || rawMessage.includes('auth/invalid-email')) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (code === 'auth/email-already-in-use' || rawMessage.includes('auth/email-already-in-use')) {
    return 'هذا البريد الإلكتروني مسجل مسبقًا. يرجى تسجيل الدخول أو استعادة كلمة المرور.';
  }
  if (code === 'auth/weak-password' || rawMessage.includes('auth/weak-password')) {
    return 'كلمة المرور ضعيفة جدًا؛ يجب ألا تقل عن 8 أحرف.';
  }
  if (code === 'auth/too-many-requests' || rawMessage.includes('auth/too-many-requests')) {
    return 'تم إجراء محاولات متكررة أكثر من المسموح. يرجى الانتظار بضع دقائق ثم المحاولة مجددًا.';
  }
  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    return 'النطاق الحالي غير مصرح به في إعدادات Firebase Authentication.';
  }
  if (code === 'auth/user-disabled' || rawMessage.includes('auth/user-disabled')) {
    return 'تم تعطيل هذا الحساب. يرجى التواصل مع إدارة المنصة.';
  }
  if (rawMessage && /[\u0600-\u06FF]/.test(rawMessage)) {
    return rawMessage;
  }
  return 'تعذر إتمام عملية المصادقة حاليًا. يرجى المحاولة مرة أخرى أو الدخول بحساب جوجل.';
}

export async function signUpWithHubEmail(params: {
  fullName: string;
  email: string;
  password: string;
}): Promise<HubUserProfile> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('منصة الربط السحابي غير مفعلة في وضع العرض التجريبي.');
  }
  try {
    const cred = await createUserWithEmailAndPassword(sdk.auth, params.email.trim(), params.password);
    await updateProfile(cred.user, { displayName: params.fullName.trim() });
    await sendEmailVerification(cred.user);
    return toProfile(cred.user)!;
  } catch (error) {
    throw new Error(translateFirebaseAuthError(error));
  }
}

export async function signInWithHubEmail(email: string, password: string): Promise<HubUserProfile> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('منصة الربط السحابي غير مفعلة في وضع العرض التجريبي.');
  }
  try {
    const cred = await signInWithEmailAndPassword(sdk.auth, email.trim(), password);
    if (cred.user.emailVerified) {
      await syncHubUserProfile(sdk.db, sdk.auth, cred.user);
    }
    return toProfile(cred.user)!;
  } catch (error) {
    throw new Error(translateFirebaseAuthError(error));
  }
}

export async function signInWithHubGoogle(): Promise<HubUserProfile> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('منصة الربط السحابي غير مفعلة في وضع العرض التجريبي.');
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(sdk.auth, provider, browserPopupRedirectResolver);
    if (cred.user.emailVerified) {
      await syncHubUserProfile(sdk.db, sdk.auth, cred.user);
    }
    return toProfile(cred.user)!;
  } catch (error) {
    throw new Error(translateFirebaseAuthError(error));
  }
}

export async function requestHubPasswordReset(email: string): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('منصة الربط السحابي غير مفعلة في وضع العرض التجريبي.');
  }
  try {
    await sendPasswordResetEmail(sdk.auth, email.trim());
  } catch (error) {
    throw new Error(translateFirebaseAuthError(error));
  }
}

export async function getHubPlatformIdToken(forceRefresh = false): Promise<string> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحسابك أولًا.');
  }
  return sdk.auth.currentUser.getIdToken(forceRefresh);
}

export async function signOutHub(): Promise<void> {
  if (!hubAuthInstance) return;
  await signOut(hubAuthInstance);
}

export async function callHubFunction<TReq, TRes>(name: string, payload: TReq): Promise<TRes> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('منصة الربط السحابي غير مفعلة في وضع العرض التجريبي.');
  }
  const fn = httpsCallable<TReq, TRes>(sdk.functions, name);
  const res = await fn(payload);
  return res.data;
}
