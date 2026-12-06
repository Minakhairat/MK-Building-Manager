import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Database,
  KeyRound,
  Link2,
  LogIn,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { BuildingData, CurrencyCode, DemoRole, ScreenId } from '../types';
import {
  SUPPORTED_CURRENCIES,
  getCurrencySymbol,
  getTodayIsoDate,
} from '../utils/calculations';
import { copyShareText } from '../utils/whatsappShare';
import type { HubUserProfile } from '../services/hubAuthService';
import {
  getHubPlatformIdToken,
  signInWithHubGoogle,
  translateFirebaseAuthError,
} from '../services/hubAuthService';
import {
  confirmLiveOwnerAccess,
  createLiveBuildingPairingSession,
  resolveBuildingForJoinLive,
} from '../services/hubDirectoryService';
import type { HubBuildingLink } from '../services/hubDirectoryService';
import { liveRedeemInviteOnTenant, mapBackendRoleToUiRole } from '../services/tenantLiveRepository';
import {
  createSparkBuildingWorkspace,
  sparkPreviewInvite,
  sparkRedeemInvite,
  type SovereignFirebaseConfig,
  type SparkInvitePreview,
} from '../services/sparkWorkspaceService';
import { translateFirebaseError } from '../services/hubFirestoreError';
import {
  buildSovereignSetupUrl,
  decodeSovereignInput,
  encodeSovereignDeliveryCode,
  listUserSovereignProjects,
  removeUserSovereignProject,
  saveUserSovereignProject,
  testSovereignProjectConnection,
  type SovereignConnectionCheck,
  type SovereignDeliveryPayload,
  type SovereignProjectRecord,
} from '../services/sovereignConfigService';

/**
 * MK Building Manager — Arabic Sovereign Building Onboarding Wizard & Resident Join Screen
 *
 * Strictly adheres to Zero-Manual-Key-Entry UX:
 * - End users NEVER type Firebase Project ID, API Key, App ID, Auth Domain, or reCAPTCHA keys.
 * - Uses the 4-step Sovereign Building Wizard with non-delegable Owner Independence confirmation
 *   and automated Cloud Shell Pairing command.
 */

