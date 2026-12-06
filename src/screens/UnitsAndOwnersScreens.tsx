import React, { useEffect, useState } from 'react';
import { AlertTriangle, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react';
import {
  PRESET_UNIT_TYPES,
  type BuildingData,
  type DemoRole,
  type Person,
  type Unit,
  type UnitStatus,
  type UnitType,
} from '../types';
import type { ActionOutcome } from '../App';
import {
  computeOwnerConsolidated,
  computeUnitFinancials,
  formatCleanDecimal,
  formatEgp,
  validateEgyptianPhone,
} from '../utils/calculations';
import { PresidentReasonModal } from '../components/PresidentActionModal';

export const UnitsScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  onAddUnit: (unit: Omit<Unit, 'id'>, options?: { autoRebalanceTo100?: boolean }) => ActionOutcome;
  onUpdateUnit: (unit: Unit, reason?: string, options?: { autoRebalanceTo100?: boolean }) => ActionOutcome;
  onDeleteUnit: (unitId: string, reason: string) => ActionOutcome;
  onRebalanceOwnershipShares?: () => ActionOutcome;
  onOpenUnitStatement: (unitId: string) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  onAddUnit,
  onUpdateUnit,
  onDeleteUnit,
  onRebalanceOwnershipShares,
  onOpenUnitStatement,
  onOpenOwnerStatement,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const canManageFinance =
    activeRole === 'رئيس اتحاد الملاك' || activeRole === 'أمين الصندوق';
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'الكل' | string>('الكل');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    building.units[0]?.id ?? ''
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [deletingUnit, setDeletingUnit] = useState<Unit | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [floor, setFloor] = useState('الأول');
  const [type, setType] = useState<string>('سكني');
  const [customType, setCustomType] = useState('');
  const [areaSqm, setAreaSqm] = useState('150');
  const [ownershipSharePct, setOwnershipSharePct] = useState('10');
  const [ownerId, setOwnerId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [status, setStatus] = useState<UnitStatus>('مشغولة بالمالك');
  const [monthlyBaseDuesEgp, setMonthlyBaseDuesEgp] = useState('0');
  const [oversightReason, setOversightReason] = useState('');
  const [autoRebalanceTo100, setAutoRebalanceTo100] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setSelectedUnitId(building.units[0]?.id ?? '');
    setOwnerId('');
    setTenantId('');
    setFormError(null);
    setFieldErrors({});
  }, [building.id]);

  const totalOwnershipPct = building.units.reduce(
    (sum, u) => sum + Number(u.ownershipSharePct || 0),
    0
  );
  const ownershipMismatch =
    building.units.length > 0 && Math.abs(totalOwnershipPct - 100) > 0.01;
  const unassignedCount = building.units.filter((u) => !u.ownerId).length;

  const availableTypeFilters = Array.from(
    new Set<string>([
      'الكل',
      ...PRESET_UNIT_TYPES,
      ...building.units.map((u) => u.type).filter(Boolean),
    ])
  );

  const otherUnitsOwnershipPct = building.units
    .filter((u) => !editingUnit || u.id !== editingUnit.id)
    .reduce((sum, u) => sum + Number(u.ownershipSharePct || 0), 0);
  const parsedModalShare = Number(ownershipSharePct);
  const projectedOwnershipPct =
    otherUnitsOwnershipPct + (Number.isFinite(parsedModalShare) ? parsedModalShare : 0);

  const openAddModal = () => {
    setEditingUnit(null);
    setCode('');
    setFloor('الأول');
    setType('سكني');
    setCustomType('');
    setAreaSqm('150');
    const remainingPct = Math.max(0, Number((100 - totalOwnershipPct).toFixed(2)));
    setOwnershipSharePct(remainingPct > 0 ? String(remainingPct) : '0');
    setOwnerId('');
    setTenantId('');
    setStatus('شاغرة');
    setMonthlyBaseDuesEgp('0');
    setOversightReason('');
    setAutoRebalanceTo100(false);
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEditModal = (u: Unit) => {
    setEditingUnit(u);
    setCode(u.code);
    setFloor(u.floor);
    if ((PRESET_UNIT_TYPES as readonly string[]).includes(u.type)) {
      setType(u.type);
      setCustomType('');
    } else {
      setType('مخصص');
      setCustomType(u.type);
    }
    setAreaSqm(String(u.areaSqm));
    setOwnershipSharePct(String(u.ownershipSharePct));
    setOwnerId(u.ownerId ?? '');
    setTenantId(u.tenantId ?? '');
    setStatus(u.status);
    setMonthlyBaseDuesEgp(String(u.monthlyBaseDuesEgp));
    setOversightReason('');
    setAutoRebalanceTo100(false);
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errors: Record<string, string> = {};
    const resolvedType = (type === 'مخصص' ? customType.trim() : type) as UnitType;

    if (!code.trim()) {
      errors.code = 'يرجى إدخال رمز أو رقم الوحدة (مثال: A-401).';
    }
    if (type === 'مخصص' && !customType.trim()) {
      errors.customType = 'يرجى كتابة نوع الوحدة المخصص.';
    }
    const parsedArea = Number(areaSqm);
    if (!Number.isFinite(parsedArea) || parsedArea <= 0) {
      errors.areaSqm = 'أدخل مساحة صحيحة أكبر من صفر.';
    }
    const parsedShare = Number(ownershipSharePct);
    if (!Number.isFinite(parsedShare) || parsedShare < 0 || parsedShare > 100) {
      errors.ownershipSharePct = 'نسبة الملكية يجب أن تكون بين 0% و 100%.';
    }
    if (editingUnit && isPresident && oversightReason.trim().length < 3) {
      errors.oversightReason =
        'يرجى كتابة سبب التعديل (3 أحرف على الأقل) ليظهر في سجل الرقابة.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError('يرجى مراجعة الحقول المظللة باللون الأحمر.');
      return;
    }
    setFieldErrors({});

    const payload: Omit<Unit, 'id'> = {
      code: code.trim(),
      floor: floor.trim() || 'الأول',
      type: resolvedType,
      areaSqm: parsedArea,
      ownershipSharePct: parsedShare,
      ownerId: ownerId.trim(),
      tenantId: tenantId.trim() || undefined,
      status,
      monthlyBaseDuesEgp: Math.max(0, Number(monthlyBaseDuesEgp) || 0),
    };
    const outcome = editingUnit
      ? onUpdateUnit(
          { ...editingUnit, ...payload },
          oversightReason.trim() || undefined,
          { autoRebalanceTo100 }
        )
      : onAddUnit(payload, { autoRebalanceTo100 });
    if (!outcome.ok) {
      setFormError(outcome.error ?? 'تعذر حفظ بيانات الوحدة.');
      return;
    }
    setModalOpen(false);
    setActionMessage(
      editingUnit
        ? `تم تعديل الوحدة ${payload.code} وتسجيل الإجراء في سجل الرقابة.`
        : `تمت إضافة الوحدة ${payload.code} بنجاح${payload.ownerId ? '' : ' (بحالة غير مسندة لمالك بعد)'} بدون أي مطالبات مالية تلقائية.`
    );
  };

  const filtered = building.units.filter((u) => {
    if (typeFilter !== 'الكل' && u.type !== typeFilter) return false;
    const owner = building.people.find((p) => p.id === u.ownerId);
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      u.code.toLowerCase().includes(q) ||
      u.floor.toLowerCase().includes(q) ||
      (owner?.name ?? '').toLowerCase().includes(q)
    );
  });

  const detail = computeUnitFinancials(
    building,
    selectedUnitId || building.units[0]?.id || ''
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            إدارة الوحدات
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            انقر على أي وحدة لمعاينة تفاصيلها المالية والانتقال لكشف حسابها المستقل.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة وحدة</span>
        </button>
      </div>

      {actionMessage && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{actionMessage}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-emerald-800 font-semibold hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {ownershipMismatch && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong>تنبيه نسب الملكية:</strong> مجموع نسب الملكية في العمارة حالياً{' '}
              <span className="font-mono-num font-bold">
                {formatCleanDecimal(totalOwnershipPct)}%
              </span>{' '}
              (المفترض أن يساوي <span className="font-mono-num font-bold">100%</span>).
              سيُمنع توزيع المطالبات «بنسبة الملكية» حتى يتم ضبط المجموع.
            </div>
          </div>
          {canManageFinance && onRebalanceOwnershipShares && (
            <button
              type="button"
              onClick={() => {
                const res = onRebalanceOwnershipShares();
                if (res.ok) {
                  setActionMessage(
                    'تمت إعادة توزيع نسب الملكية تلقائياً حسب مساحة كل وحدة لتساوي 100% بالضبط.'
                  );
                } else {
                  setActionMessage(res.error ?? 'تعذر إعادة توزيع النسب.');
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-amber-800 text-white font-semibold rounded-lg hover:bg-amber-900 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>ضبط النسب حسب المساحة (100%)</span>
            </button>
          )}
        </div>
      )}

      {unassignedCount > 0 && (
        <div className="px-4 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-700">
          توجد <strong className="font-mono-num">{unassignedCount}</strong> وحدة بحالة «غير مسندة لمالك» حالياً. يمكنك إسنادها لمالك من زر «تعديل» على الوحدة.
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative w-full sm:flex-1 sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث برمز الوحدة أو الدور أو اسم المالك..."
            className="w-full pr-9 pl-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
          {availableTypeFilters.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === t
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* Mobile Units Card List */}
        <div className="md:hidden space-y-3">
          {filtered.map((u) => {
            const fin = computeUnitFinancials(building, u.id);
            const isSelected = detail?.unit.id === u.id;
            return (
              <div
                key={u.id}
                onClick={() => setSelectedUnitId(u.id)}
                className={`bg-white border rounded-xl p-4 space-y-3 cursor-pointer transition-colors ${
                  isSelected ? 'border-teal-600 bg-teal-50/30' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono-num text-base font-bold text-slate-900">
                      وحدة {u.code}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      الدور {u.floor} · {u.type} · {formatCleanDecimal(u.areaSqm)} م² ·{' '}
                      {formatCleanDecimal(u.ownershipSharePct)}%
                    </div>
                    <div className="text-xs text-slate-700 mt-1 truncate">
                      المالك:{' '}
                      {fin?.owner ? (
                        fin.owner.name
                      ) : (
                        <span className="text-amber-700 font-semibold">غير مسندة</span>
                      )}
                    </div>
                  </div>
                  <div className="text-left shrink-0">
                    <div className="text-[11px] text-slate-500">المستحق</div>
                    <div
                      className={`font-mono-num text-sm font-bold ${
                        (fin?.balanceDueEgp ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatEgp(fin?.balanceDueEgp ?? 0)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500">{u.status}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenUnitStatement(u.id);
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
                    >
                      كشف الحساب
                    </button>
                    {isPresident && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditModal(u);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg hover:bg-teal-100"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeletingUnit(u);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 rounded-lg hover:bg-rose-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              لا توجد وحدات مطابقة لبحثك الحالي.
            </div>
          )}
        </div>

        {/* Desktop Units Table */}
        <div className="hidden md:block lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">الوحدة</th>
                  <th className="py-3 px-4 font-semibold">النوع / المساحة</th>
                  <th className="py-3 px-4 font-semibold">المالك</th>
                  <th className="py-3 px-4 font-semibold">الحالة</th>
                  <th className="py-3 px-4 font-semibold">الرصيد المستحق</th>
                  <th className="py-3 px-4 font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((u) => {
                  const fin = computeUnitFinancials(building, u.id);
                  const isSelected = detail?.unit.id === u.id;
                  return (
                    <tr
                      key={u.id}
                      onClick={() => setSelectedUnitId(u.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono-num font-semibold text-slate-900">
                          {u.code}
                        </div>
                        <div className="text-xs text-slate-500">الدور {u.floor}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{u.type}</div>
                        <div className="text-xs text-slate-500 font-mono-num">
                          {formatCleanDecimal(u.areaSqm)} م² ·{' '}
                          {formatCleanDecimal(u.ownershipSharePct)}%
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-800">
                        {fin?.owner ? (
                          fin.owner.name
                        ) : (
                          <span className="text-xs font-semibold text-amber-700">
                            غير مسندة
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{u.status}</td>
                      <td className="py-3 px-4 font-mono-num font-semibold">
                        <span
                          className={
                            (fin?.balanceDueEgp ?? 0) > 0
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }
                        >
                          {formatEgp(fin?.balanceDueEgp ?? 0)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          {isPresident ? (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditModal(u);
                                }}
                                className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
                              >
                                تعديل
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeletingUnit(u);
                                }}
                                className="text-xs font-medium text-rose-700 hover:text-rose-900 whitespace-nowrap"
                              >
                                حذف
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenUnitStatement(u.id);
                              }}
                              className="text-xs font-medium text-slate-600 hover:text-teal-800 whitespace-nowrap"
                            >
                              كشف
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      لا توجد وحدات مطابقة لبحثك الحالي.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Unit Detail Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          {detail ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">تفاصيل الوحدة المختارة</div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 mt-0.5 truncate">
                    وحدة {detail.unit.code} — {detail.unit.type}
                  </h2>
                </div>
                <span className="text-xs font-medium text-slate-600 shrink-0">
                  {detail.unit.status}
                </span>
              </div>

              <dl className="divide-y divide-slate-100 text-sm">
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-slate-500">المالك</dt>
                  <dd className="text-left">
                    {detail.owner ? (
                      <button
                        type="button"
                        onClick={() => onOpenOwnerStatement(detail.owner!.id)}
                        className="font-semibold text-teal-700 hover:underline"
                      >
                        {detail.owner.name}
                      </button>
                    ) : (
                      <span className="text-amber-700 font-semibold text-xs">
                        غير مسندة لمالك بعد
                      </span>
                    )}
                  </dd>
                </div>
                {detail.tenant && (
                  <div className="py-2 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">المستأجر</dt>
                    <dd className="text-slate-800">{detail.tenant.name}</dd>
                  </div>
                )}
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-slate-500">المساحة ونسبة الملكية</dt>
                  <dd className="font-mono-num text-slate-900">
                    {formatCleanDecimal(detail.unit.areaSqm)} م² (
                    {formatCleanDecimal(detail.unit.ownershipSharePct)}%)
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-slate-500">الاشتراك المرجعي</dt>
                  <dd className="font-mono-num text-slate-900">
                    {formatEgp(detail.unit.monthlyBaseDuesEgp)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-slate-500">إجمالي المطالبات</dt>
                  <dd className="font-mono-num text-slate-900">
                    {formatEgp(detail.totalBilledEgp)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-slate-500">إجمالي المدفوعات</dt>
                  <dd className="font-mono-num text-emerald-700">
                    {formatEgp(detail.totalPaidEgp)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2 font-semibold">
                  <dt className="text-slate-700">المتبقي المستحق</dt>
                  <dd
                    className={`font-mono-num ${
                      detail.balanceDueEgp > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatEgp(detail.balanceDueEgp)}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => onOpenUnitStatement(detail.unit.id)}
                  className="w-full py-2.5 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors"
                >
                  فتح كشف حساب الوحدة الكامل
                </button>
                {isPresident && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(detail.unit)}
                      className="py-2 px-3 border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold rounded-lg hover:bg-teal-100"
                    >
                      تعديل الوحدة
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingUnit(detail.unit)}
                      className="py-2 px-3 border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold rounded-lg hover:bg-rose-100"
                    >
                      حذف الوحدة
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-sm text-slate-500">اختر وحدة لعرض تفاصيلها.</div>
          )}
        </div>
      </div>

      {/* Add/Edit Unit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editingUnit ? `تعديل الوحدة ${editingUnit.code}` : 'إضافة وحدة جديدة'}
            </h2>
            {formError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600">رمز الوحدة *</span>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    if (fieldErrors.code) setFieldErrors((p) => ({ ...p, code: '' }));
                  }}
                  placeholder="مثال: A-401"
                  className={`w-full px-3 py-2.5 border rounded-lg text-sm font-mono-num ${
                    fieldErrors.code ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {fieldErrors.code && (
                  <span className="text-[11px] text-rose-700 block">{fieldErrors.code}</span>
                )}
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الدور</span>
                <input
                  type="text"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">نوع الوحدة</span>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  {PRESET_UNIT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                  <option value="مخصص">نوع آخر (مخصص)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الحالة</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as UnitStatus)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="مشغولة بالمالك">مشغولة بالمالك</option>
                  <option value="مؤجرة">مؤجرة</option>
                  <option value="شاغرة">شاغرة</option>
                </select>
              </label>
              {type === 'مخصص' && (
                <label className="sm:col-span-2 space-y-1">
                  <span className="text-slate-600">اكتب نوع الوحدة المخصص *</span>
                  <input
                    type="text"
                    value={customType}
                    onChange={(e) => {
                      setCustomType(e.target.value);
                      if (fieldErrors.customType) {
                        setFieldErrors((p) => ({ ...p, customType: '' }));
                      }
                    }}
                    placeholder="مثال: عيادة، روف، بدروم..."
                    className={`w-full px-3 py-2.5 border rounded-lg text-sm ${
                      fieldErrors.customType ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                    }`}
                  />
                  {fieldErrors.customType && (
                    <span className="text-[11px] text-rose-700 block">
                      {fieldErrors.customType}
                    </span>
                  )}
                </label>
              )}
              <label className="space-y-1">
                <span className="text-slate-600">المساحة (م²) *</span>
                <input
                  type="number"
                  step="0.01"
                  value={areaSqm}
                  onChange={(e) => {
                    setAreaSqm(e.target.value);
                    if (fieldErrors.areaSqm) setFieldErrors((p) => ({ ...p, areaSqm: '' }));
                  }}
                  className={`w-full px-3 py-2.5 border rounded-lg text-sm font-mono-num ${
                    fieldErrors.areaSqm ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {fieldErrors.areaSqm && (
                  <span className="text-[11px] text-rose-700 block">{fieldErrors.areaSqm}</span>
                )}
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">نسبة الملكية (%)</span>
                <input
                  type="number"
                  step="0.01"
                  value={ownershipSharePct}
                  onChange={(e) => {
                    setOwnershipSharePct(e.target.value);
                    if (fieldErrors.ownershipSharePct) {
                      setFieldErrors((p) => ({ ...p, ownershipSharePct: '' }));
                    }
                  }}
                  className={`w-full px-3 py-2.5 border rounded-lg text-sm font-mono-num ${
                    fieldErrors.ownershipSharePct
                      ? 'border-rose-400 bg-rose-50/40'
                      : 'border-slate-200'
                  }`}
                />
                <span
                  className={`text-[11px] font-mono-num block ${
                    projectedOwnershipPct > 100.01
                      ? 'text-rose-700 font-semibold'
                      : Math.abs(projectedOwnershipPct - 100) > 0.01
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  مجموع نسب العمارة بعد الحفظ: {formatCleanDecimal(projectedOwnershipPct)}%
                </span>
                {projectedOwnershipPct > 100.01 && (
                  <label className="mt-1.5 flex items-start gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoRebalanceTo100}
                      onChange={(e) => setAutoRebalanceTo100(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400 text-teal-700"
                    />
                    <span>
                      تجاوز المجموع 100% ممنوع — فعّل هذا الخيار لإعادة توزيع نسب جميع الوحدات تلقائياً على 100% حسب المساحة عند الحفظ.
                    </span>
                  </label>
                )}
                {fieldErrors.ownershipSharePct && (
                  <span className="text-[11px] text-rose-700 block">
                    {fieldErrors.ownershipSharePct}
                  </span>
                )}
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">المالك</span>
                <select
                  value={ownerId}
                  onChange={(e) => setOwnerId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="">غير مسندة بعد (بدون مالك)</option>
                  {building.people
                    .filter((p) => p.role !== 'مستأجر')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">المستأجر (اختياري)</span>
                <select
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="">لا يوجد مستأجر</option>
                  {building.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.role})
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm:col-span-2 space-y-1">
                <span className="text-slate-600">الاشتراك المرجعي (0 افتراضياً)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={monthlyBaseDuesEgp}
                  onChange={(e) => setMonthlyBaseDuesEgp(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              {editingUnit && isPresident && (
                <label className="sm:col-span-2 space-y-1 pt-1">
                  <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-700" />
                    <span>سبب التعديل (يظهر لأمين الصندوق وعضو مجلس الإدارة) *</span>
                  </span>
                  <input
                    type="text"
                    value={oversightReason}
                    onChange={(e) => {
                      setOversightReason(e.target.value);
                      if (fieldErrors.oversightReason) {
                        setFieldErrors((p) => ({ ...p, oversightReason: '' }));
                      }
                    }}
                    placeholder="مثال: تصحيح مساحة الشقة أو تحديث اسم المالك"
                    className={`w-full px-3 py-2.5 border rounded-lg text-sm ${
                      fieldErrors.oversightReason
                        ? 'border-rose-400 bg-rose-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.oversightReason && (
                    <span className="text-[11px] text-rose-700 block">
                      {fieldErrors.oversightReason}
                    </span>
                  )}
                </label>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              إضافة الوحدة لا تُحمّل المالك أي مبالغ إلا بعد إصدار مطالبة رسمية من شاشة المطالبات.
            </p>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                {isLiveMode ? 'حفظ البيانات' : 'حفظ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingUnit && (
        <PresidentReasonModal
          title={`حذف الوحدة ${deletingUnit.code}`}
          description="سيتم حذف الوحدة وأي مطالبات أو إيصالات مرتبطة بها، وتسجيل نسخة كاملة في سجل رقابة أمين الصندوق وعضو مجلس الإدارة لإمكانية التراجع."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingUnit(null)}
          onConfirm={(reason) => {
            const outcome = onDeleteUnit(deletingUnit.id, reason);
            if (!outcome.ok) {
              return outcome.error ?? 'تعذر حذف الوحدة.';
            }
            setActionMessage(`تم حذف الوحدة ${deletingUnit.code} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingUnit(null);
            return null;
          }}
        />
      )}
    </div>
  );
};

export const OwnersScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  onAddPerson: (person: Omit<Person, 'id'>) => void;
  onUpdatePerson: (person: Person, reason?: string) => ActionOutcome;
  onDeletePerson: (personId: string, reason: string) => ActionOutcome;
  onOpenOwnerStatement: (ownerId: string) => void;
  onOpenUnitStatement: (unitId: string) => void;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  onAddPerson,
  onUpdatePerson,
  onDeletePerson,
  onOpenOwnerStatement,
  onOpenUnitStatement,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'الكل' | Person['role']>('الكل');
  const [selectedPersonId, setSelectedPersonId] = useState<string>(
    building.people[0]?.id ?? ''
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [deletingPerson, setDeletingPerson] = useState<Person | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [role, setRole] = useState<Person['role']>('مالك');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [oversightReason, setOversightReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setSelectedPersonId(building.people[0]?.id ?? '');
    setFormError(null);
    setFieldErrors({});
  }, [building.id]);

  const unassignedUnits = building.units.filter((u) => !u.ownerId);

  const filtered = building.people.filter((p) => {
    if (roleFilter !== 'الكل' && p.role !== roleFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.phone.includes(q) ||
      p.email.toLowerCase().includes(q)
    );
  });

  const activePerson =
    building.people.find((p) => p.id === selectedPersonId) ?? building.people[0];
  const consolidated = activePerson
    ? computeOwnerConsolidated(building, activePerson.id)
    : null;
  const rentedUnits = activePerson
    ? building.units.filter((u) => u.tenantId === activePerson.id)
    : [];

  const openModal = (person?: Person) => {
    setFormError(null);
    setFieldErrors({});
    setOversightReason('');
    if (person) {
      setEditing(person);
      setName(person.name);
      setRole(person.role);
      setPhone(person.phone === '—' ? '' : person.phone);
      setEmail(person.email);
    } else {
      setEditing(null);
      setName('');
      setRole('مالك');
      setPhone('');
      setEmail('');
    }
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errors: Record<string, string> = {};
    if (!name.trim()) {
      errors.name = 'يرجى إدخال الاسم الكامل.';
    }
    const cleanPhone = phone.trim();
    if (cleanPhone && cleanPhone !== '—') {
      const phoneCheck = validateEgyptianPhone(cleanPhone);
      if (!phoneCheck.ok) {
        errors.phone = phoneCheck.error ?? 'رقم الهاتف غير صالح.';
      }
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'يرجى إدخال بريد إلكتروني صحيح.';
    }
    if (editing && isPresident && oversightReason.trim().length < 3) {
      errors.oversightReason =
        'يرجى كتابة سبب التعديل (3 أحرف على الأقل) ليظهر في سجل الرقابة.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError('يرجى تصحيح الحقول المطلوبة قبل الحفظ.');
      return;
    }
    setFieldErrors({});

    if (editing) {
      const res = onUpdatePerson(
        {
          ...editing,
          name: name.trim(),
          role,
          phone: cleanPhone || '—',
          email: cleanEmail,
        },
        oversightReason.trim() || undefined
      );
      if (!res.ok) {
        setFormError(res.error ?? 'تعذر حفظ التعديل.');
        return;
      }
      setActionMessage(`تم تحديث بيانات ${name.trim()} وتسجيل التعديل في سجل الرقابة.`);
    } else {
      onAddPerson({
        name: name.trim(),
        role,
        phone: cleanPhone || '—',
        email: cleanEmail,
        nationalIdMasked: '—',
      });
      setActionMessage(`تمت إضافة ${name.trim()} بنجاح.`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الملاك والمستأجرون
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            عرض ملف كل مالك أو مستأجر والوحدات المرتبطة به وتجميع مستحقاته.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة مالك / مستأجر</span>
        </button>
      </div>

      {actionMessage && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{actionMessage}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-emerald-800 font-semibold hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {unassignedUnits.length > 0 && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950">
          توجد <strong className="font-mono-num">{unassignedUnits.length}</strong> وحدة غير مسندة لأي مالك بعد (
          {unassignedUnits
            .slice(0, 6)
            .map((u) => u.code)
            .join('، ')}
          {unassignedUnits.length > 6 ? '…' : ''}). يمكنك إسنادها من شاشة «الوحدات».
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative w-full sm:flex-1 sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم أو الهاتف..."
            className="w-full pr-9 pl-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
          {(['الكل', 'مالك', 'مالك ومقيم', 'مستأجر'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                roleFilter === r
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-100">
            {filtered.map((p) => {
              const owned = building.units.filter((u) => u.ownerId === p.id);
              const rented = building.units.filter((u) => u.tenantId === p.id);
              const summary = computeOwnerConsolidated(building, p.id);
              const selected = activePerson?.id === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPersonId(p.id)}
                  className={`p-4 cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    selected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 text-sm truncate">
                      {p.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {p.role} · <span className="font-mono-num">{p.phone || '—'}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      {owned.length > 0
                        ? `يمتلك ${owned.length} ${owned.length > 1 ? 'وحدات' : 'وحدة'}: ${owned.map((u) => u.code).join('، ')}`
                        : rented.length > 0
                          ? `مستأجر للوحدة: ${rented.map((u) => u.code).join('، ')}`
                          : 'لا توجد وحدات مربوطة'}
                    </div>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    {summary && summary.units.length > 0 && (
                      <div
                        className={`font-mono-num text-sm font-semibold ${
                          summary.totalBalanceDueEgp > 0
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatEgp(summary.totalBalanceDueEgp)}
                      </div>
                    )}
                    {isPresident && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openModal(p);
                          }}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeletingPerson(p);
                          }}
                          className="text-xs font-medium text-rose-700 hover:underline"
                        >
                          حذف
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                لا يوجد ملاك أو مستأجرون مطابقون للبحث الحالي.
              </div>
            )}
          </div>
        </div>

        {/* Profile Detail */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          {activePerson ? (
            <>
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs text-slate-500">{activePerson.role}</div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5 break-words">
                  {activePerson.name}
                </h2>
                <div className="text-xs text-slate-600 mt-1 font-mono-num break-all">
                  {activePerson.phone || '—'} {activePerson.email ? `· ${activePerson.email}` : ''}
                </div>
                {activePerson.notes && (
                  <p className="text-xs text-slate-500 mt-2">{activePerson.notes}</p>
                )}
              </div>

              {consolidated && consolidated.units.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-600">إجمالي المستحق المجمّع</span>
                    <span
                      className={`font-mono-num font-semibold ${
                        consolidated.totalBalanceDueEgp > 0
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {formatEgp(consolidated.totalBalanceDueEgp)}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-500">
                    الوحدات المملوكة ({consolidated.units.length})
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                    {consolidated.units.map((u) => (
                      <button
                        key={u.unit.id}
                        type="button"
                        onClick={() => onOpenUnitStatement(u.unit.id)}
                        className="w-full px-3 py-2.5 flex items-center justify-between text-right hover:bg-slate-50 text-xs"
                      >
                        <span>
                          <span className="font-mono-num font-semibold text-slate-900">
                            {u.unit.code}
                          </span>{' '}
                          · {u.unit.type} ({formatCleanDecimal(u.unit.areaSqm)} م²)
                        </span>
                        <span className="font-mono-num font-semibold text-slate-800">
                          {formatEgp(u.balanceDueEgp)}
                        </span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenOwnerStatement(activePerson.id)}
                    className="w-full py-2.5 px-4 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
                  >
                    عرض كشف الحساب المجمّع للمالك
                  </button>
                </div>
              )}

              {rentedUnits.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500">
                    الوحدات المستأجرة
                  </div>
                  {rentedUnits.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => onOpenUnitStatement(u.id)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg flex items-center justify-between text-xs hover:bg-slate-50"
                    >
                      <span className="font-mono-num font-semibold">{u.code}</span>
                      <span className="text-slate-600">{u.type} · الدور {u.floor}</span>
                    </button>
                  ))}
                </div>
              )}

              {isPresident && (
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openModal(activePerson)}
                    className="py-2 px-3 border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold rounded-lg hover:bg-teal-100"
                  >
                    تعديل البيانات
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingPerson(activePerson)}
                    className="py-2 px-3 border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold rounded-lg hover:bg-rose-100"
                  >
                    حذف العضو
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-slate-500">اختر شخصاً لعرض ملفه.</div>
          )}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editing ? 'تعديل بيانات العضو' : 'إضافة مالك أو مستأجر'}
            </h2>
            {formError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {formError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">الاسم الكامل *</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }));
                  }}
                  className={`w-full px-3 py-2.5 border rounded-lg text-sm ${
                    fieldErrors.name ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {fieldErrors.name && (
                  <span className="text-[11px] text-rose-700 block">{fieldErrors.name}</span>
                )}
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">الصفة</span>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Person['role'])}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="مالك">مالك</option>
                  <option value="مالك ومقيم">مالك ومقيم</option>
                  <option value="مستأجر">مستأجر</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">رقم الهاتف (مصري)</span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                  }}
                  placeholder="مثال: 01012345678"
                  className={`w-full px-3 py-2.5 border rounded-lg text-sm font-mono-num ${
                    fieldErrors.phone ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {fieldErrors.phone && (
                  <span className="text-[11px] text-rose-700 block">{fieldErrors.phone}</span>
                )}
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">البريد الإلكتروني</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }));
                  }}
                  className={`w-full px-3 py-2.5 border rounded-lg text-sm ${
                    fieldErrors.email ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {fieldErrors.email && (
                  <span className="text-[11px] text-rose-700 block">{fieldErrors.email}</span>
                )}
              </label>
              {editing && isPresident && (
                <label className="block space-y-1">
                  <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-700" />
                    <span>سبب التعديل (للرقابة) *</span>
                  </span>
                  <input
                    type="text"
                    value={oversightReason}
                    onChange={(e) => {
                      setOversightReason(e.target.value);
                      if (fieldErrors.oversightReason) {
                        setFieldErrors((p) => ({ ...p, oversightReason: '' }));
                      }
                    }}
                    placeholder="مثال: تحديث رقم الهاتف أو الاسم"
                    className={`w-full px-3 py-2.5 border rounded-lg text-sm ${
                      fieldErrors.oversightReason
                        ? 'border-rose-400 bg-rose-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.oversightReason && (
                    <span className="text-[11px] text-rose-700 block">
                      {fieldErrors.oversightReason}
                    </span>
                  )}
                </label>
              )}
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                {isLiveMode ? 'حفظ البيانات' : 'حفظ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingPerson && (
        <PresidentReasonModal
          title={`حذف ملف: ${deletingPerson.name}`}
          description="سيتم حذف الشخص من سجل العمارة (بعد التأكد من عدم امتلاكه لوحدات نشطة) وتسجيل الإجراء في سجل رقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingPerson(null)}
          onConfirm={(reason) => {
            const res = onDeletePerson(deletingPerson.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف العضو.';
            setActionMessage(`تم حذف ملف ${deletingPerson.name} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingPerson(null);
            return null;
          }}
        />
      )}
    </div>
  );
};
