import React, { useEffect, useMemo, useState } from 'react';
import { Archive, ArrowLeft, Building2, Check, Pencil, Plus, Search, ShieldAlert, X } from 'lucide-react';
import type { BuildingData, CurrencyCode, DemoRole, ScreenId } from '../types';
import {
  SUPPORTED_CURRENCIES,
  computeBuildingSummary,
  formatEgp,
  formatPct,
  getCurrencyNameAr,
  getCurrencySymbol,
} from '../utils/calculations';
import type { HubBuildingLink } from '../services/hubDirectoryService';

const ROLES: Array<{ role: DemoRole; desc: string }> = [
  { role: 'رئيس اتحاد الملاك', desc: 'صلاحيات العرض والإدارة والتصويت وإصدار الدعوات' },
  { role: 'أمين الصندوق', desc: 'مراجعة طلبات السداد وإصدار الإيصالات والمصروفات' },
  { role: 'عضو مجلس إدارة', desc: 'متابعة التقارير والصيانة والموردين والجمعية العمومية (رقابة وقراءة)' },
  { role: 'مالك وحدة', desc: 'وحداته فقط: كشف الحساب المجمّع، إيصالاته، التصويت، وإرسال إثبات السداد' },
  { role: 'مستأجر', desc: 'وحدته المؤجّرة فقط: مستحقات التشغيل وإيصالاته، بعزل كامل عن المالك والاحتياطي وخزينة العمارة' },
];

