/**
 * MK Building Manager — Firebase Auth & Firestore Error Handler & Arabic Translator
 *
 * Ensures ZERO raw English Firebase error messages leak into user-facing banners,
 * while retaining structured diagnostic context for debugging Firestore rules.
 */

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function extractFirebaseErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code?: unknown }).code ?? '').trim().toLowerCase();
    if (code) return code;
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const match = /\((auth\/[a-z0-9-]+|firestore\/[a-z0-9-]+|[a-z0-9-]+\/[a-z0-9-]+)\)/i.exec(msg);
  if (match) return match[1].toLowerCase();
  if (/permission[-_ ]denied|missing or insufficient permissions/i.test(msg)) {
    return 'permission-denied';
  }
  if (/not[-_ ]found/i.test(msg)) return 'not-found';
  if (/unavailable|offline|network/i.test(msg)) return 'unavailable';
  if (/deadline[-_ ]exceeded|timeout/i.test(msg)) return 'deadline-exceeded';
  return '';
}

/**
 * Translates ANY Firebase Auth or Firestore error into clear, actionable Arabic.
 * Guarantees no raw "Firebase: Error (...)" string is ever displayed to the user.
 */
export function translateFirebaseError(
  error: unknown,
  fallback = 'تعذر إتمام العملية حالياً. يرجى المحاولة مرة أخرى.'
): string {
  const code = extractFirebaseErrorCode(error);
  const rawMsg = error instanceof Error ? error.message : typeof error === 'string' ? error : '';

  switch (code) {
    // Auth errors
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'تم إلغاء نافذة تسجيل الدخول قبل إتمامها. يمكنك المحاولة مرة أخرى.';
    case 'auth/popup-blocked':
      return 'المتصفح منع فتح نافذة تسجيل الدخول بحساب جوجل. اسمح بالنوافذ المنبثقة ثم حاول مجدداً.';
    case 'auth/unauthorized-domain':
      return 'هذا النطاق غير مضاف في قائمة النطاقات المصرح بها في مشروع Firebase (Authorized Domains).';
    case 'auth/operation-not-allowed':
      return 'طريقة الدخول هذه غير مفعّلة في مشروع Firebase. يرجى تسجيل الدخول بحساب جوجل.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'بيانات الدخول غير صحيحة. يرجى التحقق والمحاولة مرة أخرى.';
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مسجل مسبقاً. يرجى تسجيل الدخول بدلاً من إنشاء حساب جديد.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة جداً. يجب ألا تقل عن 6 أحرف.';
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/too-many-requests':
      return 'تم تجاوز عدد المحاولات المسموح بها مؤقتاً. انتظر قليلاً ثم أعد المحاولة.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بخوادم المصادقة. تأكد من اتصالك بالإنترنت ثم أعد المحاولة.';
    case 'auth/user-disabled':
      return 'تم إيقاف هذا الحساب. يرجى التواصل مع إدارة الاتحاد.';
    case 'auth/requires-recent-login':
      return 'يلزم إعادة تسجيل الدخول بحساب جوجل لإتمام هذا الإجراء الأمني.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'إعدادات مشروع Firebase (API Key أو App ID) غير صحيحة. تأكد من كود التسليم.';

    // Firestore & Functions errors
    case 'permission-denied':
    case 'firestore/permission-denied':
      return 'ليس لديك صلاحية تنفيذ هذا الإجراء في قاعدة البيانات، أو أن قواعد الأمان لم تُفعَّل بعد لهذا الحساب.';
    case 'unauthenticated':
    case 'firestore/unauthenticated':
      return 'انتهت جلستك أو لم تسجّل الدخول بعد. يرجى تسجيل الدخول بحساب جوجل ثم إعادة المحاولة.';
    case 'not-found':
    case 'firestore/not-found':
      return 'السجل أو العمارة المطلوبة غير موجودة. تأكد من رقم العمارة أو الكود المدخل.';
    case 'already-exists':
    case 'firestore/already-exists':
      return 'هذا السجل موجود بالفعل ولا يمكن إنشاؤه مرة أخرى.';
    case 'failed-precondition':
    case 'firestore/failed-precondition':
      return 'تعذر تنفيذ العملية لأن قاعدة البيانات أو الفهارس غير مهيأة بعد لهذا الإجراء.';
    case 'unavailable':
    case 'firestore/unavailable':
      return 'تعذر الوصول إلى خادم قاعدة البيانات حالياً. تأكد من الاتصال بالإنترنت وأعد المحاولة.';
    case 'deadline-exceeded':
    case 'firestore/deadline-exceeded':
      return 'استغرق الاتصال وقتاً أطول من المعتاد. تحقق من جودة الإنترنت وحاول مرة أخرى.';
    case 'resource-exhausted':
    case 'firestore/resource-exhausted':
      return 'تم الوصول للحد اليومي المجاني لمشروع Firebase مؤقتاً. حاول لاحقاً أو راجع حصص المشروع.';
    case 'invalid-argument':
    case 'firestore/invalid-argument':
      return 'البيانات المدخلة غير صالحة أو تحتوي على تنسيق غير مدعوم. راجع الحقول وأعد المحاولة.';
    case 'cancelled':
    case 'firestore/cancelled':
      return 'تم إلغاء العملية قبل اكتمالها.';
    default:
      break;
  }

  // If the message is already clean Arabic (no raw "Firebase:" or English stack text), keep it
  const hasArabic = /[\u0600-\u06FF]/.test(rawMsg);
  const looksLikeRawFirebase =
    /firebase:|firestore|auth\/|permission_denied|missing or insufficient|failed to get document|client is offline/i.test(
      rawMsg
    );

  if (hasArabic && !looksLikeRawFirebase && rawMsg.trim().length > 0) {
    return rawMsg.trim();
  }

  return fallback;
}

export async function testHubFirestoreConnection(db: import('firebase/firestore').Firestore): Promise<void> {
  try {
    const { doc, getDocFromServer } = await import('firebase/firestore');
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function handleFirestoreError(
  authOrError: unknown,
  errorOrOperationType: unknown,
  operationTypeOrPath: OperationType | string | null,
  pathOrUser?: string | null | {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    isAnonymous: boolean;
    tenantId: string | null;
    providerData: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoURL: string | null;
    }>;
  }
): never {
  let error: unknown;
  let operationType: OperationType;
  let path: string | null;
  let currentUser: {
    uid?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerData?: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoURL: string | null;
    }>;
  } | null | undefined;

  if (
    authOrError &&
    typeof authOrError === 'object' &&
    'currentUser' in authOrError &&
    typeof errorOrOperationType !== 'undefined' &&
    Object.values(OperationType).includes(operationTypeOrPath as OperationType)
  ) {
    currentUser = (authOrError as { currentUser?: typeof currentUser }).currentUser;
    error = errorOrOperationType;
    operationType = operationTypeOrPath as OperationType;
    path = typeof pathOrUser === 'string' ? pathOrUser : null;
  } else {
    error = authOrError;
    operationType = errorOrOperationType as OperationType;
    path = typeof operationTypeOrPath === 'string' ? operationTypeOrPath : null;
    currentUser =
      pathOrUser && typeof pathOrUser === 'object'
        ? (pathOrUser as typeof currentUser)
        : undefined;
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(translateFirebaseError(error));
}
