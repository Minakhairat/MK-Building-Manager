import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  Database,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { BuildingData, DemoRole } from '../types';
import { computeBuildingSummary, formatEgp } from '../utils/calculations';
import {
  signInWithHubGoogle,
  signOutHub,
  translateFirebaseAuthError,
  type HubUserProfile,
} from '../services/hubAuthService';
import type { HubBuildingLink } from '../services/hubDirectoryService';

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
  hubBuildingsLoading: boolean;
  hubBuildingsError: string | null;
  onRetryHubBuildings: () => void;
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
  onOpenWizard: (source?: 'live' | 'demo') => void;
  onOpenJoin: () => void;
}

export const AuthEntryScreen: React.FC<AuthEntryScreenProps> = ({
  hubConfigured,
  hubUser,
  hubBuildings,
  hubBuildingsLoading,
  hubBuildingsError,
  onRetryHubBuildings,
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
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (hubUser || hubConfigured) {
      setEntryTab('live');
    }
  }, [hubUser, hubConfigured]);

  // Clear any stale auth error whenever sign-in or sign-out transitions occur
  useEffect(() => {
    setAuthError(null);
  }, [hubUser?.uid]);

  const handleCleanSignOut = async () => {
    setAuthError(null);
    try {
      if (onSignOutLive) {
        await onSignOutLive();
      } else {
        await signOutHub();
      }
    } catch {
      // Never display an auth failure banner on intentional sign-out
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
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
                        onClick={() => onOpenWizard('live')}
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

                  {hubBuildingsLoading ? (
                    <div className="p-6 border border-slate-200 bg-slate-50 rounded-xl flex items-center justify-center gap-2.5 text-xs text-slate-600">
                      <RefreshCw className="w-4 h-4 animate-spin text-teal-700 shrink-0" />
                      <span>جارٍ تحميل قائمة العمارات المرتبطة بحسابك...</span>
                    </div>
                  ) : hubBuildingsError ? (
                    <div className="p-4 border border-rose-200 bg-rose-50 rounded-xl space-y-3">
                      <div className="flex items-start gap-2.5 text-xs text-rose-900">
                        <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="font-bold">تعذر قراءة قائمة العمارات المرتبطة بحسابك</div>
                          <div className="leading-relaxed">{hubBuildingsError}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onRetryHubBuildings}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-rose-300 text-rose-900 text-xs font-semibold rounded-lg hover:bg-rose-100"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>إعادة المحاولة</span>
                      </button>
                    </div>
                  ) : hubBuildings.length > 0 ? (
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
                      ربط مشروع Firebase مستقل لكل عمارة
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      تبقى بيانات كل مبنى المالية ووحداته محفوظة بالكامل داخل مشروع Firebase الخاص بالعميل وحده. يمكنك استعراض لوحة الربط وقواعد الأمان (firestore.rules) وفحص إعدادات مشروعك الآن، أو تجربة البرنامج في وضع المعاينة.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenWizard('live')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
                  >
                    <Database className="w-4 h-4" />
                    <span>فتح لوحة الربط وقواعد الأمان</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryTab('demo')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-100"
                  >
                    <span>استكشف البرنامج في وضع المعاينة</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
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
                        سجّل الدخول بضغطة واحدة للوصول إلى عماراتك أو ربط عمارة جديدة — وتظل قاعدة بيانات كل عمارة مستقلة بالكامل في مشروع العميل الخاص.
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
                  <p className="text-[11px] text-slate-500 leading-relaxed pt-1">
                    الدخول في التشغيل الحي يتم بحساب Google فقط لحماية بيانات العمارة والملاك بدون كلمات مرور. يمكن لأي مالك وحدة أو مستأجر الدخول بحساب Google الخاص به واستخدام رابط الدعوة للانضمام لعمارته مباشرة.
                  </p>
                  <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600">
                      هل تجهّز مشروع Firebase مستقل للعميل قبل الدخول؟
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenWizard('live')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-teal-300 text-teal-800 text-xs font-semibold rounded-lg hover:bg-teal-50"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>قواعد الأمان وفحص إعدادات المشروع</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* INTERACTIVE DEMO TAB */}
        {entryTab === 'demo' && (
          <div className="space-y-5">
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 leading-relaxed">
              <span className="font-bold">تنبيه وضع المعاينة:</span>{' '}
              بيانات المعاينة لا تُحفظ وتُفقد عند إعادة التحميل. في التشغيل الفعلي، تبقى بيانات المبنى محفوظة بالكامل داخل مشروع Firebase الخاص بالعميل وحده.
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
                  onClick={() => onOpenWizard('demo')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50"
                >
                  <Plus className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>إنشاء عمارة / الربط</span>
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