export const LoginScreen: React.FC<{
  buildings: BuildingData[];
  activeBuildingId: string;
  activeRole: DemoRole;
  onSelectBuilding: (id: string) => void;
  onSelectRole: (role: DemoRole) => void;
  onEnterApp: () => void;
  onOpenWizard?: () => void;
  onOpenJoin?: () => void;
}> = ({
  buildings,
  activeBuildingId,
  activeRole,
  onSelectBuilding,
  onSelectRole,
  onEnterApp,
  onOpenWizard,
  onOpenJoin,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-3xl w-full mx-auto my-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1 inline-block mb-3">
              DEMO / NON-PRODUCTION · دخول تجريبي محلي
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              MK Building Manager
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              منصة إدارة العقارات واتحادات الملاك باللغة العربية · MK-teck
            </p>
          </div>
          <div className="w-12 h-12 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h2 className="font-display text-sm font-bold text-slate-900">
              1. اختر الدور التجريبي للمعاينة
            </h2>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {ROLES.map((r) => {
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
                      <div className="text-sm font-semibold text-slate-900">
                        {r.role}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{r.desc}</div>
                    </div>
                    {selected && (
                      <Check className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="font-display text-sm font-bold text-slate-900">
              2. اختر العقار التجريبي
            </h2>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {buildings.map((b) => {
                const selected = b.id === activeBuildingId;
                const summary = computeBuildingSummary(b);
                const hideLiquidity = activeRole === 'مالك وحدة' || activeRole === 'مستأجر';
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBuilding(b.id)}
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
                    {selected && (
                      <Check className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                بيانات المعاينة لا تُحفظ وتُفقد عند إعادة التحميل. للتشغيل الحقيقي والحفظ الدائم، سجّل الدخول من شاشة التشغيل الحي.
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {onOpenWizard && (
              <button
                type="button"
                onClick={onOpenWizard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 text-teal-700" />
                <span>إنشاء عمارة جديدة</span>
              </button>
            )}
            {onOpenJoin && (
              <button
                type="button"
                onClick={onOpenJoin}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <span>الانضمام بكود أو QR</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onEnterApp}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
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
    </div>
  );
};

export const BuildingSwitcherScreen: React.FC<{
  buildings: BuildingData[];
  activeBuildingId: string;
  activeRole?: DemoRole;
  isLiveMode?: boolean;
  hubBuildings?: HubBuildingLink[];
  onOpenLiveBuilding?: (link: HubBuildingLink) => void;
  onSwitchBuilding: (id: string) => void;
  onNavigate: (screen: ScreenId) => void;
  onAddBuildingDemo: (payload: {
    name: string;
    city: string;
    district: string;
    address: string;
    associationName: string;
    totalFloors: number;
    currency?: CurrencyCode;
  }) => void;
  onRenameBuilding?: (buildingId: string, newName: string) => void;
  onArchiveBuilding?: (buildingId: string) => void;
}> = ({
  buildings,
  activeBuildingId,
  activeRole = 'رئيس اتحاد الملاك',
  isLiveMode = false,
  hubBuildings = [],
  onOpenLiveBuilding,
  onSwitchBuilding,
  onNavigate,
  onAddBuildingDemo,
  onRenameBuilding,
  onArchiveBuilding,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('القاهرة');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [associationName, setAssociationName] = useState('');
  const [totalFloors, setTotalFloors] = useState(6);
  const [currency, setCurrency] = useState<CurrencyCode>('EGP');
  const [createErrors, setCreateErrors] = useState<{ name?: string; city?: string }>({});

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  const isResidentRole = activeRole === 'مالك وحدة' || activeRole === 'مستأجر';
  const defaultTargetScreen: ScreenId = isResidentRole ? 'resident-home' : 'dashboard';
  const canManageBuildings = activeRole === 'رئيس اتحاد الملاك';

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredLiveBuildings = useMemo(
    () =>
      hubBuildings.filter((l) =>
        !normalizedQuery
          ? true
          : l.buildingName.toLowerCase().includes(normalizedQuery) ||
            l.buildingId.toLowerCase().includes(normalizedQuery)
      ),
    [hubBuildings, normalizedQuery]
  );

  const filteredDemoBuildings = useMemo(
    () =>
      buildings.filter((b) =>
        !normalizedQuery
          ? true
          : b.name.toLowerCase().includes(normalizedQuery) ||
            b.city.toLowerCase().includes(normalizedQuery) ||
            b.district.toLowerCase().includes(normalizedQuery)
      ),
    [buildings, normalizedQuery]
  );

  const isDuplicateName = (candidate: string, excludeId?: string): boolean => {
    const clean = candidate.trim().toLowerCase();
    if (!clean) return false;
    if (isLiveMode) {
      return hubBuildings.some(
        (b) => b.buildingId !== excludeId && b.buildingName.trim().toLowerCase() === clean
      );
    }
    return buildings.some(
      (b) => b.id !== excludeId && b.name.trim().toLowerCase() === clean
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { name?: string; city?: string } = {};
    if (name.trim().length < 2) {
      errs.name = 'يرجى إدخال اسم العقار (حرفين على الأقل).';
    } else if (isDuplicateName(name)) {
      errs.name = 'يوجد عقار بنفس هذا الاسم بالفعل. يرجى اختيار اسم مختلف.';
    }
    if (city.trim().length < 2) {
      errs.city = 'يرجى إدخال اسم المدينة.';
    }
    setCreateErrors(errs);
    if (Object.keys(errs).length > 0) return;

    onAddBuildingDemo({
      name: name.trim(),
      city: city.trim(),
      district: district.trim() || 'الحي السكني',
      address: address.trim() || 'عنوان العقار',
      associationName: associationName.trim() || `اتحاد ملاك ${name.trim()}`,
      totalFloors: Math.max(1, Number(totalFloors) || 5),
      currency,
    });
    setName('');
    setDistrict('');
    setAddress('');
    setAssociationName('');
    setCurrency('EGP');
    setCreateErrors({});
    setShowCreate(false);
  };

  const handleSaveRename = (id: string) => {
    const clean = renameValue.trim();
    if (clean.length < 2) {
      setRenameError('يجب أن لا يقل اسم العقار عن حرفين.');
      return;
    }
    if (isDuplicateName(clean, id)) {
      setRenameError('يوجد عقار آخر بنفس هذا الاسم بالفعل.');
      return;
    }
    onRenameBuilding?.(id, clean);
    setRenamingId(null);
    setRenameValue('');
    setRenameError(null);
  };

  if (isLiveMode) {
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
              اختيار وتبديل العمارة
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              عماراتك المرتبطة بحسابك في التشغيل الحي — كل عمارة معزولة ببياناتها بالكامل.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeRole !== 'مستأجر' && (
              <button
                type="button"
                onClick={() => onNavigate('onboarding-wizard')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] bg-teal-700 text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-teal-800"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء عمارة جديدة</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('join-building')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm font-semibold rounded-lg hover:bg-slate-50"
            >
              <span>انضمام بكود</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم العمارة أو المعرف..."
            className="w-full pr-10 pl-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredLiveBuildings.map((link) => {
            const isCurrent = link.buildingId === activeBuildingId;
            const isRenaming = renamingId === link.buildingId;
            const isConfirmingArchive = confirmArchiveId === link.buildingId;
            const isPresidentOfLink = link.roleHint === 'association_president';
            return (
              <div
                key={link.buildingId}
                className={`bg-white border rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  isCurrent ? 'border-teal-600' : 'border-slate-200'
                }`}
              >
                <div className="space-y-2">
                  {isRenaming ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={renameValue}
                        onChange={(e) => {
                          setRenameValue(e.target.value);
                          setRenameError(null);
                        }}
                        className="w-full px-3 py-2 border border-teal-400 rounded-lg text-sm font-semibold"
                        placeholder="الاسم الجديد للعمارة"
                      />
                      {renameError && <p className="text-xs text-rose-700">{renameError}</p>}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveRename(link.buildingId)}
                          className="px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
                        >
                          حفظ الاسم
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(null);
                            setRenameError(null);
                          }}
                          className="px-3 py-1.5 border border-slate-200 text-slate-700 text-xs rounded-lg"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 break-words">
                        {link.buildingName}
                      </h2>
                      {isCurrent && (
                        <span className="text-xs font-semibold text-teal-700 shrink-0">
                          النشطة حالياً
                        </span>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-slate-500 font-mono-num">
                    معرف العقار: {link.buildingId}
                  </p>
                </div>

                {isConfirmingArchive ? (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg space-y-2 text-xs">
                    <div className="text-rose-900 font-semibold">
                      هل تريد إزالة هذه العمارة من قائمة عماراتك المرتبطة؟
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onArchiveBuilding?.(link.buildingId);
                          setConfirmArchiveId(null);
                        }}
                        className="px-3 py-1.5 bg-rose-700 text-white font-semibold rounded-md hover:bg-rose-800"
                      >
                        تأكيد الإزالة
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveId(null)}
                        className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md"
                      >
                        تراجع
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) {
                          onNavigate(defaultTargetScreen);
                        } else {
                          onOpenLiveBuilding?.(link);
                        }
                      }}
                      className={`flex-1 sm:flex-none px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg ${
                        isCurrent
                          ? 'bg-teal-700 text-white hover:bg-teal-800'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      {isCurrent
                        ? isResidentRole
                          ? 'فتح ملخصي'
                          : 'فتح لوحة التحكم'
                        : 'فتح هذه العمارة'}
                    </button>
                    <div className="flex items-center gap-1">
                      {isPresidentOfLink && onRenameBuilding && (
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(link.buildingId);
                            setRenameValue(link.buildingName);
                            setRenameError(null);
                          }}
                          className="p-2 text-slate-500 hover:text-teal-700 hover:bg-slate-100 rounded-lg"
                          title="إعادة تسمية العمارة"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                      {onArchiveBuilding && hubBuildings.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setConfirmArchiveId(link.buildingId)}
                          className="p-2 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg"
                          title="أرشفة / إزالة من القائمة"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            اختيار وتبديل العقار
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            التبديل بين العقارات يحدث فوراً جميع البيانات وكشوف الحسابات الخاصة بالعقار المختار.
          </p>
        </div>
        {activeRole !== 'مستأجر' && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة عقار جديد</span>
          </button>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="font-display text-sm font-bold text-slate-900">
              إنشاء عقار تجريبي جديد (يبدأ فارغاً بالكامل برصيد 0 {getCurrencySymbol(currency)})
            </div>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="block text-xs text-slate-600 space-y-1">
              <span>اسم العقار *</span>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (createErrors.name) setCreateErrors((p) => ({ ...p, name: undefined }));
                }}
                placeholder="مثال: برج الصفوة — التجمع الخامس"
                className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-900 ${
                  createErrors.name ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
                }`}
              />
              {createErrors.name && <p className="text-[11px] text-rose-700">{createErrors.name}</p>}
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>المدينة *</span>
              <input
                type="text"
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  if (createErrors.city) setCreateErrors((p) => ({ ...p, city: undefined }));
                }}
                className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-900 ${
                  createErrors.city ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
                }`}
              />
              {createErrors.city && <p className="text-[11px] text-rose-700">{createErrors.city}</p>}
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>الحي / المنطقة</span>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="مثال: اللوتس الشمالية"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1 sm:col-span-2">
              <span>العنوان التفصيلي</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="الشارع والقطعة..."
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>عدد الأدوار</span>
              <input
                type="number"
                min={1}
                value={totalFloors}
                onChange={(e) => setTotalFloors(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900 font-mono-num"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>العملة المعتمدة</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900 bg-white"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              حفظ العقار التجريبي
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="بحث باسم العقار أو المدينة أو الحي..."
          className="w-full pr-10 pl-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredDemoBuildings.map((b) => {
          const summary = computeBuildingSummary(b);
          const isCurrent = b.id === activeBuildingId;
          const isRenaming = renamingId === b.id;
          const isConfirmingArchive = confirmArchiveId === b.id;
          return (
            <div
              key={b.id}
              className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                isCurrent ? 'border-teal-600' : 'border-slate-200'
              }`}
            >
              <div className="space-y-2">
                {isRenaming ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => {
                        setRenameValue(e.target.value);
                        setRenameError(null);
                      }}
                      className="w-full px-3 py-2 border border-teal-400 rounded-lg text-sm font-semibold"
                    />
                    {renameError && <p className="text-xs text-rose-700">{renameError}</p>}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveRename(b.id)}
                        className="px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg"
                      >
                        حفظ الاسم
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(null);
                          setRenameError(null);
                        }}
                        className="px-3 py-1.5 border border-slate-200 text-slate-700 text-xs rounded-lg"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500">
                        {b.city} · {b.district}
                      </div>
                      <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                        {b.name}
                      </h2>
                    </div>
                    {isCurrent && (
                      <span className="text-xs font-semibold text-teal-700 whitespace-nowrap shrink-0">
                        العقار النشط حالياً
                      </span>
                    )}
                  </div>
                )}
                <div className="text-xs text-slate-600">{b.associationName}</div>
                <div className="text-xs text-slate-500">{b.address}</div>
              </div>

              <div
                className={`grid ${isResidentRole ? 'grid-cols-1' : 'grid-cols-3'} gap-2 py-3 border-y border-slate-100 text-[11px] sm:text-xs`}
              >
                <div className="min-w-0">
                  <div className="text-slate-500">الوحدات</div>
                  <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                    {b.units.length}
                  </div>
                </div>
                {!isResidentRole && (
                  <>
                    <div className="min-w-0">
                      <div className="text-slate-500">السيولة</div>
                      <div className="font-mono-num font-semibold text-slate-900 mt-0.5 break-words">
                        {formatEgp(summary.totalLiquidity)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-slate-500">التحصيل</div>
                      <div className="font-mono-num font-semibold text-teal-700 mt-0.5">
                        {formatPct(summary.collectionRatePct)}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {isConfirmingArchive ? (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg space-y-2 text-xs">
                  <div className="text-rose-900 font-semibold">
                    تأكيد حذف / أرشفة «{b.name}» من جلسة المعاينة؟
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onArchiveBuilding?.(b.id);
                        setConfirmArchiveId(null);
                      }}
                      className="px-3 py-1.5 bg-rose-700 text-white font-semibold rounded-md hover:bg-rose-800"
                    >
                      تأكيد الحذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmArchiveId(null)}
                      className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-md"
                    >
                      تراجع
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchBuilding(b.id);
                      onNavigate(defaultTargetScreen);
                    }}
                    className={`flex-1 sm:flex-none px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      isCurrent
                        ? 'bg-teal-700 text-white hover:bg-teal-800'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    {isCurrent
                      ? isResidentRole
                        ? 'فتح ملخصي'
                        : 'فتح لوحة التحكم'
                      : 'تفعيل هذا العقار'}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onSwitchBuilding(b.id);
                        onNavigate('buildings');
                      }}
                      className="px-2.5 py-2 min-h-[40px] text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                    >
                      بيانات العقار
                    </button>
                    {canManageBuildings && onRenameBuilding && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(b.id);
                          setRenameValue(b.name);
                          setRenameError(null);
                        }}
                        className="p-2 text-slate-500 hover:text-teal-700 hover:bg-slate-100 rounded-lg"
                        title="إعادة تسمية العقار"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    {canManageBuildings && onArchiveBuilding && buildings.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveId(b.id)}
                        className="p-2 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg"
                        title="أرشفة / حذف العقار"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BuildingInfoScreen: React.FC<{
  building: BuildingData;
  activeRole?: DemoRole;
  isLiveMode?: boolean;
  onUpdateBuildingInfo: (patch: Partial<BuildingData>, reason?: string) => void;
}> = ({ building, activeRole = 'رئيس اتحاد الملاك', isLiveMode = false, onUpdateBuildingInfo }) => {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(building.name);
  const [city, setCity] = useState(building.city);
  const [district, setDistrict] = useState(building.district);
  const [address, setAddress] = useState(building.address);
  const [associationName, setAssociationName] = useState(building.associationName);
  const [totalFloors, setTotalFloors] = useState(building.totalFloors);
  const [currency, setCurrency] = useState<CurrencyCode>(building.currency ?? 'EGP');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');

  const isPresident = activeRole === 'رئيس اتحاد الملاك';

  useEffect(() => {
    setEditing(false);
    setName(building.name);
    setCity(building.city);
    setDistrict(building.district);
    setAddress(building.address);
    setAssociationName(building.associationName);
    setTotalFloors(building.totalFloors);
    setCurrency(building.currency ?? 'EGP');
    setReason('');
    setReasonError('');
  }, [building.id, building.currency]);

  const summary = computeBuildingSummary(building);
  const totalArea = building.units.reduce((s, u) => s + u.areaSqm, 0);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setReasonError('يرجى كتابة سبب التعديل (3 أحرف على الأقل) لتوثيقه تحت رقابة أمين الصندوق وعضو مجلس الإدارة.');
      return;
    }
    onUpdateBuildingInfo(
      {
        name: name.trim() || building.name,
        city: city.trim() || building.city,
        district: district.trim() || building.district,
        address: address.trim() || building.address,
        associationName: associationName.trim() || building.associationName,
        totalFloors: Math.max(1, Number(totalFloors) || building.totalFloors),
        currency,
      },
      reason.trim()
    );
    setReason('');
    setReasonError('');
    setEditing(false);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            بيانات العقار والملف الهندسي
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            المعلومات الأساسية للاتحاد والملكية الإجمالية للعقار النشط.
          </p>
        </div>
        {isPresident && (
          <button
            type="button"
            onClick={() => {
              setName(building.name);
              setCity(building.city);
              setDistrict(building.district);
              setAddress(building.address);
              setAssociationName(building.associationName);
              setTotalFloors(building.totalFloors);
              setCurrency(building.currency ?? 'EGP');
              setReason('');
              setReasonError('');
              setEditing((v) => !v);
            }}
            className="w-full sm:w-auto px-4 py-2.5 min-h-[42px] border border-slate-200 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {editing ? 'إغلاق التعديل' : 'تعديل بيانات العقار'}
          </button>
        )}
      </div>

      {editing && isPresident && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block text-xs text-slate-600 space-y-1">
              <span>اسم العقار</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>اسم اتحاد الشاغلين / الملاك</span>
              <input
                type="text"
                value={associationName}
                onChange={(e) => setAssociationName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>المدينة</span>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>الحي / المنطقة</span>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>العنوان</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>عدد الأدوار</span>
              <input
                type="number"
                min={1}
                value={totalFloors}
                onChange={(e) => setTotalFloors(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900 font-mono-num"
              />
            </label>
            <label className="block text-xs text-slate-600 space-y-1">
              <span>العملة المعتمدة للعمارة</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900 bg-white"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600 space-y-1 sm:col-span-2">
              <span>سبب التعديل (يُسجّل لرقابة أمين الصندوق وعضو مجلس الإدارة)</span>
              <input
                type="text"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError('');
                }}
                placeholder="مثال: تصحيح العنوان الرسمي للعمارة"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900"
              />
              {reasonError && <p className="text-xs text-rose-700 pt-0.5">{reasonError}</p>}
            </label>
          </div>
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2.5 min-h-[42px] bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            {isLiveMode ? 'حفظ التعديلات وتوثيقها في الرقابة' : 'حفظ التعديلات وتوثيقها'}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            بطاقة تعريف العقار
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">اسم العقار</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">{building.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">الجهة الاعتبارية</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {building.associationName}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">المدينة والمنطقة</dt>
              <dd className="text-slate-800 mt-0.5">
                {building.city} — {building.district}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">سنة الإنشاء / الأدوار</dt>
              <dd className="font-mono-num text-slate-800 mt-0.5">
                {building.builtYear} · {building.totalFloors} أدوار
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">العملة المعتمدة</dt>
              <dd className="font-semibold text-slate-800 mt-0.5">
                {getCurrencyNameAr(building.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">العنوان الكامل</dt>
              <dd className="text-slate-800 mt-0.5">{building.address}</dd>
            </div>
          </dl>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            ملخص الأصول والإشغال
          </h2>
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-slate-600">إجمالي الوحدات المسجلة</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {building.units.length}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-slate-600">المساحة الإجمالية للوحدات</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {totalArea} م²
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-slate-600">عدد الملاك والمقيمين</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {building.people.length}
              </span>
            </div>
            {activeRole !== 'مالك وحدة' && activeRole !== 'مستأجر' && (
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-600">السيولة الحالية</span>
                <span className="font-mono-num font-semibold text-teal-700">
                  {formatEgp(summary.totalLiquidity)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
