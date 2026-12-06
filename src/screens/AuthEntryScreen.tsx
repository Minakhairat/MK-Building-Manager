import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  Database,
  KeyRound,
  LogOut,
  Mail,
  Plus,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { BuildingData, DemoRole } from '../types';
import { computeBuildingSummary, formatEgp } from '../utils/calculations';
import {
  requestHubPasswordReset,
  signInWithHubEmail,
  signInWithHubGoogle,
  signOutHub,
  signUpWithHubEmail,
  translateFirebaseAuthError,
  type HubUserProfile,
} from '../services/hubAuthService';
import type { HubBuildingLink } from '../services/hubDirectoryService';

const EMAIL_AUTH_ENABLED = import.meta.env.VITE_ENABLE_EMAIL_AUTH === 'true';

const DEMO_ROLES: Array<{ role: DemoRole; desc: string }> = [
  { role: 'رئيس اتحاد الملاك', desc: 'صلاحيات الإدارة الكاملة، الاعتماد، التصويت، ودعوات الـ QR' },
  { role: 'أمين الصندوق', desc: 'مراجعة إثباتات السداد، إصدار الإيصالات، والخزنة والميزانية' },
  { role: 'عضو مجلس إدارة', desc: 'متابعة التقارير والصيانة والموردين والجمعية العمومية (قراءة ورقابة)' },
  { role: 'مالك وحدة', desc: 'وحداته فقط: كشف الحساب المجمّع، إيصالاته، إرسال إثبات السداد، والتصويت' },
  { role: 'مستأجر', desc: 'وحدته المؤجّرة فقط: مستحقات التشغيل وإيصالاته، بعزل كامل عن المالك والاحتياطي وخزينة العمارة' },
];

interface AuthEntryScreenProps {
  hubConfigured: boolean;
  hubUser: HubUserProfile | null;
  hubBuildings: HubBuildingLink[];
  liveConnecting: boolean;
  liveError: string | null;
  revocationNotice: string | null;
  onDismissRevocation: () => void;
  onOpenLiveBuilding: (link: HubBuildingLink) => void;
  onSignOutLive?: () => void | Promise<void>;
  // Demo mode controls
  demoBuildings: BuildingData[];
  activeDemoBuildingId: string;
  activeRole: DemoRole;
  onSelectDemoBuilding: (id: string) => void;
  onSelectRole: (role: DemoRole) => void;
  onEnterDemo: () => void;
  onOpenWizard: () => void;
  onOpenJoin: () => void;
}

