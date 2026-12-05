import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  XCircle,
} from 'lucide-react';
import type {
  AllocationMethod,
  BuildingData,
  ChargeItem,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  Receipt,
} from '../types';
import type { ActionOutcome } from '../App';
import { generateAssessmentRunId } from '../utils/accountingEngine';
import {
  allocationMethodLabel,
  computeAccountDetails,
  evaluateAllocation,
  formatEgp,
  formatMinorEgp,
  getTodayIsoDate,
  minorToEgp,
  parseEgpToMinor,
} from '../utils/calculations';

export const AssessmentsScreen: React.FC<{
  building: BuildingData;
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
}> = ({ building, onCreateAssessmentRun, onSaveCustomDraft }) => {
  const today = getTodayIsoDate();
  const [title, setTitle] = useState('مطالبة صيانة إضافية — ديسمبر 2026');
  const [category, setCategory] = useState<ChargeItem['category']>('صيانة مصاعد');
  const [period, setPeriod] = useState(today.slice(0, 7));
  const [issueDate, setIssueDate] = useState(today);
  const [method, setMethod] = useState<AllocationMethod>(
    building.defaultAllocationMethod
  );
  const [totalAmountInput, setTotalAmountInput] = useState<string>('18000');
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
      title: title.trim() || 'مطالبة مالية تجريبية',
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
      `تم تسجيل المطالبة (${assessmentRunId}) "${title.trim()}" بإجمالي ${formatEgp(totalAllocatedEgp)} على ${evaluation.nonZeroRows.length} وحدة (في الذاكرة المحلية — DEMO فقط).`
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
      `تم حفظ مسودة التوزيع المخصص "${title.trim()}" محلياً في الذاكرة (لم يتم ترحيل أي مطالبات للوحدات).`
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            محرك توزيع المطالبات والرسوم
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            توزيع الرسوم الشهرية والطارئة بدقة القرش (وحدات فرعية صحيحة) مع التحقق الإلزامي ومعرّف تشغيلي فريد لمنع التكرار (DEMO).
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-mono-num">
            Run ID: {assessmentRunId}
          </span>
          <button
            type="button"
            onClick={handleStartNewRun}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 bg-white rounded-lg text-slate-700 hover:bg-slate-50 font-medium"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>بدء مطالبة جديدة</span>
          </button>
        </div>
      </div>

      {appliedBanner && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-center justify-between gap-3">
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
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            إعدادات المطالبة
          </h2>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-600">عنوان المطالبة</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-slate-600">البند</span>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as ChargeItem['category'])
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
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
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-slate-600">تاريخ الإصدار / الاستحقاق</span>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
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
                    className={`px-3 py-2 text-right rounded-lg border text-xs font-medium transition-colors ${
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
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num font-semibold"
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
                ? `تم تطبيق المطالبة (${assessmentRunId})`
                : `تطبيق المطالبة تجريبياً (${formatMinorEgp(evaluation.totalAllocatedMinor)})`}
            </button>

            {method === 'custom' && (
              <button
                type="button"
                disabled={!evaluation.canSaveDraft}
                onClick={handleSaveDraft}
                className="w-full py-2 px-4 border border-slate-300 bg-white text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ التوزيع المخصص كمسودة تجريبية (بدون ترحيل)</span>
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
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                معاينة التوزيع على الوحدات
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {allocationMethodLabel(method)} · الإجمالي المطابق:{' '}
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMinorEgp(evaluation.totalAllocatedMinor)}
                </span>{' '}
                · وحدات محمّلة بمبلغ &gt; 0: {evaluation.nonZeroRows.length}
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
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                      {row.unitCode}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{row.ownerName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 font-mono-num">
                      {row.weightLabel}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                      {row.sharePct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-teal-800">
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
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export const IncomeExpensesScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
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
}> = ({ building, activeRole, onAddEntry, onReverseEntry }) => {
  const [filterType, setFilterType] = useState<'الكل' | 'مصروف' | 'إيراد متنوع'>(
    'الكل'
  );
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [type, setType] = useState<ExpenseIncomeEntry['type']>('مصروف');
  const [category, setCategory] = useState('صيانة عامة');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState<string>('1200');
  const [entryDate, setEntryDate] = useState<string>(getTodayIsoDate());
  const [accountId, setAccountId] = useState<FinancialAccountId>('cash');
  const [supplierName, setSupplierName] = useState('');
  const [authorizeBankOverdraft, setAuthorizeBankOverdraft] = useState(false);
  const [overdraftReason, setOverdraftReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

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

  const openAddModal = () => {
    setType('مصروف');
    setCategory('صيانة عامة');
    setDescription('');
    setAmountInput('1200');
    setEntryDate(getTodayIsoDate());
    setAccountId('cash');
    setSupplierName('');
    setAuthorizeBankOverdraft(false);
    setOverdraftReason('');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الإيرادات المتنوعة والمصروفات
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            تسجيل القيود بدقة القرش ومنع التعديل المباشر بعد الترحيل — يتم التصحيح حصراً عبر قيد عكسي / تسوية تجريبية موثقة (DEMO).
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>تسجيل قيد جديد</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالبيان، البند، المرجع، أو المورد..."
            className="w-full pr-9 pl-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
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
                <th className="py-3 px-4">إجراء (غير قابل للتعديل)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => {
                const isReversed = Boolean(item.reversedByEntryId);
                const isReversal = Boolean(item.isReversal);
                const isEffectiveOutflow =
                  (item.type === 'مصروف' && !isReversal) ||
                  (item.type === 'إيراد متنوع' && isReversal);
                return (
                  <tr
                    key={item.id}
                    className={
                      isReversed
                        ? 'bg-slate-50/70 text-slate-500'
                        : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-3 px-4 font-mono-num text-xs">
                      <div>{item.date}</div>
                      <div className="text-slate-400">{item.reference}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold space-y-1">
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
                      {isReversed && (
                        <div className="text-[11px] text-amber-700 font-medium">
                          معكوس — قيد تاريخي مقفل
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-medium ${
                          isReversed
                            ? 'line-through text-slate-500'
                            : 'text-slate-900'
                        }`}
                      >
                        {item.description}
                      </div>
                      <div className="text-xs text-slate-500">
                        {item.category}
                        {item.supplierName ? ` · ${item.supplierName}` : ''}
                      </div>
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
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {building.accountMeta[item.accountId].label}
                    </td>
                    <td
                      className={`py-3 px-4 font-mono-num font-semibold ${
                        isEffectiveOutflow ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {isEffectiveOutflow ? '−' : '+'}
                      {formatEgp(item.amountEgp)}
                    </td>
                    <td className="py-3 px-4">
                      {!isReversal && !isReversed ? (
                        <button
                          type="button"
                          onClick={() => openReversalModal(item)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:text-amber-950 hover:underline whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>عكس / تسوية (تجريبي)</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">مقفل</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Entry Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                تسجيل إيراد أو مصروف جديد (تجريبي)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                بعد الترحيل لا يمكن تعديل القيد مباشرة — يمكن فقط إصدار قيد عكسي/تسوية.
              </p>
            </div>

            {formError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {formError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">النوع</span>
                  <select
                    value={type}
                    onChange={(e) =>
                      setType(e.target.value as ExpenseIncomeEntry['type'])
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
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
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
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

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">البند</span>
                  <input
                    type="text"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">التاريخ</span>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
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
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">المبلغ (ج.م — حتى خانتين)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">المورد (اختياري)</span>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
              </div>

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
                    <span>
                      أقر بتفويض السحب على المكشوف بصفتي: {activeRole}
                    </span>
                  </label>
                  <input
                    type="text"
                    value={overdraftReason}
                    onChange={(e) => setOverdraftReason(e.target.value)}
                    placeholder="اكتب سبب السحب على المكشوف (إلزامي)..."
                    className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-md text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                ترحيل القيد
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reversal / Adjustment Modal (DEF-ACC-007) */}
      {reversingEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReversal}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div>
              <div className="text-[11px] font-semibold text-amber-800">
                DEMO / NON-PRODUCTION REVERSAL WORKFLOW
              </div>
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
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-600">تاريخ قيد العكس</span>
                <input
                  type="date"
                  required
                  value={reversalDate}
                  onChange={(e) => setReversalDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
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
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-mono-num"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-slate-600">البيان البديل</span>
                    <input
                      type="text"
                      value={replacementDescription}
                      onChange={(e) => setReplacementDescription(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReversingEntry(null)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-amber-700 text-white rounded-lg text-sm font-medium hover:bg-amber-800"
              >
                تنفيذ العكس التجريبي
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
  onApproveSubmissionDemo: (submissionId: string) => ActionOutcome;
  onRejectSubmissionDemo: (submissionId: string, reason: string) => void;
}> = ({ building, onApproveSubmissionDemo, onRejectSubmissionDemo }) => {
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [tab, setTab] = useState<'submissions' | 'receipts'>('submissions');
  const [actionError, setActionError] = useState<string | null>(null);

  const pendingCount = building.paymentSubmissions.filter(
    (s) => s.status === 'قيد المراجعة'
  ).length;

  const handleApprove = (submissionId: string) => {
    setActionError(null);
    const outcome = onApproveSubmissionDemo(submissionId);
    if (!outcome.ok) {
      setActionError(outcome.error ?? 'تعذر اعتماد طلب السداد.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الإيصالات وطلبات السداد
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            مراجعة طلبات السداد وإصدار الإيصالات بتسلسل متصل غير قابل لإعادة الاستخدام لكل عقار وسنة مالية (DEMO فقط).
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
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
            الإيصالات الصادرة ({building.receipts.length})
          </button>
        </div>
      </div>

      {actionError && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-900">
          {actionError}
        </div>
      )}

      {tab === 'submissions' ? (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {building.paymentSubmissions.map((sub) => {
            const unit = building.units.find((u) => u.id === sub.unitId);
            const owner = building.people.find((p) => p.id === sub.ownerId);
            return (
              <div
                key={sub.id}
                className="p-5 flex flex-wrap items-center justify-between gap-4"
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
                  {sub.rejectionReason && (
                    <div className="text-xs text-rose-700">
                      سبب الرفض التجريبي: {sub.rejectionReason}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {sub.status === 'قيد المراجعة' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApprove(sub.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>اعتماد تجريبي وإصدار إيصال</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onRejectSubmissionDemo(
                            sub.id,
                            'مراجعة المرجع البنكي غير مطابقة (تجريبي)'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 text-rose-700 text-xs font-semibold rounded-lg hover:bg-rose-50 whitespace-nowrap"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>رفض</span>
                      </button>
                    </>
                  ) : (
                    <span
                      className={`text-xs font-semibold ${
                        sub.status === 'معتمد'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {sub.status} (تجريبي)
                    </span>
                  )}
                </div>
              </div>
            );
          })}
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
                  <th className="py-3 px-4">معاينة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...building.receipts].reverse().map((r) => {
                  const unit = building.units.find((u) => u.id === r.unitId);
                  const owner = building.people.find((p) => p.id === r.ownerId);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono-num font-semibold text-slate-900">
                        {r.receiptNumber}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {r.issuedAt}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono-num font-semibold">
                          {unit?.code ?? r.unitId}
                        </span>{' '}
                        · {owner?.name ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {r.method} · {building.accountMeta[r.accountId].label}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-semibold text-emerald-700">
                        {formatEgp(r.amountEgp)}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt(r)}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          عرض الإيصال
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {previewReceipt && (
        <div className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="print-modal-content bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-semibold text-amber-800">
                  DEMO / NON-PRODUCTION RECEIPT PREVIEW
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-1">
                  إيصال استلام نقدية / سداد اشتراك
                </h2>
              </div>
              <span className="font-mono-num text-xs font-semibold text-slate-700">
                {previewReceipt.receiptNumber}
              </span>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2 flex justify-between">
                <dt className="text-slate-500">العقار</dt>
                <dd className="font-medium text-slate-900">{building.name}</dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-500">الوحدة</dt>
                <dd className="font-mono-num font-semibold">
                  {building.units.find((u) => u.id === previewReceipt.unitId)?.code}
                </dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-500">المالك</dt>
                <dd>
                  {building.people.find((p) => p.id === previewReceipt.ownerId)?.name}
                </dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-500">تاريخ الإصدار</dt>
                <dd className="font-mono-num">{previewReceipt.issuedAt}</dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-500">الفترة المغطاة</dt>
                <dd className="font-mono-num">{previewReceipt.period}</dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-500">وسيلة السداد</dt>
                <dd>{previewReceipt.method}</dd>
              </div>
              <div className="py-2 flex justify-between font-bold text-base">
                <dt className="text-slate-700">المبلغ المستلم</dt>
                <dd className="font-mono-num text-teal-800">
                  {formatEgp(previewReceipt.amountEgp)}
                </dd>
              </div>
            </dl>

            <div className="no-print flex items-center justify-end gap-2 pt-2">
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