export const BuildingOnboardingWizardScreen: React.FC<{
  liveHubUser?: HubUserProfile | null;
  existingBuildingNames?: string[];
  initialSovereignPayload?: SovereignDeliveryPayload | null;
  onCreateBuildingLocal: (payload: {
    name: string;
    city: string;
    district: string;
    address: string;
    associationName: string;
    totalFloors: number;
    currency: CurrencyCode;
  }) => void;
  onLiveBuildingConfirmed?: (createdLink?: HubBuildingLink) => void;
  onNavigate: (screen: ScreenId) => void;
}> = ({
  liveHubUser,
  existingBuildingNames = [],
  initialSovereignPayload = null,
  onCreateBuildingLocal,
  onLiveBuildingConfirmed,
  onNavigate,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState(initialSovereignPayload?.buildingName ?? '');
  const [city, setCity] = useState('القاهرة');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [totalFloors, setTotalFloors] = useState(8);
  const [currency, setCurrency] = useState<CurrencyCode>('EGP');
  const [mode, setMode] = useState<
    'spark-live' | 'client-sovereign' | 'sovereign-blaze' | 'spark-sandbox'
  >(initialSovereignPayload ? 'client-sovereign' : 'spark-live');
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; city?: string; step2?: string }>({});

  // Section 1: Per-client sovereign Firebase connector state (Delivery Code / Link / JSON)
  const [sovereignInput, setSovereignInput] = useState(
    initialSovereignPayload ? encodeSovereignDeliveryCode(initialSovereignPayload) : ''
  );
  const [parsedSovereign, setParsedSovereign] = useState<SovereignDeliveryPayload | null>(
    initialSovereignPayload
  );
  const [sovereignCheck, setSovereignCheck] = useState<SovereignConnectionCheck | null>(null);
  const [sovereignChecking, setSovereignChecking] = useState(false);
  const [savedSovereignProjects, setSavedSovereignProjects] = useState<SovereignProjectRecord[]>([]);
  const [copiedDelivery, setCopiedDelivery] = useState<string | null>(null);

  useEffect(() => {
    if (!liveHubUser?.uid) {
      setSavedSovereignProjects([]);
      return;
    }
    void listUserSovereignProjects(liveHubUser.uid).then(setSavedSovereignProjects);
  }, [liveHubUser?.uid]);

  useEffect(() => {
    if (initialSovereignPayload) {
      setMode('client-sovereign');
      setParsedSovereign(initialSovereignPayload);
      setSovereignInput(encodeSovereignDeliveryCode(initialSovereignPayload));
      if (initialSovereignPayload.buildingName && !name) {
        setName(initialSovereignPayload.buildingName);
      }
    }
  }, [initialSovereignPayload]);

  // 3 independent owner sovereignty acknowledgments
  const [ackOwnerDb, setAckOwnerDb] = useState(false);
  const [ackZeroPlatformAccess, setAckZeroPlatformAccess] = useState(false);
  const [ackIndependentBilling, setAckIndependentBilling] = useState(false);

  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [liveSessionId, setLiveSessionId] = useState<string | null>(null);
  const [livePairingToken, setLivePairingToken] = useState<string | null>(null);
  const [confirmedProjectId, setConfirmedProjectId] = useState('');
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Ephemeral preview pairing token (replaced automatically by Hub createBuildingPairingSession in Live Mode)
  const previewPairingCode = useMemo(() => {
    const alphabet = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
    let out = 'MKP-';
    for (let i = 0; i < 12; i++) {
      out += alphabet[(i * 7 + 5) % alphabet.length];
    }
    return out;
  }, []);

  const displayedPairingCode = livePairingToken ?? previewPairingCode;

  const sanitizedSlug = useMemo(() => {
    const base = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `mk-${base || 'my-building'}-01`;
  }, [name]);

  const cloudShellCommand = `./ops/mk-tenant-bootstrap.sh --project-id ${sanitizedSlug} --region europe-west3 --mode ${mode}`;

  const validateStep1 = (): boolean => {
    const errs: { name?: string; city?: string } = {};
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      errs.name = 'يرجى إدخال اسم العمارة أو البرج (حرفين على الأقل).';
    } else if (
      existingBuildingNames.some((n) => n.trim().toLowerCase() === cleanName.toLowerCase())
    ) {
      errs.name = 'توجد عمارة بنفس هذا الاسم بالفعل في حسابك. يرجى اختيار اسم مختلف.';
    }
    if (city.trim().length < 2) {
      errs.city = 'يرجى إدخال اسم المدينة (حرفين على الأقل).';
    }
    setFieldErrors(errs);
    const firstErr = errs.name ?? errs.city ?? null;
    setWizardError(firstErr);
    return Object.keys(errs).length === 0;
  };

  const canProceedStep2 = ackOwnerDb && ackZeroPlatformAccess && ackIndependentBilling;

  const handleTestSovereignConfig = async () => {
    setWizardError(null);
    setSovereignCheck(null);
    const decoded = decodeSovereignInput(sovereignInput);
    if (!decoded.ok) {
      setParsedSovereign(null);
      setWizardError(decoded.error);
      return;
    }
    setParsedSovereign(decoded.payload);
    if (decoded.payload.buildingName && !name.trim()) {
      setName(decoded.payload.buildingName);
    }
    setSovereignChecking(true);
    try {
      const check = await testSovereignProjectConnection(decoded.payload);
      setSovereignCheck(check);
      if (check.ok && liveHubUser?.uid) {
        const updated = await saveUserSovereignProject(liveHubUser.uid, {
          ...decoded.payload,
          buildingName: name.trim() || decoded.payload.buildingName || decoded.payload.projectId,
        });
        setSavedSovereignProjects((prev) => [
          updated,
          ...prev.filter((p) => p.projectId !== updated.projectId),
        ]);
      }
    } finally {
      setSovereignChecking(false);
    }
  };

  const handleInstantSparkCreate = async (sovereignOverride?: SovereignFirebaseConfig | null) => {
    setWizardError(null);
    if (!validateStep1()) return;
    if (!liveHubUser) {
      onCreateBuildingLocal({
        name: name.trim(),
        city: city.trim(),
        district: district.trim() || 'الحي السكني',
        address: address.trim() || `${city.trim()} — ${district.trim() || 'العمارة'}`,
        associationName: `اتحاد ملاك ${name.trim()}`,
        totalFloors: Math.max(1, Number(totalFloors) || 6),
        currency,
      });
      setStep(4);
      return;
    }
    if (mode === 'client-sovereign' && !sovereignOverride && !parsedSovereign) {
      setWizardError('يرجى لصق كود التسليم (MKC-...) أو بيانات مشروع Firebase الخاص بالعميل وفحص الاتصال أولاً.');
      return;
    }
    const effectiveSovereign: SovereignFirebaseConfig | null =
      sovereignOverride ??
      (mode === 'client-sovereign' && parsedSovereign
        ? {
            apiKey: parsedSovereign.apiKey,
            authDomain: parsedSovereign.authDomain,
            projectId: parsedSovereign.projectId,
            appId: parsedSovereign.appId,
            storageBucket: parsedSovereign.storageBucket,
            firestoreDatabaseId: parsedSovereign.firestoreDatabaseId,
            region: parsedSovereign.region,
          }
        : null);

    setWizardBusy(true);
    try {
      const created = await createSparkBuildingWorkspace({
        user: liveHubUser,
        name: name.trim(),
        city: city.trim(),
        district: district.trim() || 'الحي السكني',
        address: address.trim() || `${city.trim()} — ${district.trim() || 'العمارة'}`,
        associationName: `اتحاد ملاك ${name.trim()}`,
        totalFloors: Math.max(1, Number(totalFloors) || 6),
        currency,
        sovereignConfig: effectiveSovereign,
      });
      if (effectiveSovereign && parsedSovereign) {
        await saveUserSovereignProject(liveHubUser.uid, {
          ...parsedSovereign,
          buildingName: name.trim(),
        });
      }
      onLiveBuildingConfirmed?.(created.link);
      setStep(4);
    } catch (err) {
      setWizardError(
        translateFirebaseError(err, 'تعذر إنشاء العمارة في قاعدة البيانات.')
      );
    } finally {
      setWizardBusy(false);
    }
  };

  const handleProceedToStep3 = async () => {
    setWizardError(null);
    if (mode === 'spark-live') {
      await handleInstantSparkCreate();
      return;
    }
    if (!liveHubUser) {
      setStep(3);
      return;
    }
    setWizardBusy(true);
    try {
      const res = await createLiveBuildingPairingSession({
        buildingName: name.trim(),
        city: city.trim(),
        district: district.trim() || 'الحي السكني',
        deploymentMode: mode,
      });
      if (!res.ok || !res.data) {
        setWizardError(res.error ?? 'تعذر إنشاء جلسة الربط على المنصة.');
        return;
      }
      setLiveSessionId(res.data.sessionId);
      setLivePairingToken(res.data.pairingToken);
      setConfirmedProjectId(sanitizedSlug);
      setStep(3);
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'تعذر الاتصال بالمنصة.');
    } finally {
      setWizardBusy(false);
    }
  };

  const handleFinishWizard = async () => {
    setWizardError(null);
    if (liveHubUser && liveSessionId) {
      setWizardBusy(true);
      try {
        const res = await confirmLiveOwnerAccess({
          sessionId: liveSessionId,
          confirmedProjectId: confirmedProjectId.trim() || sanitizedSlug,
          acknowledgeEmailMismatch: true,
        });
        if (!res.ok) {
          setWizardError(res.error ?? 'لم يصل تأكيد الربط من Cloud Shell بعد. شغّل الأمر ثم أعد المحاولة.');
          return;
        }
        onLiveBuildingConfirmed?.();
        setStep(4);
      } catch (err) {
        setWizardError(err instanceof Error ? err.message : 'تعذر تأكيد ربط العمارة.');
      } finally {
        setWizardBusy(false);
      }
      return;
    }

    onCreateBuildingLocal({
      name: name.trim(),
      city: city.trim(),
      district: district.trim() || 'الحي السكني',
      address: address.trim() || `${city.trim()} — ${district.trim() || 'العمارة'}`,
      associationName: `اتحاد ملاك ${name.trim()}`,
      totalFloors: Math.max(1, Number(totalFloors) || 6),
      currency,
    });
    setStep(4);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5 sm:space-y-6 pb-8">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          إنشاء عمارة جديدة بقاعدة بيانات مستقلة
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
          تبدأ العمارة الجديدة فارغة تماماً (0 وحدات ورصيد 0 {getCurrencySymbol(currency)}) دون تحميل أي وحدة أي مبالغ إلا بعد إصدار مطالبة رسمية منك.
        </p>
      </div>

      {/* Stepper Indicator — 2 steps for instant/client-sovereign, 4 steps for Cloud Shell Blaze */}
      {mode === 'spark-live' || mode === 'client-sovereign' ? (
        <div className="grid grid-cols-2 gap-2">
          {[
            { num: 1, label: 'بيانات العمارة' },
            { num: 4, label: 'جاهز للتشغيل' },
          ].map((item, idx) => {
            const active = step === item.num;
            const done = step > item.num;
            return (
              <div
                key={item.num}
                className={`border rounded-xl p-2.5 sm:p-3 text-center transition-colors min-w-0 ${
                  active
                    ? 'bg-teal-50 border-teal-600 text-teal-900'
                    : done
                      ? 'bg-white border-emerald-300 text-emerald-800'
                      : 'bg-white border-slate-200 text-slate-400'
                }`}
              >
                <div className="font-mono-num text-[11px] sm:text-xs font-bold">
                  {done ? '✓' : `0${idx + 1}`}
                </div>
                <div className="text-[11px] sm:text-xs font-semibold mt-0.5 truncate">{item.label}</div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {[
            { num: 1, label: 'بيانات العمارة' },
            { num: 2, label: 'ميثاق الملكية' },
            { num: 3, label: 'الربط التلقائي' },
            { num: 4, label: 'جاهز للتشغيل' },
          ].map((item) => {
            const active = step === item.num;
            const done = step > item.num;
            return (
              <div
                key={item.num}
                className={`border rounded-xl p-2 sm:p-3 text-center transition-colors min-w-0 ${
                  active
                    ? 'bg-teal-50 border-teal-600 text-teal-900'
                    : done
                      ? 'bg-white border-emerald-300 text-emerald-800'
                      : 'bg-white border-slate-200 text-slate-400'
                }`}
              >
                <div className="font-mono-num text-[11px] sm:text-xs font-bold">
                  {done ? '✓' : `0${item.num}`}
                </div>
                <div className="text-[10px] sm:text-xs font-semibold mt-0.5 truncate">{item.label}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Step 1: Building Details */}
      {step === 1 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4 sm:space-y-5">
          <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
            1. أدخل البيانات الأساسية للعمارة
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <label className="sm:col-span-2 space-y-1">
              <span className="text-xs font-medium text-slate-700">اسم العمارة / البرج *</span>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: undefined }));
                }}
                placeholder="مثال: برج النيل السكني أو عمارة 14 الياسمين"
                className={`w-full px-3.5 py-2.5 border rounded-lg ${
                  fieldErrors.name ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
                }`}
              />
              {fieldErrors.name && (
                <p className="text-xs text-rose-700 pt-0.5">{fieldErrors.name}</p>
              )}
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700">المدينة *</span>
              <input
                type="text"
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  if (fieldErrors.city) setFieldErrors((p) => ({ ...p, city: undefined }));
                }}
                className={`w-full px-3.5 py-2.5 border rounded-lg ${
                  fieldErrors.city ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
                }`}
              />
              {fieldErrors.city && (
                <p className="text-xs text-rose-700 pt-0.5">{fieldErrors.city}</p>
              )}
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700">الحي / المنطقة</span>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="مثال: التجمع الخامس / المعادي / سموحة"
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700">العنوان التفصيلي</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="الشارع / القطعة"
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700">عدد الأدوار</span>
              <input
                type="number"
                min={1}
                max={60}
                value={totalFloors}
                onChange={(e) => setTotalFloors(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg font-mono-num"
              />
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="text-xs font-medium text-slate-700">عملة العمارة</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg bg-white text-sm"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr} — {c.code}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2 pt-2">
            <div className="text-xs font-semibold text-slate-700">اختر وضع استضافة قاعدة بيانات العمارة:</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => {
                  setMode('spark-live');
                  setWizardError(null);
                }}
                className={`p-3.5 rounded-xl border text-right transition-colors ${
                  mode === 'spark-live'
                    ? 'border-teal-600 bg-teal-50/70'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-display text-sm font-bold text-slate-900">
                  التشغيل الفوري المجاني
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  بدء فوري بضغطة واحدة بدون إعدادات مسبقة أو بطاقة بنكية.
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('client-sovereign');
                  setWizardError(null);
                }}
                className={`p-3.5 rounded-xl border text-right transition-colors ${
                  mode === 'client-sovereign'
                    ? 'border-teal-600 bg-teal-50/70'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>مشروع Firebase خاص بالعميل</span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  بيانات العمارة معزولة 100% في مشروع العميل الخاص عبر كود تسليم أو رابط إعداد (موصى به للعزل الكامل).
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('sovereign-blaze');
                  setWizardError(null);
                }}
                className={`p-3.5 rounded-xl border text-right transition-colors ${
                  mode === 'sovereign-blaze'
                    ? 'border-teal-600 bg-teal-50/70'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-display text-sm font-bold text-slate-900">
                  ربط Cloud Shell المتقدم (Blaze)
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  تجهيز تلقائي بدوال سحابية عبر سطر أوامر Google Cloud Shell.
                </p>
              </button>
            </div>
          </div>

          {mode === 'client-sovereign' && (
            <div className="border border-teal-200 bg-teal-50/40 rounded-xl p-4 space-y-3.5">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <div className="font-display text-sm font-bold text-slate-900">
                    ربط مشروع Firebase مستقل خاص بهذا العميل (عزل كامل للبيانات)
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    كل بيانات العمارة المالية ووحداتها تُحفظ داخل مشروع Firebase الخاص بالعميل فقط، ولا يُخزَّن في المنصة سوى رابط التوجيه العام. الصق كود التسليم (<span className="font-mono-num">MKC-...</span>) أو رابط الإعداد أو كائن <span className="font-mono-num">firebaseConfig</span> من لوحة Firebase:
                  </p>
                </div>
              </div>

              <textarea
                dir="ltr"
                rows={3}
                value={sovereignInput}
                onChange={(e) => {
                  setSovereignInput(e.target.value);
                  setSovereignCheck(null);
                }}
                placeholder='MKC-... أو https://.../?cfg=MKC-... أو {"apiKey":"...","authDomain":"...","projectId":"...","appId":"..."}'
                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-lg font-mono-num text-xs"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={sovereignChecking}
                  onClick={() => void handleTestSovereignConfig()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sovereignChecking ? 'animate-spin' : ''}`} />
                  <span>{sovereignChecking ? 'جارٍ فحص المشروع...' : 'فحص الاتصال وحفظ الإعدادات'}</span>
                </button>
                {parsedSovereign && (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        const code = encodeSovereignDeliveryCode({
                          ...parsedSovereign,
                          buildingName: name.trim() || parsedSovereign.buildingName,
                        });
                        const ok = await copyShareText(code);
                        if (ok) {
                          setCopiedDelivery('code');
                          setTimeout(() => setCopiedDelivery(null), 2000);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedDelivery === 'code' ? 'تم نسخ كود التسليم' : 'نسخ كود التسليم (MKC)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const url = buildSovereignSetupUrl({
                          ...parsedSovereign,
                          buildingName: name.trim() || parsedSovereign.buildingName,
                        });
                        const ok = await copyShareText(url);
                        if (ok) {
                          setCopiedDelivery('url');
                          setTimeout(() => setCopiedDelivery(null), 2000);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-teal-300 text-teal-800 text-xs font-semibold rounded-lg hover:bg-teal-50"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>{copiedDelivery === 'url' ? 'تم نسخ رابط التسليم' : 'نسخ رابط الإعداد للعميل'}</span>
                    </button>
                  </>
                )}
              </div>

              {sovereignCheck && (
                <div
                  className={`p-3 rounded-lg border text-xs space-y-1 ${
                    sovereignCheck.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="font-semibold">{sovereignCheck.message}</div>
                  {sovereignCheck.hint && <div className="text-[11px] opacity-90">{sovereignCheck.hint}</div>}
                </div>
              )}

              {savedSovereignProjects.length > 0 && (
                <div className="pt-2 border-t border-teal-200/70 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700">
                    مشاريع Firebase المحفوظة لحسابك:
                  </div>
                  <div className="space-y-1.5">
                    {savedSovereignProjects.map((proj) => (
                      <div
                        key={proj.projectId}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{proj.buildingName}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">{proj.projectId}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const payload: SovereignDeliveryPayload = {
                                v: 1,
                                ...proj.publicConfig,
                                buildingName: proj.buildingName,
                                mode: proj.mode,
                              };
                              setParsedSovereign(payload);
                              setSovereignInput(encodeSovereignDeliveryCode(payload));
                              if (!name.trim()) setName(proj.buildingName);
                            }}
                            className="px-2.5 py-1 bg-teal-50 border border-teal-200 text-teal-800 rounded-md font-semibold"
                          >
                            اختيار
                          </button>
                          {liveHubUser?.uid && (
                            <button
                              type="button"
                              onClick={async () => {
                                await removeUserSovereignProject(liveHubUser.uid, proj.projectId);
                                setSavedSovereignProjects((prev) =>
                                  prev.filter((p) => p.projectId !== proj.projectId)
                                );
                              }}
                              className="p-1 text-slate-400 hover:text-rose-700"
                              title="فصل المشروع"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {wizardError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {wizardError}
            </div>
          )}

          <div className="flex justify-end pt-3 border-t border-slate-100">
            {mode === 'spark-live' || mode === 'client-sovereign' ? (
              <button
                type="button"
                disabled={wizardBusy}
                onClick={() => void handleInstantSparkCreate()}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40"
              >
                <span>
                  {wizardBusy
                    ? 'جارٍ إنشاء العمارة...'
                    : mode === 'client-sovereign'
                      ? 'إنشاء العمارة داخل مشروع العميل'
                      : 'إنشاء العمارة وبدء العمل فورًا'}
                </span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (validateStep1()) setStep(2);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800"
              >
                <span>التالي: ميثاق استقلالية البيانات</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Non-Delegable Sovereignty Charter */}
      {step === 2 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-6 h-6 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                2. ميثاق استقلالية قاعدة بيانات العمارة
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                في MK Building Manager كل عمارة تملك بياناتها المالية بالكامل ولا نحتفظ بأي مفاتيح سرية أو صلاحيات دخول على خزنة عمارتك.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {[
              {
                checked: ackOwnerDb,
                toggle: () => setAckOwnerDb((v) => !v),
                title: 'قاعدة البيانات ملك اتحاد الملاك فقط',
                desc: 'مشروع Firebase الخاص بالعمارة يُنشأ تحت حساب Google الخاص برئيس الاتحاد، ويمكنه تصديره أو إيقافه في أي وقت.',
              },
              {
                checked: ackZeroPlatformAccess,
                toggle: () => setAckZeroPlatformAccess((v) => !v),
                title: 'المنصة لا تملك أي صلاحية على بياناتنا المالية',
                desc: 'لا نطلب كلمات مرور ولا ملفات Service Account ولا توجد أي معاملات مالية مخزنة على خوادم المنصة المركزية.',
              },
              {
                checked: ackIndependentBilling,
                toggle: () => setAckIndependentBilling((v) => !v),
                title: 'موافقة المالك المستقلة على الخطة والفوترة',
                desc:
                  mode === 'sovereign-blaze'
                    ? 'في وضع التشغيل الكامل (Blaze)، يوافق المالك بنفسه داخل حساب Google Cloud على الفوترة وتنبيهات الميزانية.'
                    : 'في الوضع المجاني ($0 Spark)، لا توجد أي تكلفة ولا يتم تفعيل الترحيل المالي إلا بقرار المالك لاحقاً.',
              },
            ].map((item, idx) => (
              <label
                key={idx}
                className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                  item.checked
                    ? 'border-teal-600 bg-teal-50/50'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={item.toggle}
                  className="mt-1 w-4 h-4 accent-teal-700 shrink-0"
                />
                <div>
                  <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5">{item.desc}</div>
                </div>
              </label>
            ))}
          </div>

          {fieldErrors.step2 && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {fieldErrors.step2}
            </div>
          )}

          {wizardError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {wizardError}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
            >
              <ArrowRight className="w-4 h-4" />
              <span>السابق</span>
            </button>
            <button
              type="button"
              disabled={wizardBusy}
              onClick={() => {
                if (!canProceedStep2) {
                  setFieldErrors((p) => ({
                    ...p,
                    step2: 'يرجى التأشير على البنود الثلاثة لميثاق استقلالية قاعدة البيانات قبل المتابعة.',
                  }));
                  return;
                }
                setFieldErrors((p) => ({ ...p, step2: undefined }));
                void handleProceedToStep3();
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40"
            >
              <span>{wizardBusy ? 'جارٍ تجهيز جلسة الربط...' : 'التالي: الربط التلقائي الآمن'}</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Automated Cloud Shell Pairing (Zero Manual Key Entry) */}
      {step === 3 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              3. خطوة الربط التلقائي (بدون إدخال أي مفاتيح)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              عند النشر الحقيقي، يقوم رئيس الاتحاد بتشغيل سطر واحد في Google Cloud Shell بحسابه الشخصي وإدخال كود الربط المؤقت (لمرة واحدة ولمدة 15 دقيقة فقط)، فيتم تهيئة قواعد الأمان وربط العمارة تلقائياً.
            </p>
          </div>

          <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Terminal className="w-4 h-4 text-teal-700" />
                <span>أمر التهيئة والربط في Cloud Shell الخاص بمالك العمارة</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyShareText(cloudShellCommand);
                  if (ok) {
                    setCopiedCmd(true);
                    setTimeout(() => setCopiedCmd(false), 2000);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedCmd ? 'تم النسخ' : 'نسخ الأمر'}</span>
              </button>
            </div>
            <pre
              dir="ltr"
              className="text-xs font-mono-num bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto"
            >
              {cloudShellCommand}
            </pre>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-teal-50/70 border border-teal-200 rounded-xl p-4">
            <div>
              <div className="text-xs text-teal-900 font-semibold">
                كود الربط المؤقت (يُستخدم لمرة واحدة ويُدخل مخفياً داخل Cloud Shell)
              </div>
              <div className="font-mono-num text-lg font-bold text-teal-950 mt-1" dir="ltr">
                {displayedPairingCode}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyShareText(displayedPairingCode);
                if (ok) {
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 2000);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-teal-300 text-teal-900 rounded-lg text-xs font-semibold hover:bg-teal-50"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedCode ? 'تم نسخ الكود' : 'نسخ كود الربط'}</span>
            </button>
          </div>

          {wizardError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {wizardError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
            >
              <ArrowRight className="w-4 h-4" />
              <span>السابق</span>
            </button>
            <button
              type="button"
              disabled={wizardBusy}
              onClick={() => void handleFinishWizard()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40"
            >
              <Check className="w-4 h-4" />
              <span>
                {liveHubUser && liveSessionId
                  ? wizardBusy
                    ? 'جارٍ التحقق من الربط...'
                    : 'تأكيد الربط وتفعيل العمارة'
                  : 'تفعيل العمارة الآن (معاينة فورية)'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Success */}
      {step === 4 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold text-slate-900">
              مبروك! عمارة «{name}» جاهزة الآن
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              تم تجهيز الهيكل المحاسبي وخزنة العمارة. الخطوة التالية هي إضافة الوحدات ودعوة السكان والملاك عبر كود QR أو واتساب.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('invitations')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800"
            >
              <QrCode className="w-4 h-4" />
              <span>دعوة السكان عبر QR</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-slate-200 text-slate-800 text-sm font-semibold rounded-lg hover:bg-slate-50"
            >
              <Building2 className="w-4 h-4" />
              <span>الذهاب إلى لوحة التحكم</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const JoinBuildingScreen: React.FC<{
  buildings: BuildingData[];
  liveHubUser?: HubUserProfile | null;
  initialBuildingId?: string;
  initialInviteCode?: string;
  onJoinSuccess: (params: {
    buildingId: string;
    role: DemoRole;
    unitCode?: string;
    inviteCode?: string;
    fullName?: string;
    isLive?: boolean;
    sparkLink?: HubBuildingLink;
  }) => void;
  onNavigate: (screen: ScreenId) => void;
}> = ({
  buildings,
  liveHubUser,
  initialBuildingId = '',
  initialInviteCode = '',
  onJoinSuccess,
  onNavigate,
}) => {
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [buildingIdInput, setBuildingIdInput] = useState(initialBuildingId);
  const [fullName, setFullName] = useState(liveHubUser?.displayName ?? '');
  const [busy, setBusy] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; inviteCode?: string }>({});

  useEffect(() => {
    if (initialInviteCode) setInviteCode(initialInviteCode);
  }, [initialInviteCode]);

  useEffect(() => {
    if (initialBuildingId) setBuildingIdInput(initialBuildingId);
  }, [initialBuildingId]);

  useEffect(() => {
    if (liveHubUser?.displayName && !fullName.trim()) {
      setFullName(liveHubUser.displayName);
    }
  }, [liveHubUser?.displayName, fullName]);

  const isConsumedInSession = (codeUpper: string): boolean => {
    try {
      const raw = sessionStorage.getItem('mk_bm_consumed_demo_invites');
      if (!raw) return false;
      const list = JSON.parse(raw) as unknown;
      return Array.isArray(list) && list.includes(codeUpper);
    } catch {
      return false;
    }
  };

  const allInvites = useMemo(
    () =>
      buildings.flatMap((b) =>
        b.invitations.map((i) => ({ buildingId: b.id, buildingName: b.name, invite: i }))
      ),
    [buildings]
  );

  const sampleInvites = useMemo(
    () =>
      allInvites.filter(
        (item) =>
          item.invite.status === 'نشطة' &&
          !isConsumedInSession(item.invite.code.trim().toUpperCase())
      ),
    [allInvites]
  );

  const isLiveBuildingTarget = /^BLD-[A-Z0-9]+$/.test(buildingIdInput.trim().toUpperCase());

  const handleSignInForJoin = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithHubGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول بحساب جوجل.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: { fullName?: string; inviteCode?: string } = {};
    const cleanedName = fullName.trim();
    const cleaned = inviteCode.trim().toUpperCase();
    if (cleanedName.length < 2) {
      errs.fullName = 'يرجى إدخال اسمك الكامل (حرفين على الأقل).';
    }
    if (!cleaned) {
      errs.inviteCode = 'يرجى إدخال كود الدعوة المرسل لك من رئيس الاتحاد.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (!liveHubUser && isLiveBuildingTarget) {
      setError('هذه دعوة لعمارة حقيقية — يرجى تسجيل الدخول بحساب جوجل أولاً ثم الضغط على تأكيد الانضمام.');
      return;
    }

    // Live Join (Free Spark Workspace first, then Sovereign Blaze fallback) when signed in with BLD-... ID
    if (liveHubUser && /^BLD-[A-Z0-9]+$/.test(buildingIdInput.trim().toUpperCase())) {
      setBusy(true);
      try {
        const targetId = buildingIdInput.trim().toUpperCase();
        const sparkRes = await sparkRedeemInvite({
          buildingId: targetId,
          inviteCode: cleaned,
          user: {
            ...liveHubUser,
            displayName: cleanedName || liveHubUser.displayName,
          },
        });
        if (sparkRes.ok) {
          onJoinSuccess({
            buildingId: targetId,
            role: sparkRes.role,
            inviteCode: cleaned,
            fullName: cleanedName,
            isLive: true,
            sparkLink: sparkRes.link,
          });
          return;
        }

        // Fallback to Sovereign Blaze Cloud Function flow if not a Spark workspace
        if (/^BLD-[A-F0-9]{12}$/.test(targetId)) {
          const resolved = await resolveBuildingForJoinLive(targetId);
          const token = await getHubPlatformIdToken(false);
          const res = await liveRedeemInviteOnTenant({
            publicConfig: resolved.publicConfig,
            hubPlatformIdToken: token,
            fullName: cleanedName || liveHubUser.displayName,
            inviteCode: cleaned,
          });
          if (res.ok && res.data) {
            onJoinSuccess({
              buildingId: resolved.buildingId,
              role: mapBackendRoleToUiRole(res.data.role),
              inviteCode: cleaned,
              fullName: cleanedName,
              isLive: true,
            });
            return;
          }
        }
        setError(sparkRes.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر الاتصال بالعمارة.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // A5: Enforce strict single-use & expiry validation in Demo mode too
    const found = allInvites.find((item) => item.invite.code.toUpperCase() === cleaned);
    if (!found) {
      setError('كود الدعوة غير صحيح. تأكد من الكود أو اختر دعوة نشطة من الأمثلة أدناه.');
      return;
    }
    if (found.invite.status === 'مستخدمة' || isConsumedInSession(cleaned)) {
      setError('تم استخدام كود الدعوة هذا مسبقًا ولا يمكن إعادة استخدامه (كل كود صالح لاستخدام واحد فقط).');
      return;
    }
    if (found.invite.expiresAt && found.invite.expiresAt < getTodayIsoDate()) {
      setError('انتهت صلاحية كود الدعوة هذا. يرجى طلب كود دعوة جديد من رئيس الاتحاد.');
      return;
    }

    const mappedRole: DemoRole =
      found.invite.role === 'مستأجر'
        ? 'مستأجر'
        : found.invite.role === 'عضو مجلس'
          ? 'عضو مجلس إدارة'
          : 'مالك وحدة';

    onJoinSuccess({
      buildingId: found.buildingId,
      role: mappedRole,
      unitCode: found.invite.unitCode,
      inviteCode: found.invite.code,
      fullName: cleanedName,
      isLive: false,
    });
  };

  return (
    <div className="max-w-xl mx-auto space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          الانضمام إلى عمارة بكود الدعوة أو QR
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          أدخل كود الدعوة الذي أرسله لك رئيس اتحاد الملاك لتدخل مباشرة إلى حساب شقتك وتتابع كشف الحساب والإيصالات. كل كود صالح لاستخدام واحد فقط.
        </p>
      </div>

      <form
        onSubmit={(e) => void handleJoin(e)}
        noValidate
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4"
      >
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
            {error}
          </div>
        )}

        {initialInviteCode && (
          <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900 flex items-center gap-2">
            <QrCode className="w-4 h-4 text-teal-700 shrink-0" />
            <span>
              تمت قراءة رابط الدعوة (QR) تلقائياً — أدخل اسمك الكامل واضغط «تأكيد الانضمام للعمارة».
            </span>
          </div>
        )}

        {!liveHubUser && isLiveBuildingTarget && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5">
            <div className="text-xs font-semibold text-amber-900">
              هذه دعوة لعمارة حقيقية — سجّل الدخول بحساب جوجل لإتمام تفعيل الدعوة:
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleSignInForJoin()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              <span>{signingIn ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول بحساب جوجل'}</span>
            </button>
          </div>
        )}

        {(liveHubUser || buildingIdInput.trim().length > 0) && (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">معرّف العمارة (يُملأ تلقائيًا من رابط QR)</span>
            <input
              type="text"
              dir="ltr"
              value={buildingIdInput}
              onChange={(e) => setBuildingIdInput(e.target.value)}
              placeholder="BLD-XXXXXXXXXXXX"
              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg font-mono-num text-sm uppercase"
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">اسمك الكامل *</span>
          <input
            type="text"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: undefined }));
            }}
            placeholder="مثال: أ. كريم محمود"
            className={`w-full px-3.5 py-2.5 border rounded-lg text-sm ${
              fieldErrors.fullName ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
            }`}
          />
          {fieldErrors.fullName && (
            <p className="text-xs text-rose-700 pt-0.5">{fieldErrors.fullName}</p>
          )}
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">كود الدعوة *</span>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              dir="ltr"
              value={inviteCode}
              onChange={(e) => {
                setInviteCode(e.target.value);
                if (fieldErrors.inviteCode) setFieldErrors((p) => ({ ...p, inviteCode: undefined }));
              }}
              placeholder="MK-DEMO-2026-XXXX"
              className={`w-full pr-10 pl-3.5 py-2.5 border rounded-lg font-mono-num text-sm uppercase ${
                fieldErrors.inviteCode ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
              }`}
            />
          </div>
          {fieldErrors.inviteCode && (
            <p className="text-xs text-rose-700 pt-0.5">{fieldErrors.inviteCode}</p>
          )}
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
          >
            رجوع
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40"
          >
            <span>{busy ? 'جارٍ تفعيل الدعوة...' : 'تأكيد الانضمام للعمارة'}</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>
      </form>

      {sampleInvites.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="text-xs font-semibold text-slate-700">
            أكواد دعوات نشطة جاهزة للتجربة السريعة:
          </div>
          <div className="divide-y divide-slate-100">
            {sampleInvites.slice(0, 4).map((item) => (
              <div
                key={item.invite.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {item.buildingName} — شقة {item.invite.unitCode} ({item.invite.role})
                  </div>
                  <div className="font-mono-num text-teal-800 mt-0.5">{item.invite.code}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInviteCode(item.invite.code);
                    if (!fullName) setFullName(item.invite.inviteeName);
                  }}
                  className="px-3 py-1.5 border border-teal-200 bg-teal-50 text-teal-800 font-semibold rounded-lg hover:bg-teal-100 whitespace-nowrap shrink-0"
                >
                  استخدام الكود
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
