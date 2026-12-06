import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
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
 * MK Building Manager — Central Hub Identity Service (Google-Only Live Auth)
 *
 * Security Architecture:
 * - Live authentication uses Google Sign-In exclusively (zero password credentials).
 * - Hub Auth uses `indexedDBLocalPersistence` strictly for Global Identity convenience
 *   (name, email, building directory links).
 * - Hub Auth NEVER stores or accesses any customer building's financial ledger or documents.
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
          // Non-fatal background profile sync
        });
      }
      callback(toProfile(u));
    });
  }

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
          // Non-fatal background profile sync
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
    return 'مزوّد تسجيل الدخول بحساب Google غير مفعّل في مشروع Firebase. فعّله من Authentication ← Sign-in method.';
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
  if (code === 'auth/too-many-requests' || rawMessage.includes('auth/too-many-requests')) {
    return 'تم إجراء محاولات متكررة أكثر من المسموح. يرجى الانتظار بضع دقائق ثم المحاولة مجددًا.';
  }
  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    return 'النطاق الحالي غير مصرح به في إعدادات Firebase Authentication (أضفه في Authorized domains).';
  }
  if (code === 'auth/user-disabled' || rawMessage.includes('auth/user-disabled')) {
    return 'تم تعطيل هذا الحساب. يرجى التواصل مع إدارة المنصة.';
  }
  if (rawMessage && /[\u0600-\u06FF]/.test(rawMessage)) {
    return rawMessage;
  }
  return 'تعذر إتمام تسجيل الدخول بحساب Google حاليًا. يرجى المحاولة مرة أخرى.';
}

export async function signInWithHubGoogle(): Promise<HubUserProfile> {
  const sdk = await ensureHubReady();
  if (!sdk) {
    throw new Error('تعذر تهيئة خدمة تسجيل الدخول بحساب Google حاليًا. تحقق من إعدادات المشروع أو حدّث الصفحة.');
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(sdk.auth, provider, browserPopupRedirectResolver);
    // Keep profile sync non-fatal so a transient Firestore error never poisons a completed Google sign-in
    if (cred.user.emailVerified) {
      try {
        await syncHubUserProfile(sdk.db, sdk.auth, cred.user);
      } catch {
        // Non-fatal: auth succeeded cleanly
      }
    }
    return toProfile(cred.user)!;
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
    throw new Error('تعذر الاتصال بخدمة الربط السحابي حاليًا. تأكد من إعداد مشروع Firebase.');
  }
  const fn = httpsCallable<TReq, TRes>(sdk.functions, name);
  const res = await fn(payload);
  return res.data;
}