export const AuthEntryScreen: React.FC<AuthEntryScreenProps> = ({
  hubConfigured,
  hubUser,
  hubBuildings,
  liveConnecting,
  liveError,
  revocationNotice,
  onDismissRevocation,
  onOpenLiveBuilding,
  onSignOutLive,
  demoBuildings,
  activeDemoBuildingId,
  activeRole,
  onSelectDemoBuilding,
  onSelectRole,
  onEnterDemo,
  onOpenWizard,
  onOpenJoin,
}) => {
  const [entryTab, setEntryTab] = useState<'live' | 'demo'>(
    hubConfigured || hubUser ? 'live' : 'demo'
  );
  const [authSubMode, setAuthSubMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Section 0.5: Whenever an active live session or Hub config hydrates on reload, keep Live tab active
  useEffect(() => {
    if (hubUser || hubConfigured) {
      setEntryTab('live');
    }
  }, [hubUser, hubConfigured]);

  // Section 0.4: Clean sign-out with zero stale error banners
  const handleCleanSignOut = async () => {
    setAuthError(null);
    setAuthMessage(null);
    try {
      if (onSignOutLive) {
        await onSignOutLive();
      } else {
        await signOutHub();
      }
    } catch {
      // Never show an authentication failure banner on intentional sign-out
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    if (authSubMode === 'signup' && fullName.trim().length < 2) {
      setAuthError('يرجى إدخال الاسم الكامل (حرفين على الأقل).');
      return;
    }
    if (authSubMode !== 'reset' && password.length < 8) {
      setAuthError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
      return;
    }
    setBusy(true);
    try {
      if (authSubMode === 'signup') {
        await signUpWithHubEmail({ fullName, email: trimmedEmail, password });
        setAuthMessage(
          'تم إنشاء حسابك بنجاح! أرسلنا رسالة تأكيد إلى بريدك الإلكتروني — يرجى تفعيله قبل فتح العمارات.'
        );
      } else if (authSubMode === 'reset') {
        await requestHubPasswordReset(trimmedEmail);
        setAuthMessage('تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.');
      } else {
        await signInWithHubEmail(trimmedEmail, password);
      }
    } catch (err) {
      setAuthError(translateFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthMessage(null);
    setBusy(true);
    try {
      await signInWithHubGoogle();
    } catch (err) {
      setAuthError(translateFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-3 sm:p-8">
      <div className="max-w-3xl w-full mx-auto my-auto bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 space-y-5 sm:space-y-6">
        {/* Brand Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 sm:pb-5">
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-3xl font-bold text-slate-900">
              MK Building Manager
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
              إدارة اتحاد الملاك بوضوح البنوك · قاعدة بيانات Firebase مستقلة لكل عمارة
            </p>
          </div>
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
        </div>

        {revocationNotice && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-950 flex items-start justify-between gap-3">
            <span className="leading-relaxed">{revocationNotice}</span>
            <button
              type="button"
              onClick={onDismissRevocation}
              className="font-semibold text-rose-800 hover:underline shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 sm:gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setEntryTab('live')}
            className={`py-2.5 px-2 sm:px-3 min-h-[44px] rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              entryTab === 'live'
                ? 'bg-white text-slate-900 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            التشغيل الحي
          </button>
          <button
            type="button"
            onClick={() => setEntryTab('demo')}
            className={`py-2.5 px-2 sm:px-3 min-h-[44px] rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              entryTab === 'demo'
                ? 'bg-white text-slate-900 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            المعاينة التفاعلية
          </button>
        </div>

        {/* LIVE AUTH & BUILDING DIRECTORY TAB */}
        {entryTab === 'live' && (
          <div className="space-y-5">
            {hubUser ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{hubUser.displayName}</div>
                    <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                      {hubUser.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCleanSignOut()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 bg-white rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>تسجيل الخروج</span>
                  </button>
                </div>

                {!hubUser.emailVerified && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950">
                    بريدك الإلكتروني غير مفعّل بعد. يرجى فتح رسالة التفعيل في بريدك ثم تحديث الصفحة للدخول إلى بيانات العمارات.
                  </div>
                )}

                {liveError && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900">
                    {liveError}
                  </div>
                )}

                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      عماراتك المرتبطة بحسابك
                    </h2>
                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
                      <button
                        type="button"
                        onClick={onOpenWizard}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>إنشاء عمارة</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenJoin}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span>انضمام بكود</span>
                      </button>
                    </div>
                  </div>

                  {hubBuildings.length > 0 ? (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {hubBuildings.map((link) => (
                        <div
                          key={link.buildingId}
                          className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 break-words flex flex-wrap items-center gap-2">
                              <span>{link.buildingName}</span>
                              {link.sovereignProjectId && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-mono-num font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                                  <Database className="w-3 h-3" />
                                  <span>{link.sovereignProjectId}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              الحالة: {link.status === 'active' ? 'جاهزة للتشغيل' : 'بانتظار إكمال الربط'}
                              {link.sovereignProjectId ? ' · مشروع Firebase مستقل خاص بالعميل' : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={liveConnecting || link.status !== 'active'}
                            onClick={() => onOpenLiveBuilding(link)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40 shrink-0"
                          >
                            <span>{liveConnecting ? 'جارٍ الاتصال الآمن...' : 'فتح العمارة'}</span>
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-6 border border-dashed border-slate-200 rounded-xl text-center space-y-2">
                      <p className="text-sm font-semibold text-slate-800">
                        لا توجد عمارات مرتبطة بحسابك بعد
                      </p>
                      <p className="text-xs text-slate-500">
                        ابدأ بإنشاء عمارة جديدة كرئيس اتحاد ملاك، أو أدخل كود الدعوة المرسل لك من عمارتك.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : !hubConfigured ? (
              <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-6 h-6 text-teal-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-bold text-slate-900">
                      نظام التشغيل الحي جاهز للتفعيل فور النشر على Firebase Hosting
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      في هذه المعاينة المحلية لم يتم ربط مشروع المنصة الرئيسي (Hub) بعد. بمجرد نشر المنصة على Firebase Hosting سيعمل تسجيل الدخول بالبريد الإلكتروني وحساب Google والربط التلقائي للعمارات تلقائيًا دون كتابة أي مفاتيح يدويًا.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setEntryTab('demo')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
                  >
                    <span>استكشف البرنامج الآن في وضع المعاينة</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWizard}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-100"
                  >
                    <Plus className="w-4 h-4 text-teal-700" />
                    <span>معاينة معالج إنشاء عمارة جديدة</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {authMessage && (
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900">
                    {authMessage}
                  </div>
                )}
                {authError && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900">
                    {authError}
                  </div>
                )}

                <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="text-sm font-bold text-slate-900">
                        دخول فوري وآمن بحساب Google
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        سجّل الدخول بضغطة واحدة للوصول إلى عماراتك أو ربط عمارة جديدة — وتظل قاعدة بيانات كل عمارة مستقلة بالكامل في حساب مالكها.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleSignIn}
                    className="w-full py-3 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <span>{busy ? 'جارٍ فتح نافذة Google...' : 'تسجيل الدخول بحساب Google'}</span>
                  </button>
                  {!EMAIL_AUTH_ENABLED && (
                    <p className="text-[11px] text-slate-500 leading-relaxed pt-1">
                      الدخول في التشغيل الحي يتم بحساب جوجل فقط لحماية بيانات العمارة والملاك بدون كلمات مرور قابلة للاختراق. يمكن لأي مالك وحدة أو مستأجر الدخول بحساب جوجل الخاص به واستخدام رابط الدعوة للانضمام لعمارته مباشرة.
                    </p>
                  )}
                </div>

                {EMAIL_AUTH_ENABLED && (
                  <details className="border border-slate-200 rounded-xl bg-white p-4">
                    <summary className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                      أو الدخول بالبريد الإلكتروني وكلمة المرور
                    </summary>
                    <div className="pt-4 space-y-3.5">
                      <form onSubmit={handleEmailAuth} noValidate className="space-y-3.5">
                        {authSubMode === 'signup' && (
                          <label className="block space-y-1">
                            <span className="text-xs font-medium text-slate-700">الاسم الكامل</span>
                            <input
                              type="text"
                              value={fullName}
                              onChange={(e) => setFullName(e.target.value)}
                              placeholder="مثال: م. أحمد محمود"
                              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-sm"
                            />
                          </label>
                        )}

                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-slate-700">البريد الإلكتروني</span>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="email"
                              dir="ltr"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="name@example.com"
                              className="w-full pr-10 pl-3.5 py-2.5 border border-slate-200 rounded-lg text-sm"
                            />
                          </div>
                        </label>

                        {authSubMode !== 'reset' && (
                          <label className="block space-y-1">
                            <span className="text-xs font-medium text-slate-700">كلمة المرور</span>
                            <input
                              type="password"
                              dir="ltr"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-sm"
                            />
                          </label>
                        )}

                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full py-2.5 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50"
                        >
                          {busy
                            ? 'جارٍ التنفيذ...'
                            : authSubMode === 'signup'
                              ? 'إنشاء حساب جديد'
                              : authSubMode === 'reset'
                                ? 'إرسال رابط استعادة كلمة المرور'
                                : 'تسجيل الدخول بالبريد'}
                        </button>
                      </form>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                        {authSubMode === 'signin' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setAuthSubMode('signup')}
                              className="inline-flex items-center gap-1 text-teal-700 font-semibold hover:underline"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>ليس لديك حساب؟ أنشئ حسابًا جديدًا</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuthSubMode('reset')}
                              className="hover:underline"
                            >
                              نسيت كلمة المرور؟
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAuthSubMode('signin')}
                            className="text-teal-700 font-semibold hover:underline"
                          >
                            لديك حساب بالفعل؟ تسجيل الدخول
                          </button>
                        )}
                      </div>
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        )}

        {/* INTERACTIVE DEMO TAB */}
        {entryTab === 'demo' && (
          <div className="space-y-5">
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 leading-relaxed">
              <span className="font-bold">تنبيه وضع المعاينة:</span>{' '}
              بيانات المعاينة لا تُحفظ وتُفقد عند إعادة التحميل. لحفظ بيانات عمارتك بشكل دائم ومجاني، اختر تبويب «التشغيل الحي» وسجّل الدخول بحساب Google.
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  1. اختر الصفة لتجربة الواجهة المناسبة
                </h2>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {DEMO_ROLES.map((r) => {
                    const selected = activeRole === r.role;
                    return (
                      <button
                        key={r.role}
                        type="button"
                        onClick={() => onSelectRole(r.role)}
                        className={`w-full text-right px-4 py-3 flex items-start justify-between gap-3 transition-colors ${
                          selected ? 'bg-teal-50/70' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{r.role}</div>
                          <div className="text-xs text-slate-500 mt-0.5">{r.desc}</div>
                        </div>
                        {selected && <Check className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  2. اختر العقار التجريبي
                </h2>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {demoBuildings.map((b) => {
                    const selected = b.id === activeDemoBuildingId;
                    const summary = computeBuildingSummary(b);
                    const hideLiquidity = activeRole === 'مالك وحدة' || activeRole === 'مستأجر';
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => onSelectDemoBuilding(b.id)}
                        className={`w-full text-right px-4 py-3 flex items-start justify-between gap-3 transition-colors ${
                          selected ? 'bg-teal-50/70' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {b.name}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {b.city} · {b.units.length} وحدات
                            {!hideLiquidity && (
                              <>
                                {' · '}السيولة{' '}
                                <span className="font-mono-num">
                                  {formatEgp(summary.totalLiquidity)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        {selected && <Check className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenWizard}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50"
                >
                  <Plus className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>إنشاء عمارة</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenJoin}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50"
                >
                  <span>انضمام بكود</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onEnterDemo}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 transition-colors"
              >
                <span>
                  {activeRole === 'مالك وحدة' || activeRole === 'مستأجر'
                    ? 'دخول إلى واجهة «ملخصي»'
                    : 'دخول إلى لوحة التحكم'}
                </span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
