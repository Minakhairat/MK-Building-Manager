import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  buildReceiptWhatsAppMessage,
  buildWhatsAppShareUrl,
} from '../utils/whatsappShare';
import type {
  AllocationMethod,
  BudgetLine,
  BuildingData,
  ChargeItem,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  PaymentSubmission,
  Receipt,
} from '../types';
import type { ActionOutcome } from '../App';
import { generateAssessmentRunId } from '../utils/accountingEngine';
import {
  allocationMethodLabel,
  computeAccountDetails,
  computeBudgetVariance,
  evaluateAllocation,
  formatEgp,
  formatMinorEgp,
  getCurrencySymbol,
  getTodayIsoDate,
  minorToEgp,
  parseEgpToMinor,
} from '../utils/calculations';
import { PresidentReasonModal } from '../components/PresidentActionModal';

export const AssessmentsScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  onCreateAssessmentRun: (payload: {
    assessmentRunId: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    method: AllocationMethod;
    totalAmountInput: number | string;
    customAmounts?: Record<string, number | string>;
    createdAt?: string;
    dueDate?: string;
  }) => ActionOutcome;
  onSaveCustomDraft: (payload: {
    draftId?: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    targetAmountInput: number | string;
    customAmounts: Record<string, number | string>;
  }) => ActionOutcome;
  onPresidentEditCharge?: (params: {
    chargeId: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    amountInput: number | string;
    dueDate: string;
    reason: string;
  }) => ActionOutcome;
  onPresidentDeleteCharge?: (chargeId: string, reason: string) => ActionOutcome;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  onCreateAssessmentRun,
  onSaveCustomDraft,
  onPresidentEditCharge,
  onPresidentDeleteCharge,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const today = getTodayIsoDate();
  const [title, setTitle] = useState('مطالبة صيانة شهرية');
  const [category, setCategory] = useState<ChargeItem['category']>('اشتراك شهري');
  const [period, setPeriod] = useState(today.slice(0, 7));
  const [issueDate, setIssueDate] = useState(today);
  const [method, setMethod] = useState<AllocationMethod>(
    building.defaultAllocationMethod
  );
  const [totalAmountInput, setTotalAmountInput] = useState<string>('');
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const u of building.units) {
      map[u.id] = String(u.monthlyBaseDuesEgp);
    }
    return map;
  });
  const [assessmentRunId, setAssessmentRunId] = useState<string>(() =>
    generateAssessmentRunId('run')
  );
  const [appliedRunId, setAppliedRunId] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Charge list management (President Edit / Delete under board oversight)
  const [chargeQuery, setChargeQuery] = useState('');
  const [editingCharge, setEditingCharge] = useState<ChargeItem | null>(null);
  const [editChargeTitle, setEditChargeTitle] = useState('');
  const [editChargeCategory, setEditChargeCategory] = useState<ChargeItem['category']>('اشتراك شهري');
  const [editChargePeriod, setEditChargePeriod] = useState('');
  const [editChargeAmount, setEditChargeAmount] = useState('');
  const [editChargeDueDate, setEditChargeDueDate] = useState('');
  const [editChargeReason, setEditChargeReason] = useState('');
  const [editChargeError, setEditChargeError] = useState<string | null>(null);
  const [deletingCharge, setDeletingCharge] = useState<ChargeItem | null>(null);

  // Sync local form state whenever active building or its unit roster changes (DEF-ACC-005)
  useEffect(() => {
    setMethod(building.defaultAllocationMethod);
    const nextCustom: Record<string, string> = {};
    let sumBase = 0;
    for (const u of building.units) {
      nextCustom[u.id] = String(u.monthlyBaseDuesEgp);
      sumBase += u.monthlyBaseDuesEgp;
    }
    setCustomAmounts(nextCustom);
    if (building.defaultAllocationMethod === 'custom' && sumBase > 0) {
      setTotalAmountInput(String(sumBase));
    }
    setAssessmentRunId(generateAssessmentRunId('run'));
    setAppliedRunId(null);
    setAppliedBanner(null);
    setActionError(null);
  }, [building.id, building.units.length]);

  const evaluation = evaluateAllocation(
    building,
    method,
    totalAmountInput,
    customAmounts
  );

  const isAlreadyApplied = appliedRunId === assessmentRunId;
  const totalAllocatedEgp = minorToEgp(evaluation.totalAllocatedMinor);

  const handleStartNewRun = () => {
    setAssessmentRunId(generateAssessmentRunId('run'));
    setAppliedRunId(null);
    setAppliedBanner(null);
    setActionError(null);
  };

  const handleApply = () => {
    setActionError(null);
    setAppliedBanner(null);
    if (isAlreadyApplied) {
      setActionError(
        `تم تطبيق المطالبة (${assessmentRunId}) مسبقاً. اضغط على "بدء مطالبة جديدة" لإنشاء دفعة مطالبة مستقلة.`
      );
      return;
    }
    const outcome = onCreateAssessmentRun({
      assessmentRunId,
      title: title.trim() || 'مطالبة مالية',
      category,
      period: period.trim(),
      method,
      totalAmountInput,
      customAmounts,
      createdAt: issueDate,
      dueDate: issueDate,
    });
    if (!outcome.ok) {
      setActionError(outcome.error ?? 'تعذر تطبيق المطالبة.');
      return;
    }
    setAppliedRunId(assessmentRunId);
    setAppliedBanner(
      `تم إصدار المطالبة (${assessmentRunId}) "${title.trim()}" بإجمالي ${formatEgp(totalAllocatedEgp)} على ${evaluation.nonZeroRows.length} وحدة${isLiveMode ? ' بنجاح.' : ' (في الذاكرة المحلية).'}`
    );
  };

  const handleSaveDraft = () => {
    setActionError(null);
    setAppliedBanner(null);
    const outcome = onSaveCustomDraft({
      title: title.trim() || 'مسودة توزيع مخصص',
      category,
      period: period.trim(),
      targetAmountInput: totalAmountInput,
      customAmounts,
    });
    if (!outcome.ok) {
      setActionError(outcome.error ?? 'تعذر حفظ المسودة.');
      return;
    }
    setAppliedBanner(
      `تم حفظ مسودة التوزيع المخصص "${title.trim()}" (لم يتم ترحيل أي مطالبات للوحدات بعد).`
    );
  };

  const handleLoadDraft = (draftId: string) => {
    const draft = building.assessmentDrafts.find((d) => d.id === draftId);
    if (!draft) return;
    setTitle(draft.title);
    setCategory(draft.category);
    setPeriod(draft.period);
    setMethod('custom');
    setTotalAmountInput(String(minorToEgp(draft.targetAmountMinor)));
    const loaded: Record<string, string> = {};
    for (const u of building.units) {
      loaded[u.id] = String(minorToEgp(draft.amountsMinorByUnit[u.id] ?? 0));
    }
    setCustomAmounts(loaded);
    setAssessmentRunId(generateAssessmentRunId('run'));
    setAppliedRunId(null);
    setActionError(null);
    setAppliedBanner(`تم تحميل المسودة "${draft.title}" للمعاينة والتعديل.`);
  };

  const openEditChargeModal = (c: ChargeItem) => {
    setEditingCharge(c);
    setEditChargeTitle(c.title);
    setEditChargeCategory(c.category);
    setEditChargePeriod(c.period);
    setEditChargeAmount(String(c.amountEgp));
    setEditChargeDueDate(c.dueDate);
    setEditChargeReason('');
    setEditChargeError(null);
  };

  const handleSaveChargeEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCharge || !onPresidentEditCharge) return;
    setEditChargeError(null);
    const res = onPresidentEditCharge({
      chargeId: editingCharge.id,
      title: editChargeTitle.trim(),
      category: editChargeCategory,
      period: editChargePeriod.trim(),
      amountInput: editChargeAmount,
      dueDate: editChargeDueDate,
      reason: editChargeReason.trim(),
    });
    if (!res.ok) {
      setEditChargeError(res.error ?? 'تعذر تعديل المطالبة.');
      return;
    }
    setEditingCharge(null);
    setAppliedBanner('تم تعديل المطالبة وتسجيل الإجراء في سجل رقابة أمين الصندوق وعضو مجلس الإدارة.');
  };

  const filteredCharges = [...building.charges]
    .reverse()
    .filter((c) => {
      const q = chargeQuery.trim().toLowerCase();
      if (!q) return true;
      const unitCode = building.units.find((u) => u.id === c.unitId)?.code ?? c.unitId;
      return (
        c.title.toLowerCase().includes(q) ||
        c.period.toLowerCase().includes(q) ||
        unitCode.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            محرك توزيع المطالبات والرسوم
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            توزيع الرسوم الشهرية والطارئة بدقة القرش مع التحقق الإلزامي ومعرّف تشغيلي فريد لمنع التكرار.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-mono-num truncate max-w-full">
            Run ID: {assessmentRunId}
          </span>
          <button
            type="button"
            onClick={handleStartNewRun}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-lg text-slate-700 hover:bg-slate-50 font-medium whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>بدء مطالبة جديدة</span>
          </button>
        </div>
      </div>

      {appliedBanner && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs sm:text-sm text-emerald-900 flex items-center justify-between gap-3">
          <span>{appliedBanner}</span>
          <button
            type="button"
            onClick={() => setAppliedBanner(null)}
            className="text-xs font-semibold text-emerald-800 hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {actionError && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl text-xs sm:text-sm text-rose-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            إعدادات المطالبة الجديدة
          </h2>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-600">عنوان المطالبة</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-slate-600">البند</span>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as ChargeItem['category'])
                  }
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="اشتراك شهري">اشتراك شهري</option>
                  <option value="صيانة مصاعد">صيانة مصاعد</option>
                  <option value="حراسة ونظافة">حراسة ونظافة</option>
                  <option value="تسوية خاصة">تسوية خاصة</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600">الفترة (YYYY-MM)</span>
                <input
                  type="text"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  placeholder="2026-12"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-slate-600">تاريخ الإصدار / الاستحقاق</span>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-slate-600 block">طريقة التوزيع</span>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  ['equal', 'area', 'ownership', 'actual', 'custom'] as AllocationMethod[]
                ).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMethod(m);
                      setActionError(null);
                    }}
                    className={`px-3 py-2.5 text-right rounded-lg border text-xs font-medium transition-colors ${
                      method === m
                        ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {allocationMethodLabel(m)}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-slate-600">
                {method === 'custom'
                  ? 'المبلغ المستهدف للمطالبة (ج.م — يجب مطابقته قبل الاعتماد)'
                  : 'إجمالي المبلغ المطلوب توزيعه (ج.م — حتى خانتين عشريتين)'}
              </span>
              <input
                type="number"
                step="0.01"
                value={totalAmountInput}
                onChange={(e) => setTotalAmountInput(e.target.value)}
                placeholder="أدخل إجمالي المبلغ المطلوب توزيعه..."
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num font-semibold"
              />
            </label>
          </div>

          {evaluation.errors.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
              <div className="font-semibold">متطلبات التحقق قبل الترحيل:</div>
              <ul className="list-disc pr-4 space-y-0.5">
                {evaluation.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {method === 'custom' && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600">المبلغ المستهدف</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMinorEgp(evaluation.targetAmountMinor)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">إجمالي الموزع حالياً</span>
                <span className="font-mono-num font-semibold text-teal-800">
                  {formatMinorEgp(evaluation.totalAllocatedMinor)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">الفرق (الموزع − المستهدف)</span>
                <span
                  className={`font-mono-num font-semibold ${
                    evaluation.varianceMinor === 0
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {formatMinorEgp(evaluation.varianceMinor)}
                </span>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <button
              type="button"
              disabled={!evaluation.valid || isAlreadyApplied}
              onClick={handleApply}
              className="w-full py-2.5 px-4 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors"
            >
              {isAlreadyApplied
                ? `تم إصدار المطالبة (${assessmentRunId})`
                : `إصدار وتوزيع المطالبة (${formatMinorEgp(evaluation.totalAllocatedMinor)})`}
            </button>

            {method === 'custom' && (
              <button
                type="button"
                disabled={!evaluation.canSaveDraft}
                onClick={handleSaveDraft}
                className="w-full py-2.5 px-4 border border-slate-300 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ التوزيع المخصص كمسودة (بدون ترحيل)</span>
              </button>
            )}
          </div>

          {building.assessmentDrafts.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                المسودات المحفوظة ({building.assessmentDrafts.length})
              </div>
              <div className="space-y-1.5">
                {building.assessmentDrafts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleLoadDraft(d.id)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-right text-xs hover:bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium text-slate-800">
                      {d.title} ({d.period})
                    </span>
                    <span className="font-mono-num text-slate-600 shrink-0">
                      {formatMinorEgp(
                        Object.values(d.amountsMinorByUnit).reduce((s, v) => s + v, 0)
                      )}{' / '}{formatMinorEgp(d.targetAmountMinor)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                معاينة التوزيع على الوحدات
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {allocationMethodLabel(method)} · الإجمالي المطابق:{' '}
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMinorEgp(evaluation.totalAllocatedMinor)}
                </span>{' '}
                · وحدات محمّلة: {evaluation.nonZeroRows.length}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4">الوحدة</th>
                  <th className="py-3 px-4">المالك</th>
                  <th className="py-3 px-4">أساس الاحتساب</th>
                  <th className="py-3 px-4">النسبة</th>
                  <th className="py-3 px-4">المبلغ الموزع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {evaluation.rows.map((row) => (
                  <tr key={row.unitId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                      {row.unitCode}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{row.ownerName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 font-mono-num whitespace-nowrap">
                      {row.weightLabel}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {row.sharePct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-teal-800 whitespace-nowrap">
                      {method === 'custom' ? (
                        <input
                          type="number"
                          step="0.01"
                          value={customAmounts[row.unitId] ?? '0'}
                          onChange={(e) =>
                            setCustomAmounts((prev) => ({
                              ...prev,
                              [row.unitId]: e.target.value,
                            }))
                          }
                          className="w-28 px-2 py-1 border border-slate-200 rounded-md text-xs font-mono-num"
                        />
                      ) : (
                        formatMinorEgp(row.amountMinor)
                      )}
                    </td>
                  </tr>
                ))}
                {evaluation.rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 text-xs">
                      لا توجد وحدات مسجلة في العمارة لتوزيع المطالبة عليها.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Posted Charges Management Section (President Edit & Delete under Board Oversight) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              المطالبات الصادرة الحالية ({building.charges.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isPresident
                ? 'بصفتك رئيس اتحاد الملاك يمكنك تعديل أو حذف أي مطالبة مع تسجيل السبب فوراً في سجل رقابة أمين الصندوق وعضو مجلس الإدارة.'
                : 'سجل جميع المطالبات الصادرة على وحدات العمارة.'}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={chargeQuery}
              onChange={(e) => setChargeQuery(e.target.value)}
              placeholder="بحث برقم الوحدة أو العنوان..."
              className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredCharges.map((c) => {
            const unit = building.units.find((u) => u.id === c.unitId);
            return (
              <div
                key={c.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-num font-bold text-slate-900">
                      وحدة {unit?.code ?? c.unitId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{c.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">فترة {c.period}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">استحقاق {c.dueDate}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 break-words">
                    {c.title}
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <span className="font-mono-num text-sm font-bold text-slate-900">
                    {formatEgp(c.amountEgp)}
                  </span>
                  {isPresident && onPresidentEditCharge && onPresidentDeleteCharge && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditChargeModal(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingCharge(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {filteredCharges.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500">
              لا توجد مطالبات صادرة حالياً — جميع الوحدات برصيد 0 ج.م حتى تقوم بإصدار مطالبة جديدة.
            </div>
          )}
        </div>
      </div>

      {/* President Edit Charge Modal */}
      {editingCharge && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveChargeEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              تعديل المطالبة تحت الرقابة
            </h2>
            {editChargeError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {editChargeError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">عنوان المطالبة</span>
                <input
                  type="text"
                  required
                  value={editChargeTitle}
                  onChange={(e) => setEditChargeTitle(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">البند</span>
                  <select
                    value={editChargeCategory}
                    onChange={(e) =>
                      setEditChargeCategory(e.target.value as ChargeItem['category'])
                    }
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="اشتراك شهري">اشتراك شهري</option>
                    <option value="صيانة مصاعد">صيانة مصاعد</option>
                    <option value="حراسة ونظافة">حراسة ونظافة</option>
                    <option value="تسوية خاصة">تسوية خاصة</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">المبلغ (ج.م)</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editChargeAmount}
                    onChange={(e) => setEditChargeAmount(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">الفترة</span>
                  <input
                    type="text"
                    required
                    value={editChargePeriod}
                    onChange={(e) => setEditChargePeriod(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">تاريخ الاستحقاق</span>
                  <input
                    type="date"
                    required
                    value={editChargeDueDate}
                    onChange={(e) => setEditChargeDueDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                  <span>سبب التعديل (للرقابة) *</span>
                </span>
                <input
                  type="text"
                  required
                  value={editChargeReason}
                  onChange={(e) => setEditChargeReason(e.target.value)}
                  placeholder="مثال: تصحيح قيمة المطالبة وفق قرار الجمعية"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                />
              </label>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCharge(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800"
              >
                حفظ التعديل تحت الرقابة
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingCharge && onPresidentDeleteCharge && (
        <PresidentReasonModal
          title={`حذف المطالبة: ${deletingCharge.title}`}
          description={`سيتم حذف المطالبة بقيمة ${formatEgp(deletingCharge.amountEgp)} وتحديث رصيد الوحدة فوراً، مع حفظ نسخة كاملة في سجل رقابة أمين الصندوق وعضو مجلس الإدارة لإمكانية التراجع.`}
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingCharge(null)}
          onConfirm={(reason) => {
            const res = onPresidentDeleteCharge(deletingCharge.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف المطالبة.';
            setAppliedBanner(`تم حذف المطالبة "${deletingCharge.title}" وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingCharge(null);
            return null;
          }}
        />
      )}
    </div>
  );
};

export const IncomeExpensesScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  onAddEntry: (payload: {
    type: ExpenseIncomeEntry['type'];
    category: string;
    description: string;
    amountInput: number | string;
    date?: string;
    accountId: FinancialAccountId;
    supplierName?: string;
    overdraftAuthorization?: {
      authorized: boolean;
      authorizedBy: DemoRole | string;
      reason: string;
    };
  }) => ActionOutcome;
  onReverseEntry: (payload: {
    originalEntryId: string;
    reason: string;
    date?: string;
    replacementAmountInput?: number | string;
    replacementDescription?: string;
  }) => ActionOutcome;
  onPresidentEditEntry?: (payload: {
    entryId: string;
    category: string;
    description: string;
    amountInput: number | string;
    date: string;
    accountId: FinancialAccountId;
    supplierName?: string;
    reason: string;
  }) => ActionOutcome;
  onPresidentDeleteEntry?: (entryId: string, reason: string) => ActionOutcome;
  onApprovePendingExpense: (entryId: string) => ActionOutcome;
  onRejectPendingExpense: (entryId: string, reason: string) => ActionOutcome;
  onUpsertBudgetLine: (payload: {
    id?: string;
    fiscalYear: string;
    category: string;
    plannedAmountInput: number | string;
    notes?: string;
  }) => ActionOutcome;
  onDeleteBudgetLine: (budgetLineId: string) => ActionOutcome;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  onAddEntry,
  onReverseEntry,
  onPresidentEditEntry,
  onPresidentDeleteEntry,
  onApprovePendingExpense,
  onRejectPendingExpense,
  onUpsertBudgetLine,
  onDeleteBudgetLine,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const canManageFinance =
    activeRole === 'رئيس اتحاد الملاك' || activeRole === 'أمين الصندوق';
  const [activeTab, setActiveTab] = useState<'ledger' | 'approvals' | 'budget'>(
    'ledger'
  );
  const [filterType, setFilterType] = useState<'الكل' | 'مصروف' | 'إيراد متنوع'>(
    'الكل'
  );
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [type, setType] = useState<ExpenseIncomeEntry['type']>('مصروف');
  const [category, setCategory] = useState('صيانة عامة');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [entryDate, setEntryDate] = useState<string>(getTodayIsoDate());
  const [accountId, setAccountId] = useState<FinancialAccountId>('cash');
  const [supplierName, setSupplierName] = useState('');
  const [authorizeBankOverdraft, setAuthorizeBankOverdraft] = useState(false);
  const [overdraftReason, setOverdraftReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // President correction & delete state (under board oversight)
  const [correctingEntry, setCorrectingEntry] = useState<ExpenseIncomeEntry | null>(null);
  const [corrCategory, setCorrCategory] = useState('');
  const [corrDescription, setCorrDescription] = useState('');
  const [corrAmount, setCorrAmount] = useState('');
  const [corrDate, setCorrDate] = useState('');
  const [corrAccountId, setCorrAccountId] = useState<FinancialAccountId>('cash');
  const [corrSupplier, setCorrSupplier] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [corrError, setCorrError] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<ExpenseIncomeEntry | null>(null);

  // Reject pending expense modal state (EXP-002)
  const [rejectingEntry, setRejectingEntry] = useState<ExpenseIncomeEntry | null>(
    null
  );
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  // Budget CRUD modal state (BUD-001)
  const [budgetYear, setBudgetYear] = useState<string>(
    getTodayIsoDate().slice(0, 4)
  );
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [editingBudgetId, setEditingBudgetId] = useState<string | undefined>(
    undefined
  );
  const [budgetCategory, setBudgetCategory] = useState('');
  const [budgetPlannedInput, setBudgetPlannedInput] = useState('5000');
  const [budgetNotes, setBudgetNotes] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);

  // Reversal modal state (DEF-ACC-007)
  const [reversingEntry, setReversingEntry] = useState<ExpenseIncomeEntry | null>(
    null
  );
  const [reversalReason, setReversalReason] = useState('');
  const [reversalDate, setReversalDate] = useState(getTodayIsoDate());
  const [includeReplacement, setIncludeReplacement] = useState(false);
  const [replacementAmountInput, setReplacementAmountInput] = useState('');
  const [replacementDescription, setReplacementDescription] = useState('');
  const [reversalError, setReversalError] = useState<string | null>(null);

  const pendingApprovals = building.incomeExpenses.filter(
    (e) => e.type === 'مصروف' && e.status === 'pending_approval'
  );
  const budgetSummary = computeBudgetVariance(building, budgetYear);

  const filtered = building.incomeExpenses
    .filter((e) => {
      if (filterType !== 'الكل' && e.type !== filterType) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        (e.supplierName ?? '').toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const currentAccountBalanceMinor = computeAccountDetails(
    building,
    accountId
  ).currentBalanceMinor;
  const parsedDraftAmount = parseEgpToMinor(amountInput, { allowZero: false });
  const wouldOverdraft =
    type === 'مصروف' &&
    parsedDraftAmount.ok &&
    currentAccountBalanceMinor - parsedDraftAmount.minor < 0;
  const showBankOverdraftAuth =
    wouldOverdraft &&
    accountId === 'bank' &&
    building.overdraftPolicy.bank === 'warn_with_authorization';
  const willQueueForApproval =
    type === 'مصروف' &&
    parsedDraftAmount.ok &&
    Boolean(building.expenseApprovalPolicy?.enabled) &&
    !showBankOverdraftAuth &&
    (parsedDraftAmount.minor >
      (building.expenseApprovalPolicy?.dualControlThresholdMinor ?? 500000) ||
      activeRole === 'عضو مجلس إدارة');

  const openAddModal = () => {
    setType('مصروف');
    setCategory('صيانة عامة');
    setDescription('');
    setAmountInput('');
    setEntryDate(getTodayIsoDate());
    setAccountId('cash');
    setSupplierName('');
    setAuthorizeBankOverdraft(false);
    setOverdraftReason('');
    setFormError(null);
    setModalOpen(true);
  };

  const openCorrectionModal = (entry: ExpenseIncomeEntry) => {
    setCorrectingEntry(entry);
    setCorrCategory(entry.category);
    setCorrDescription(entry.description);
    setCorrAmount(String(entry.amountEgp));
    setCorrDate(entry.date);
    setCorrAccountId(entry.accountId);
    setCorrSupplier(entry.supplierName ?? '');
    setCorrReason('');
    setCorrError(null);
  };

  const handleSaveCorrection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingEntry || !onPresidentEditEntry) return;
    setCorrError(null);
    const res = onPresidentEditEntry({
      entryId: correctingEntry.id,
      category: corrCategory.trim(),
      description: corrDescription.trim(),
      amountInput: corrAmount,
      date: corrDate,
      accountId: corrAccountId,
      supplierName: corrSupplier.trim() || undefined,
      reason: corrReason.trim(),
    });
    if (!res.ok) {
      setCorrError(res.error ?? 'تعذر حفظ التصحيح.');
      return;
    }
    setCorrectingEntry(null);
    setActionBanner('تم حفظ التصحيح وتسجيله في سجل رقابة أمين الصندوق وعضو مجلس الإدارة.');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionError(null);
    setActionBanner(null);
    const outcome = onAddEntry({
      type,
      category: category.trim(),
      description: description.trim(),
      amountInput,
      date: entryDate,
      accountId,
      supplierName: supplierName.trim() || undefined,
      overdraftAuthorization: showBankOverdraftAuth
        ? {
            authorized: authorizeBankOverdraft,
            authorizedBy: activeRole,
            reason: overdraftReason.trim(),
          }
        : undefined,
    });
    if (!outcome.ok) {
      setFormError(outcome.error ?? 'تعذر تسجيل القيد.');
      return;
    }
    setModalOpen(false);
    if (willQueueForApproval) {
      setActionBanner(
        'تم تسجيل المصروف بحالة «بانتظار الاعتماد» (بدون أثر على الأرصدة حتى يتم اعتماده من دور مخوّل آخر).'
      );
      setActiveTab('approvals');
    }
  };

  const handleApprovePending = (entryId: string) => {
    setActionError(null);
    setActionBanner(null);
    const outcome = onApprovePendingExpense(entryId);
    if (!outcome.ok) {
      setActionError(outcome.error ?? 'تعذر اعتماد المصروف.');
      return;
    }
    setActionBanner('تم اعتماد وترحيل المصروف بنجاح وتحديث رصيد الحساب والميزانية.');
  };

  const handleConfirmRejectPending = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingEntry) return;
    setRejectError(null);
    const outcome = onRejectPendingExpense(rejectingEntry.id, rejectReason.trim());
    if (!outcome.ok) {
      setRejectError(outcome.error ?? 'تعذر رفض المصروف.');
      return;
    }
    setRejectingEntry(null);
    setRejectReason('');
    setActionBanner('تم رفض المصروف المعلق وتوثيق السبب بدون أي أثر مالي.');
  };

  const openBudgetModal = (existing?: BudgetLine) => {
    setEditingBudgetId(existing?.id);
    setBudgetCategory(existing?.category ?? '');
    setBudgetPlannedInput(
      existing ? String(minorToEgp(existing.plannedMinor)) : '5000'
    );
    setBudgetNotes(existing?.notes ?? '');
    setBudgetError(null);
    setBudgetModalOpen(true);
  };

  const handleSaveBudgetLine = (e: React.FormEvent) => {
    e.preventDefault();
    setBudgetError(null);
    const outcome = onUpsertBudgetLine({
      id: editingBudgetId,
      fiscalYear: budgetYear,
      category: budgetCategory.trim(),
      plannedAmountInput: budgetPlannedInput,
      notes: budgetNotes.trim() || undefined,
    });
    if (!outcome.ok) {
      setBudgetError(outcome.error ?? 'تعذر حفظ بند الميزانية.');
      return;
    }
    setBudgetModalOpen(false);
    setActionBanner('تم حفظ بند الميزانية وتحديث مقارنة المخطط مقابل الفعلي.');
  };

  const openReversalModal = (entry: ExpenseIncomeEntry) => {
    setReversingEntry(entry);
    setReversalReason('');
    setReversalDate(getTodayIsoDate());
    setIncludeReplacement(false);
    setReplacementAmountInput(String(entry.amountEgp));
    setReplacementDescription(entry.description);
    setReversalError(null);
  };

  const handleConfirmReversal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingEntry) return;
    setReversalError(null);
    const outcome = onReverseEntry({
      originalEntryId: reversingEntry.id,
      reason: reversalReason.trim(),
      date: reversalDate,
      replacementAmountInput: includeReplacement
        ? replacementAmountInput
        : undefined,
      replacementDescription: includeReplacement
        ? replacementDescription.trim()
        : undefined,
    });
    if (!outcome.ok) {
      setReversalError(outcome.error ?? 'تعذر تنفيذ قيد العكس.');
      return;
    }
    setReversingEntry(null);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الإيرادات والمصروفات والميزانية
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            تسجيل القيود بدقة القرش، الرقابة المزدوجة على المصروفات، ومقارنة الميزانية مقابل الفعلي.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === 'ledger'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              السجل المالي ({building.incomeExpenses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('approvals')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === 'approvals'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              بانتظار الاعتماد ({pendingApprovals.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('budget')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === 'budget'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الميزانية مقابل الفعلي
            </button>
          </div>

          {canManageFinance && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>تسجيل قيد جديد</span>
            </button>
          )}
        </div>
      </div>

      {actionBanner && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{actionBanner}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="font-semibold text-emerald-800 hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {actionError && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {activeTab === 'ledger' && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث بالبيان، البند، المرجع، أو المورد..."
                className="w-full pr-9 pl-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
              {(['الكل', 'مصروف', 'إيراد متنوع'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setFilterType(t)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    filterType === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-4">التاريخ / المرجع</th>
                    <th className="py-3 px-4">النوع والحالة</th>
                    <th className="py-3 px-4">البند والبيان</th>
                    <th className="py-3 px-4">الحساب</th>
                    <th className="py-3 px-4">المبلغ</th>
                    <th className="py-3 px-4">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => {
                    const isReversed = Boolean(item.reversedByEntryId);
                    const isReversal = Boolean(item.isReversal);
                    const isPending = item.status === 'pending_approval';
                    const isRejected = item.status === 'rejected';
                    const isEffectiveOutflow =
                      (item.type === 'مصروف' && !isReversal) ||
                      (item.type === 'إيراد متنوع' && isReversal);
                    return (
                      <tr
                        key={item.id}
                        className={
                          isReversed || isRejected
                            ? 'bg-slate-50/70 text-slate-500'
                            : isPending
                              ? 'bg-amber-50/40 hover:bg-amber-50/70'
                              : 'hover:bg-slate-50'
                        }
                      >
                        <td className="py-3 px-4 font-mono-num text-xs whitespace-nowrap">
                          <div>{item.date}</div>
                          <div className="text-slate-400">{item.reference}</div>
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold space-y-1 whitespace-nowrap">
                          <div
                            className={
                              isReversal
                                ? 'text-indigo-700'
                                : item.type === 'مصروف'
                                  ? 'text-rose-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {isReversal ? `قيد عكسي (${item.type})` : item.type}
                          </div>
                          {isPending && (
                            <div className="text-[11px] text-amber-800 font-semibold">
                              بانتظار الاعتماد (بلا أثر مالي)
                            </div>
                          )}
                          {isRejected && (
                            <div className="text-[11px] text-rose-700 font-semibold">
                              مرفوض (بلا أثر مالي)
                            </div>
                          )}
                          {isReversed && (
                            <div className="text-[11px] text-amber-700 font-medium">
                              معكوس — قيد تاريخي مقفل
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 min-w-[200px]">
                          <div
                            className={`font-medium ${
                              isReversed || isRejected
                                ? 'line-through text-slate-500'
                                : 'text-slate-900'
                            }`}
                          >
                            {item.description}
                          </div>
                          <div className="text-xs text-slate-500">
                            {item.category}
                            {item.supplierName ? ` · ${item.supplierName}` : ''}
                            {item.approvedByRole && !isPending && !isRejected
                              ? ` · معتمد: ${item.approvedByRole}`
                              : ''}
                          </div>
                          {item.rejectionReason && (
                            <div className="text-[11px] text-rose-700 mt-0.5">
                              سبب الرفض ({item.rejectedByRole}): {item.rejectionReason}
                            </div>
                          )}
                          {item.reversalReason && (
                            <div className="text-[11px] text-indigo-700 mt-0.5">
                              سبب العكس: {item.reversalReason}
                            </div>
                          )}
                          {item.overdraftAuthorizedBy && (
                            <div className="text-[11px] text-amber-700 mt-0.5">
                              تفويض سحب بنكي على المكشوف: {item.overdraftAuthorizedBy}
                              {item.overdraftReason ? ` — ${item.overdraftReason}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {building.accountMeta[item.accountId].label}
                        </td>
                        <td
                          className={`py-3 px-4 font-mono-num font-semibold whitespace-nowrap ${
                            isPending || isRejected
                              ? 'text-slate-500'
                              : isEffectiveOutflow
                                ? 'text-rose-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {isPending || isRejected
                            ? ''
                            : isEffectiveOutflow
                              ? '−'
                              : '+'}
                          {formatEgp(item.amountEgp)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            {!canManageFinance ? (
                              <span className="text-[11px] text-slate-400">قراءة فقط</span>
                            ) : isPending ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab('approvals')}
                                className="text-xs font-semibold text-amber-800 hover:underline"
                              >
                                مراجعة الاعتماد
                              </button>
                            ) : !isReversal && !isReversed && !isRejected ? (
                              <button
                                type="button"
                                onClick={() => openReversalModal(item)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:text-amber-950 hover:underline whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>عكس / تسوية</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">مقفل</span>
                            )}
                            {isPresident && !isReversal && onPresidentEditEntry && (
                              <button
                                type="button"
                                onClick={() => openCorrectionModal(item)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>تصحيح برقابة</span>
                              </button>
                            )}
                            {isPresident && onPresidentDeleteEntry && (
                              <button
                                type="button"
                                onClick={() => setDeletingEntry(item)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                        لا توجد إيرادات أو مصروفات مسجلة حتى الآن.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'approvals' && (
        <div className="space-y-4">
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>سياسة الرقابة المزدوجة:</strong> الدور النشط حالياً هو{' '}
              <span className="font-semibold">{activeRole}</span>. حد الاعتماد المزدوج:{' '}
              <span className="font-mono-num font-semibold">
                {formatMinorEgp(
                  building.expenseApprovalPolicy?.dualControlThresholdMinor ?? 500000
                )}
              </span>
              . لا يظهر المصروف المعلق في الأرصدة أو الميزانية إلا بعد اعتماده من دور مخوّل آخر.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {pendingApprovals.map((item) => (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-num font-semibold text-slate-900">
                      {item.reference}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.date}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{building.accountMeta[item.accountId].label}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {item.description}
                  </div>
                  <div className="font-mono-num text-base font-bold text-rose-700">
                    {formatEgp(item.amountEgp)}
                  </div>
                  <div className="text-xs text-slate-600">
                    أُنشئ بواسطة: <strong>{item.createdByRole ?? item.actorRole}</strong>
                    {item.supplierName ? ` · المورد: ${item.supplierName}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canManageFinance ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApprovePending(item.id)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>اعتماد وترحيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingEntry(item);
                          setRejectReason('');
                          setRejectError(null);
                        }}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-slate-200 text-rose-700 text-xs font-semibold rounded-lg hover:bg-rose-50 whitespace-nowrap"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>رفض</span>
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-500">للقراءة والرقابة فقط</span>
                  )}
                </div>
              </div>
            ))}
            {pendingApprovals.length === 0 && (
              <div className="p-10 text-center text-sm text-slate-500">
                لا توجد مصروفات بانتظار الاعتماد حالياً.
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'budget' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-600 font-medium">السنة المالية:</span>
              <input
                type="text"
                value={budgetYear}
                onChange={(e) => setBudgetYear(e.target.value)}
                className="w-24 px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono-num text-sm"
              />
            </div>
            {canManageFinance && (
              <button
                type="button"
                onClick={() => openBudgetModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة بند ميزانية</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">الميزانية المخططة</div>
              <div className="font-mono-num text-base sm:text-lg font-semibold text-slate-900 mt-1 truncate">
                {formatMinorEgp(budgetSummary.totalPlannedMinor)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">الفعلي المرحّل</div>
              <div className="font-mono-num text-base sm:text-lg font-semibold text-teal-800 mt-1 truncate">
                {formatMinorEgp(budgetSummary.totalActualMinor)}
              </div>
            </div>
            <div className="bg-white border border-emerald-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-emerald-700">إجمالي الوفر</div>
              <div className="font-mono-num text-base sm:text-lg font-semibold text-emerald-700 mt-1 truncate">
                {formatMinorEgp(budgetSummary.totalSavingsMinor)}
              </div>
            </div>
            <div className="bg-white border border-rose-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-rose-700">إجمالي التجاوز</div>
              <div className="font-mono-num text-base sm:text-lg font-semibold text-rose-700 mt-1 truncate">
                {formatMinorEgp(budgetSummary.totalOverrunMinor)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">صافي الانحراف</div>
              <div
                className={`font-mono-num text-base sm:text-lg font-semibold mt-1 truncate ${
                  budgetSummary.totalVarianceMinor < 0
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {formatMinorEgp(budgetSummary.totalVarianceMinor)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">نسبة التنفيذ</div>
              <div className="font-mono-num text-base sm:text-lg font-semibold text-slate-900 mt-1">
                {budgetSummary.utilizationPct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                {budgetSummary.overrunCount} تجاوز · {budgetSummary.warningCount} تحذير
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-4">البند</th>
                    <th className="py-3 px-4">المخطط</th>
                    <th className="py-3 px-4">الفعلي المرحّل</th>
                    <th className="py-3 px-4">الانحراف (المتبقي)</th>
                    <th className="py-3 px-4">التنفيذ</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {budgetSummary.rows.map((row) => {
                    const existingLine = (building.budgetLines ?? []).find(
                      (b) => b.id === row.budgetLineId
                    );
                    const isAlertRow =
                      row.status === 'overrun' || row.status === 'unbudgeted';
                    return (
                      <tr
                        key={row.category}
                        className={
                          isAlertRow
                            ? 'bg-rose-50/50 hover:bg-rose-50/80'
                            : 'hover:bg-slate-50'
                        }
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {row.category}
                          </div>
                          {row.notes && (
                            <div className="text-xs text-slate-500">{row.notes}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono-num whitespace-nowrap">
                          {formatMinorEgp(row.plannedMinor)}
                        </td>
                        <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                          {formatMinorEgp(row.actualMinor)}
                        </td>
                        <td
                          className={`py-3 px-4 font-mono-num font-semibold whitespace-nowrap ${
                            row.varianceMinor < 0
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {formatMinorEgp(row.varianceMinor)}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs whitespace-nowrap">
                          {row.utilizationPct.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              row.status === 'overrun' || row.status === 'unbudgeted'
                                ? 'text-rose-700'
                                : row.status === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {row.status === 'overrun'
                              ? 'تجاوز الميزانية'
                              : row.status === 'unbudgeted'
                                ? 'مصروف بدون بند ميزانية'
                                : row.status === 'warning'
                                  ? 'اقتراب من الحد (≥85%)'
                                  : 'ضمن الميزانية'}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {!canManageFinance ? (
                            <span className="text-[11px] text-slate-400">قراءة فقط</span>
                          ) : existingLine ? (
                            <div className="flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => openBudgetModal(existingLine)}
                                className="text-teal-700 font-medium hover:underline"
                              >
                                تعديل
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const out = onDeleteBudgetLine(existingLine.id);
                                  if (!out.ok) setActionError(out.error ?? 'تعذر الحذف.');
                                }}
                                className="text-rose-700 hover:text-rose-900"
                                title="حذف بند الميزانية"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBudgetId(undefined);
                                setBudgetCategory(row.category);
                                setBudgetPlannedInput(String(row.actualEgp));
                                setBudgetNotes('');
                                setBudgetError(null);
                                setBudgetModalOpen(true);
                              }}
                              className="text-xs font-medium text-teal-700 hover:underline"
                            >
                              تخصيص ميزانية
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {budgetSummary.rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500 text-sm">
                        لا توجد بنود ميزانية أو مصروفات مرحّلة للسنة المالية {budgetYear}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add Entry Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                تسجيل إيراد أو مصروف جديد
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                أي تصحيح أو حذف لاحق يتم عبر رئيس اتحاد الملاك تحت رقابة أمين الصندوق وعضو مجلس الإدارة.
              </p>
            </div>

            {formError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {formError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">النوع</span>
                  <select
                    value={type}
                    onChange={(e) =>
                      setType(e.target.value as ExpenseIncomeEntry['type'])
                    }
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="مصروف">مصروف</option>
                    <option value="إيراد متنوع">إيراد متنوع</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الحساب</span>
                  <select
                    value={accountId}
                    onChange={(e) =>
                      setAccountId(e.target.value as FinancialAccountId)
                    }
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="cash">الصندوق النقدي</option>
                    <option value="bank">الحساب البنكي الجاري</option>
                    <option value="reserve">حساب الاحتياطي</option>
                  </select>
                </label>
              </div>

              <div className="px-3 py-2 bg-slate-50 rounded-lg flex items-center justify-between text-xs">
                <span className="text-slate-600">الرصيد المتاح بالحساب المختار</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMinorEgp(currentAccountBalanceMinor)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">البند</span>
                  <input
                    type="text"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">التاريخ</span>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-slate-600">البيان</span>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">المبلغ (ج.م)</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">المورد (اختياري)</span>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
              </div>

              {willQueueForApproval && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                  سيدخل هذا المصروف قائمة <strong>بانتظار الاعتماد</strong> (الرقابة المزدوجة) دون خصم من الرصيد حتى يتم اعتماده من دور مخوّل آخر.
                </div>
              )}

              {showBankOverdraftAuth && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 space-y-2">
                  <div className="text-xs font-semibold text-amber-950">
                    تحذير سحب بنكي على المكشوف (يتطلب تفويضاً وسبباً موثقاً)
                  </div>
                  <label className="flex items-center gap-2 text-xs text-amber-900">
                    <input
                      type="checkbox"
                      checked={authorizeBankOverdraft}
                      onChange={(e) => setAuthorizeBankOverdraft(e.target.checked)}
                    />
                    <span>أقر بتفويض السحب على المكشوف بصفتي: {activeRole}</span>
                  </label>
                  <input
                    type="text"
                    value={overdraftReason}
                    onChange={(e) => setOverdraftReason(e.target.value)}
                    placeholder="اكتب سبب السحب على المكشوف (إلزامي)..."
                    className="w-full px-3 py-2 bg-white border border-amber-300 rounded-md text-xs"
                  />
                </div>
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
                {willQueueForApproval ? 'إرسال للاعتماد' : 'ترحيل القيد'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* President Correction Modal (Under Treasurer & Board Oversight) */}
      {correctingEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveCorrection}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                تصحيح بيانات الحركة ({correctingEntry.reference})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                سيتم توثيق الحالة قبل وبعد التصحيح وإرسالها لرقابة أمين الصندوق وعضو مجلس الإدارة.
              </p>
            </div>
            {corrError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {corrError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">البند</span>
                  <input
                    type="text"
                    required
                    value={corrCategory}
                    onChange={(e) => setCorrCategory(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الحساب</span>
                  <select
                    value={corrAccountId}
                    onChange={(e) => setCorrAccountId(e.target.value as FinancialAccountId)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="cash">الصندوق النقدي</option>
                    <option value="bank">الحساب البنكي الجاري</option>
                    <option value="reserve">حساب الاحتياطي</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-slate-600">البيان</span>
                <input
                  type="text"
                  required
                  value={corrDescription}
                  onChange={(e) => setCorrDescription(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">المبلغ (ج.م)</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={corrAmount}
                    onChange={(e) => setCorrAmount(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">التاريخ</span>
                  <input
                    type="date"
                    required
                    value={corrDate}
                    onChange={(e) => setCorrDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-slate-600">المورد (اختياري)</span>
                <input
                  type="text"
                  value={corrSupplier}
                  onChange={(e) => setCorrSupplier(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                  <span>سبب التصحيح (للرقابة) *</span>
                </span>
                <input
                  type="text"
                  required
                  value={corrReason}
                  onChange={(e) => setCorrReason(e.target.value)}
                  placeholder="مثال: تصحيح رقم الفاتورة بعد المطابقة"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                />
              </label>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCorrectingEntry(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800"
              >
                حفظ التصحيح تحت الرقابة
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingEntry && onPresidentDeleteEntry && (
        <PresidentReasonModal
          title={`حذف الحركة (${deletingEntry.reference})`}
          description={`سيتم حذف الحركة "${deletingEntry.description}" بقيمة ${formatEgp(deletingEntry.amountEgp)} وتحديث رصيد الحساب مع توثيق النسخة الأصلية لرقابة أمين الصندوق وعضو مجلس الإدارة.`}
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingEntry(null)}
          onConfirm={(reason) => {
            const res = onPresidentDeleteEntry(deletingEntry.id, reason);
            if (!res.ok) return res.error ?? 'تعذر الحذف.';
            setActionBanner(`تم حذف الحركة ${deletingEntry.reference} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingEntry(null);
            return null;
          }}
        />
      )}

      {/* Reversal / Adjustment Modal (DEF-ACC-007) */}
      {reversingEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleConfirmReversal}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <div>
              {!isLiveMode && (
                <div className="text-[11px] font-semibold text-amber-800">
                  DEMO / NON-PRODUCTION REVERSAL WORKFLOW
                </div>
              )}
              <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                عكس / تسوية قيد مرحّل ({reversingEntry.reference})
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                سيبقى القيد الأصلي ({formatEgp(reversingEntry.amountEgp)}) محفوظاً في السجل، وسيتم إنشاء قيد عكسي مقابل له.
              </p>
            </div>

            {reversalError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {reversalError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">سبب العكس / التسوية (إلزامي)</span>
                <input
                  type="text"
                  required
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="مثال: تصحيح مبلغ فاتورة الصيانة بعد المراجعة"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-600">تاريخ قيد العكس</span>
                <input
                  type="date"
                  required
                  value={reversalDate}
                  onChange={(e) => setReversalDate(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={includeReplacement}
                  onChange={(e) => setIncludeReplacement(e.target.checked)}
                />
                <span>إصدار قيد بديل مصحح بنفس العملية (تسوية)</span>
              </label>

              {includeReplacement && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-slate-600">المبلغ المصحح الجديد (ج.م)</span>
                    <input
                      type="number"
                      step="0.01"
                      value={replacementAmountInput}
                      onChange={(e) => setReplacementAmountInput(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-mono-num"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600">البيان البديل</span>
                    <input
                      type="text"
                      value={replacementDescription}
                      onChange={(e) => setReplacementDescription(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReversingEntry(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-amber-700 text-white rounded-lg text-sm font-medium hover:bg-amber-800"
              >
                تنفيذ العكس
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Pending Expense Modal (EXP-002) */}
      {rejectingEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleConfirmRejectPending}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                رفض مصروف معلق ({rejectingEntry.reference})
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                {rejectingEntry.description} · {formatEgp(rejectingEntry.amountEgp)}
              </p>
            </div>
            {rejectError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {rejectError}
              </div>
            )}
            <label className="block space-y-1 text-xs">
              <span className="text-slate-600">سبب الرفض (إلزامي — 5 أحرف على الأقل)</span>
              <input
                type="text"
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="مثال: يتطلب عرض سعر إضافي قبل الاعتماد"
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingEntry(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-rose-700 text-white rounded-lg text-sm font-medium hover:bg-rose-800"
              >
                تأكيد الرفض
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add/Edit Budget Line Modal (BUD-001) */}
      {budgetModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveBudgetLine}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editingBudgetId ? 'تعديل بند ميزانية' : 'إضافة بند ميزانية جديد'} ({budgetYear})
            </h2>
            {budgetError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {budgetError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">فئة المصروف</span>
                <input
                  type="text"
                  required
                  value={budgetCategory}
                  onChange={(e) => setBudgetCategory(e.target.value)}
                  placeholder="مثال: صيانة مصاعد"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">المبلغ المخطط السنوي (ج.م)</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={budgetPlannedInput}
                  onChange={(e) => setBudgetPlannedInput(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">ملاحظات (اختياري)</span>
                <input
                  type="text"
                  value={budgetNotes}
                  onChange={(e) => setBudgetNotes(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBudgetModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                حفظ البند
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const PaymentsScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  allowedUnitIds?: string[];
  currentActorUid?: string;
  currentActorName?: string;
  currentActorOwnerId?: string;
  onApproveSubmissionDemo: (submissionId: string) => ActionOutcome;
  onRejectSubmissionDemo: (submissionId: string, reason: string) => void;
  onReverseReceipt: (payload: {
    receiptId: string;
    reason: string;
    date?: string;
  }) => ActionOutcome;
  onPresidentDeleteSubmission?: (submissionId: string, reason: string) => ActionOutcome;
  onPresidentDeleteReceipt?: (receiptId: string, reason: string) => ActionOutcome;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  allowedUnitIds,
  currentActorUid,
  currentActorOwnerId,
  onApproveSubmissionDemo,
  onRejectSubmissionDemo,
  onReverseReceipt,
  onPresidentDeleteSubmission,
  onPresidentDeleteReceipt,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const canApproveOrReverse =
    activeRole === 'رئيس اتحاد الملاك' || activeRole === 'أمين الصندوق';
  const isResidentScoped = activeRole === 'مالك وحدة' || activeRole === 'مستأجر';

  const visibleSubmissions = isResidentScoped
    ? building.paymentSubmissions.filter((s) => (allowedUnitIds ?? []).includes(s.unitId))
    : building.paymentSubmissions;

  const visibleReceipts = isResidentScoped
    ? building.receipts.filter((r) => (allowedUnitIds ?? []).includes(r.unitId))
    : building.receipts;

  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [tab, setTab] = useState<'submissions' | 'receipts'>(
    isResidentScoped ? 'receipts' : 'submissions'
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [reversingReceipt, setReversingReceipt] = useState<Receipt | null>(null);
  const [receiptReversalReason, setReceiptReversalReason] = useState('');
  const [receiptReversalDate, setReceiptReversalDate] = useState(
    getTodayIsoDate()
  );
  const [receiptReversalError, setReceiptReversalError] = useState<string | null>(
    null
  );
  const [rejectingSubmission, setRejectingSubmission] =
    useState<PaymentSubmission | null>(null);
  const [subRejectReason, setSubRejectReason] = useState('');
  const [subRejectError, setSubRejectError] = useState<string | null>(null);
  const [deletingSubmission, setDeletingSubmission] = useState<PaymentSubmission | null>(null);
  const [deletingReceipt, setDeletingReceipt] = useState<Receipt | null>(null);

  const pendingCount = visibleSubmissions.filter(
    (s) => s.status === 'قيد المراجعة' || s.status === 'بانتظار الاعتماد الثاني'
  ).length;

  const dualControlPolicy = building.expenseApprovalPolicy ?? {
    enabled: true,
    dualControlThresholdMinor: 500000,
  };

  const currentYear = getTodayIsoDate().slice(0, 4);
  const nextReceiptPreview = `${building.receiptPrefix}-${currentYear}-${String(
    (building.receiptSequences[currentYear] ?? 0) + 1
  ).padStart(building.receiptSeqPad, '0')}`;

  const handleApprove = (submissionId: string) => {
    setActionError(null);
    const outcome = onApproveSubmissionDemo(submissionId);
    if (!outcome.ok) {
      setActionError(outcome.error ?? 'تعذر اعتماد طلب السداد.');
      return;
    }
    setActionBanner(
      outcome.message ?? 'تم اعتماد طلب السداد وإصدار الإيصال المتسلسل بنجاح.'
    );
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الإيصالات وطلبات السداد
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            {isResidentScoped
              ? 'عرض طلبات السداد والإيصالات المعتمدة الخاصة بوحداتك فقط (للقراءة والطباعة).'
              : `مراجعة طلبات السداد وإصدار الإيصالات بتسلسل متصل غير قابل لإعادة الاستخدام · الرقم التالي المتوقع: ${nextReceiptPreview}`}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setTab('submissions')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === 'submissions'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            طلبات السداد ({pendingCount} قيد المراجعة)
          </button>
          <button
            type="button"
            onClick={() => setTab('receipts')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === 'receipts'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            الإيصالات الصادرة ({visibleReceipts.length})
          </button>
        </div>
      </div>

      {actionBanner && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{actionBanner}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="font-semibold text-emerald-800 hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {actionError && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-900">
          {actionError}
        </div>
      )}

      {tab === 'submissions' ? (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {visibleSubmissions.map((sub) => {
            const unit = building.units.find((u) => u.id === sub.unitId);
            const owner = building.people.find((p) => p.id === sub.ownerId);
            const isSelfSubmitted =
              Boolean(
                sub.submittedByUid &&
                  currentActorUid &&
                  sub.submittedByUid === currentActorUid
              ) ||
              Boolean(sub.submittedByRole && sub.submittedByRole === activeRole) ||
              Boolean(currentActorOwnerId && sub.ownerId === currentActorOwnerId);
            const subAmountMinor =
              sub.amountMinor !== undefined ? sub.amountMinor : Math.round(sub.amountEgp * 100);
            const needsDualControl =
              Boolean(dualControlPolicy.enabled) &&
              subAmountMinor > (dualControlPolicy.dualControlThresholdMinor ?? 500000);
            const isAwaitingSecond = sub.status === 'بانتظار الاعتماد الثاني';
            const isSameFirstApprover =
              isAwaitingSecond &&
              (Boolean(sub.firstApprovedByRole && sub.firstApprovedByRole === activeRole) ||
                Boolean(
                  sub.firstApprovedByUid &&
                    currentActorUid &&
                    sub.firstApprovedByUid === currentActorUid
                ));
            const isActionablePending =
              sub.status === 'قيد المراجعة' || isAwaitingSecond;
            return (
              <div
                key={sub.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-num font-semibold text-slate-900">
                      وحدة {unit?.code ?? sub.unitId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{owner?.name ?? '—'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{sub.referenceNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sub.method}</span>
                  </div>
                  <div className="font-mono-num text-lg font-semibold text-slate-900">
                    {formatEgp(sub.amountEgp)}
                  </div>
                  <div className="text-xs text-slate-600">
                    الفترة: {sub.period} {sub.notes ? `· ${sub.notes}` : ''}
                  </div>
                  {needsDualControl && isActionablePending && (
                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-indigo-50 border border-indigo-200 rounded text-[11px] font-semibold text-indigo-900">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                      <span>
                        {isAwaitingSecond
                          ? `رقابة مزدوجة (1/2 مكتمل بواسطة ${sub.firstApprovedByRole ?? sub.firstApprovedByName ?? 'مسؤول مالي'}) — بانتظار الاعتماد النهائي`
                          : `يتطلب اعتمادين مزدوجين (تجاوز الحد ${formatMinorEgp(dualControlPolicy.dualControlThresholdMinor ?? 500000, building.currency)})`}
                      </span>
                    </div>
                  )}
                  {sub.reopenedFromReversalId && sub.status === 'قيد المراجعة' && (
                    <div className="inline-block px-2 py-0.5 bg-amber-50 border border-amber-200 rounded text-[11px] font-semibold text-amber-800">
                      أُعيد فتحه بعد عكس الإيصال — بانتظار المراجعة مجدداً
                    </div>
                  )}
                  {sub.rejectionReason && (
                    <div className="text-xs text-rose-700">
                      سبب الرفض: {sub.rejectionReason}
                    </div>
                  )}
                  {canApproveOrReverse && isActionablePending && isSelfSubmitted && (
                    <div className="text-[11px] text-amber-800 font-semibold">
                      لا يمكن اعتماد طلب رفعته بنفسك (فصل المهام — يتطلب اعتماد مسؤول آخر).
                    </div>
                  )}
                  {canApproveOrReverse && isAwaitingSecond && isSameFirstApprover && (
                    <div className="text-[11px] text-amber-800 font-semibold">
                      تم تسجيل الاعتماد الأول بدورك ({sub.firstApprovedByRole}) — يلزم الاعتماد النهائي من{' '}
                      {activeRole === 'رئيس اتحاد الملاك' ? 'أمين الصندوق' : 'رئيس اتحاد الملاك'}.
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isActionablePending ? (
                    canApproveOrReverse ? (
                      <>
                        <button
                          type="button"
                          disabled={isSelfSubmitted || isSameFirstApprover}
                          onClick={() => handleApprove(sub.id)}
                          title={
                            isSelfSubmitted
                              ? 'لا يمكن اعتماد طلب رفعته بنفسك (فصل المهام)'
                              : isSameFirstApprover
                                ? 'الرقابة المزدوجة تتطلب اعتماد المسؤول المالي الآخر'
                                : undefined
                          }
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {isAwaitingSecond
                              ? 'الاعتماد النهائي وإصدار الإيصال (2/2)'
                              : needsDualControl
                                ? 'اعتماد مبدئي (1/2)'
                                : 'اعتماد وإصدار إيصال'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingSubmission(sub);
                            setSubRejectReason('مراجعة المرجع البنكي غير مطابقة');
                            setSubRejectError(null);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-slate-200 text-rose-700 text-xs font-semibold rounded-lg hover:bg-rose-50 whitespace-nowrap"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>رفض</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-semibold text-amber-700">
                        {isAwaitingSecond
                          ? 'بانتظار الاعتماد المالي الثاني (للقراءة فقط)'
                          : 'قيد مراجعة أمين الصندوق (للقراءة فقط)'}
                      </span>
                    )
                  ) : (
                    <span
                      className={`text-xs font-semibold ${
                        sub.status === 'معتمد'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {sub.status}
                    </span>
                  )}
                  {isPresident && onPresidentDeleteSubmission && (
                    <button
                      type="button"
                      onClick={() => setDeletingSubmission(sub)}
                      className="inline-flex items-center gap-1 px-2.5 py-2 border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold rounded-lg hover:bg-rose-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {visibleSubmissions.length === 0 && (
            <div className="p-10 text-center text-sm text-slate-500">
              لا توجد طلبات سداد مرسلة حتى الآن.
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4">رقم الإيصال</th>
                  <th className="py-3 px-4">التاريخ</th>
                  <th className="py-3 px-4">الوحدة / المالك</th>
                  <th className="py-3 px-4">الطريقة / الحساب</th>
                  <th className="py-3 px-4">المبلغ</th>
                  <th className="py-3 px-4">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...visibleReceipts].reverse().map((r) => {
                  const unit = building.units.find((u) => u.id === r.unitId);
                  const owner = building.people.find((p) => p.id === r.ownerId);
                  const isReversed = Boolean(r.reversedByReceiptId);
                  const isReversal = Boolean(r.isReversal);
                  const originalReceipt = r.reversesReceiptId
                    ? building.receipts.find((x) => x.id === r.reversesReceiptId)
                    : null;
                  const reversalReceipt = r.reversedByReceiptId
                    ? building.receipts.find((x) => x.id === r.reversedByReceiptId)
                    : null;
                  return (
                    <tr
                      key={r.id}
                      className={
                        isReversed
                          ? 'bg-slate-50/80 text-slate-500'
                          : isReversal
                            ? 'bg-rose-50/40'
                            : 'hover:bg-slate-50'
                      }
                    >
                      <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        <div>{r.receiptNumber}</div>
                        {isReversal && (
                          <div className="text-[11px] text-rose-700 font-medium">
                            إيصال عكسي
                            {originalReceipt
                              ? ` (يعكس ${originalReceipt.receiptNumber})`
                              : ''}
                          </div>
                        )}
                        {isReversed && (
                          <div className="text-[11px] text-amber-700 font-medium">
                            معكوس — مقفل
                            {reversalReceipt
                              ? ` (بواسطة ${reversalReceipt.receiptNumber})`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {r.issuedAt}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono-num font-semibold">
                          {unit?.code ?? r.unitId}
                        </span>{' '}
                        {activeRole !== 'مستأجر' ? `· ${owner?.name ?? '—'}` : ''}
                        {r.reversalReason && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            السبب: {r.reversalReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {r.method}
                        {!isResidentScoped
                          ? ` · ${building.accountMeta[r.accountId].label}`
                          : ''}
                      </td>
                      <td
                        className={`py-3 px-4 font-mono-num font-semibold whitespace-nowrap ${
                          isReversal ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {isReversal ? '−' : '+'}
                        {formatEgp(r.amountEgp)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setPreviewReceipt(r)}
                            className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                          >
                            عرض الإيصال
                          </button>
                          {canApproveOrReverse && !isReversal && !isReversed && (
                            <button
                              type="button"
                              onClick={() => {
                                setReversingReceipt(r);
                                setReceiptReversalReason('');
                                setReceiptReversalDate(getTodayIsoDate());
                                setReceiptReversalError(null);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:underline whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>عكس إيصال</span>
                            </button>
                          )}
                          {isPresident && onPresidentDeleteReceipt && (
                            <button
                              type="button"
                              onClick={() => setDeletingReceipt(r)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {visibleReceipts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                      لم تصدر أي إيصالات سداد بعد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {rejectingSubmission && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (subRejectReason.trim().length < 3) {
                setSubRejectError('يرجى كتابة سبب واضح للرفض (3 أحرف على الأقل).');
                return;
              }
              onRejectSubmissionDemo(rejectingSubmission.id, subRejectReason.trim());
              setRejectingSubmission(null);
              setActionBanner('تم رفض طلب السداد وإبلاغ مقدّم الطلب بالسبب.');
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              رفض طلب السداد ({rejectingSubmission.referenceNumber})
            </h2>
            {subRejectError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {subRejectError}
              </div>
            )}
            <label className="block space-y-1 text-xs">
              <span className="text-slate-600">سبب الرفض *</span>
              <input
                type="text"
                value={subRejectReason}
                onChange={(e) => {
                  setSubRejectReason(e.target.value);
                  setSubRejectError(null);
                }}
                placeholder="مثال: رقم المرجع البنكي غير مطابق لكشف الحساب"
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingSubmission(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-rose-700 text-white rounded-lg text-sm font-medium hover:bg-rose-800"
              >
                تأكيد الرفض
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingSubmission && onPresidentDeleteSubmission && (
        <PresidentReasonModal
          title={`حذف طلب السداد (${deletingSubmission.referenceNumber})`}
          description="سيتم حذف طلب السداد وتوثيق النسخة الأصلية في سجل رقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingSubmission(null)}
          onConfirm={(reason) => {
            const res = onPresidentDeleteSubmission(deletingSubmission.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف طلب السداد.';
            setActionBanner('تم حذف طلب السداد وتسجيل الإجراء في سجل الرقابة.');
            setDeletingSubmission(null);
            return null;
          }}
        />
      )}

      {deletingReceipt && onPresidentDeleteReceipt && (
        <PresidentReasonModal
          title={`حذف الإيصال (${deletingReceipt.receiptNumber})`}
          description={`سيتم حذف الإيصال بقيمة ${formatEgp(deletingReceipt.amountEgp)} وإعادة احتساب رصيد الوحدة والحساب المالي مع توثيق النسخة الأصلية لرقابة أمين الصندوق وعضو مجلس الإدارة.`}
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingReceipt(null)}
          onConfirm={(reason) => {
            const res = onPresidentDeleteReceipt(deletingReceipt.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف الإيصال.';
            setActionBanner(`تم حذف الإيصال ${deletingReceipt.receiptNumber} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingReceipt(null);
            return null;
          }}
        />
      )}

      {reversingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              setReceiptReversalError(null);
              if (receiptReversalReason.trim().length < 5) {
                setReceiptReversalError('يرجى كتابة سبب العكس (5 أحرف على الأقل).');
                return;
              }
              const out = onReverseReceipt({
                receiptId: reversingReceipt.id,
                reason: receiptReversalReason.trim(),
                date: receiptReversalDate,
              });
              if (!out.ok) {
                setReceiptReversalError(out.error ?? 'تعذر عكس الإيصال.');
                return;
              }
              setReversingReceipt(null);
              setActionBanner(
                'تم عكس الإيصال وإعادة فتح طلب السداد المرتبط (إن وجد) للمراجعة من جديد.'
              );
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <div>
              {!isLiveMode && (
                <div className="text-[11px] font-semibold text-amber-800">
                  DEMO / NON-PRODUCTION RECEIPT REVERSAL
                </div>
              )}
              <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                عكس إيصال سداد ({reversingReceipt.receiptNumber})
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                سيبقى الإيصال الأصلي ({formatEgp(reversingReceipt.amountEgp)}) محفوظاً دون إعادة استخدام رقمه التسلسلي، وسيتم إعادة فتح المطالبات وطلب السداد المرتبط.
              </p>
            </div>
            {receiptReversalError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {receiptReversalError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">سبب العكس (إلزامي — 5 أحرف على الأقل)</span>
                <input
                  type="text"
                  value={receiptReversalReason}
                  onChange={(e) => setReceiptReversalReason(e.target.value)}
                  placeholder="مثال: تحويل بنكي مرتجع أو تكرار إدخال إيصال"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">تاريخ العكس</span>
                <input
                  type="date"
                  value={receiptReversalDate}
                  onChange={(e) => setReceiptReversalDate(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReversingReceipt(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-amber-700 text-white rounded-lg text-sm font-medium hover:bg-amber-800"
              >
                تأكيد عكس الإيصال
              </button>
            </div>
          </form>
        </div>
      )}

      {previewReceipt && (
        <div className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <div className="print-modal-content bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                {!isLiveMode && (
                  <div className="text-[11px] font-semibold text-amber-800">
                    DEMO / NON-PRODUCTION RECEIPT PREVIEW
                  </div>
                )}
                <h2 className="font-display text-lg font-bold text-slate-900 mt-1">
                  إيصال استلام نقدية / سداد اشتراك
                </h2>
              </div>
              <span className="font-mono-num text-xs font-semibold text-slate-700">
                {previewReceipt.receiptNumber}
              </span>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500">العقار</dt>
                <dd className="font-medium text-slate-900 text-left">{building.name}</dd>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500">الوحدة</dt>
                <dd className="font-mono-num font-semibold">
                  {building.units.find((u) => u.id === previewReceipt.unitId)?.code}
                </dd>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500">المالك</dt>
                <dd className="text-left">
                  {building.people.find((p) => p.id === previewReceipt.ownerId)?.name}
                </dd>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500">تاريخ الإصدار</dt>
                <dd className="font-mono-num">{previewReceipt.issuedAt}</dd>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500">الفترة المغطاة</dt>
                <dd className="font-mono-num">{previewReceipt.period}</dd>
              </div>
              <div className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500">وسيلة السداد</dt>
                <dd>{previewReceipt.method}</dd>
              </div>
              <div className="py-2 flex justify-between gap-2 font-bold text-base">
                <dt className="text-slate-700">المبلغ المستلم</dt>
                <dd className="font-mono-num text-teal-800">
                  {formatEgp(previewReceipt.amountEgp)}
                </dd>
              </div>
            </dl>

            <div className="no-print flex flex-wrap items-center justify-end gap-2 pt-2">
              {(() => {
                const u = building.units.find((x) => x.id === previewReceipt.unitId);
                const p = building.people.find((x) => x.id === previewReceipt.ownerId);
                const msg = buildReceiptWhatsAppMessage({
                  buildingName: building.name,
                  receiptNumber: previewReceipt.receiptNumber,
                  unitNumber: u?.code ?? previewReceipt.unitId,
                  payerName: p?.name ?? 'مالك الوحدة',
                  amount: previewReceipt.amountEgp,
                  currency: getCurrencySymbol(building.currency),
                  paymentDate: previewReceipt.issuedAt,
                  paymentMethodLabel: previewReceipt.method,
                });
                return (
                  <a
                    href={buildWhatsAppShareUrl(msg, p?.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-600 bg-emerald-50 rounded-lg text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>مشاركة واتساب</span>
                  </a>
                );
              })()}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
