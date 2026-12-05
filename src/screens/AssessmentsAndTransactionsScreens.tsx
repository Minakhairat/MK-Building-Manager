import React, { useState } from 'react';
import { CheckCircle2, Plus, Printer, XCircle } from 'lucide-react';
import type {
  AllocationMethod,
  BuildingData,
  ChargeItem,
  ExpenseIncomeEntry,
  FinancialAccountId,
  Receipt,
} from '../types';
import {
  allocationMethodLabel,
  computeAllocationPreview,
  formatEgp,
} from '../utils/calculations';

export const AssessmentsScreen: React.FC<{
  building: BuildingData;
  onCreateAssessmentRun: (payload: {
    title: string;
    category: ChargeItem['category'];
    period: string;
    method: AllocationMethod;
    allocations: Array<{ unitId: string; amountEgp: number }>;
  }) => void;
}> = ({ building, onCreateAssessmentRun }) => {
  const [title, setTitle] = useState('مطالبة صيانة إضافية — ديسمبر 2026');
  const [category, setCategory] = useState<ChargeItem['category']>('صيانة مصاعد');
  const [period, setPeriod] = useState('2026-12');
  const [method, setMethod] = useState<AllocationMethod>(
    building.defaultAllocationMethod
  );
  const [totalAmountEgp, setTotalAmountEgp] = useState(18000);
  const [customAmounts, setCustomAmounts] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const u of building.units) {
      map[u.id] = u.monthlyBaseDuesEgp;
    }
    return map;
  });
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const previewRows = computeAllocationPreview(
    building,
    method,
    totalAmountEgp,
    customAmounts
  );

  const totalAllocated = previewRows.reduce((s, r) => s + r.amountEgp, 0);

  const handleApply = () => {
    if (previewRows.length === 0 || totalAllocated <= 0) return;
    onCreateAssessmentRun({
      title: title.trim() || 'مطالبة مالية تجريبية',
      category,
      period,
      method,
      allocations: previewRows.map((r) => ({
        unitId: r.unitId,
        amountEgp: r.amountEgp,
      })),
    });
    setAppliedBanner(
      `تم تسجيل مطالبة "${title}" بإجمالي ${formatEgp(totalAllocated)} وتحديث كشوف الوحدات والملاك في الذاكرة المحلية.`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          المطالبات وتوزيع الاشتراكات والمصروفات
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          جرّب طرق التوزيع الخمس مع معاينة فورية لنصيب كل وحدة قبل تطبيق المطالبة التجريبية.
        </p>
      </div>

      {appliedBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-lg text-sm flex items-center justify-between gap-3">
          <span>{appliedBanner}</span>
          <button
            type="button"
            onClick={() => setAppliedBanner(null)}
            className="text-xs font-semibold underline"
          >
            إخفاء
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            إعدادات التوزيع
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
              <label className="block space-y-1">
                <span className="text-slate-600">التصنيف</span>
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

              <label className="block space-y-1">
                <span className="text-slate-600">الفترة (YYYY-MM)</span>
                <input
                  type="text"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-slate-600 block">طريقة التوزيع</span>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  ['equal', 'area', 'ownership', 'actual', 'custom'] as AllocationMethod[]
                ).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethod(m)}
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

            {method !== 'custom' && (
              <label className="block space-y-1">
                <span className="text-slate-600">إجمالي المبلغ المطلوب توزيعه (ج.م)</span>
                <input
                  type="number"
                  min={100}
                  step={50}
                  value={totalAmountEgp}
                  onChange={(e) => setTotalAmountEgp(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num font-semibold"
                />
              </label>
            )}
          </div>

          <button
            type="button"
            onClick={handleApply}
            className="w-full py-2.5 px-4 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 transition-colors"
          >
            تطبيق المطالبة تجريبياً ({formatEgp(totalAllocated)})
          </button>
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
                  {formatEgp(totalAllocated)}
                </span>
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
                {previewRows.map((row) => (
                  <tr key={row.unitId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                      {row.unitCode}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{row.ownerName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 font-mono-num">
                      {row.weightLabel}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                      {row.sharePct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-teal-800">
                      {method === 'custom' ? (
                        <input
                          type="number"
                          min={0}
                          value={customAmounts[row.unitId] ?? 0}
                          onChange={(e) =>
                            setCustomAmounts((prev) => ({
                              ...prev,
                              [row.unitId]: Number(e.target.value),
                            }))
                          }
                          className="w-28 px-2 py-1 border border-slate-200 rounded-md text-xs font-mono-num"
                        />
                      ) : (
                        formatEgp(row.amountEgp)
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
  onAddEntry: (entry: Omit<ExpenseIncomeEntry, 'id'>) => void;
  onUpdateEntry: (entry: ExpenseIncomeEntry) => void;
}> = ({ building, onAddEntry, onUpdateEntry }) => {
  const [filterType, setFilterType] = useState<'الكل' | 'مصروف' | 'إيراد متنوع'>(
    'الكل'
  );
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseIncomeEntry | null>(null);

  const [type, setType] = useState<ExpenseIncomeEntry['type']>('مصروف');
  const [category, setCategory] = useState('صيانة عامة');
  const [description, setDescription] = useState('');
  const [amountEgp, setAmountEgp] = useState(1200);
  const [accountId, setAccountId] = useState<FinancialAccountId>('cash');
  const [supplierName, setSupplierName] = useState('');

  const filtered = building.incomeExpenses
    .filter((e) => {
      if (filterType !== 'الكل' && e.type !== filterType) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        (e.supplierName ?? '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const openModal = (entry?: ExpenseIncomeEntry) => {
    if (entry) {
      setEditing(entry);
      setType(entry.type);
      setCategory(entry.category);
      setDescription(entry.description);
      setAmountEgp(entry.amountEgp);
      setAccountId(entry.accountId);
      setSupplierName(entry.supplierName ?? '');
    } else {
      setEditing(null);
      setType('مصروف');
      setCategory('صيانة عامة');
      setDescription('');
      setAmountEgp(1200);
      setAccountId('cash');
      setSupplierName('');
    }
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    const today = '2026-12-04';
    if (editing) {
      onUpdateEntry({
        ...editing,
        type,
        category,
        description: description.trim(),
        amountEgp: Math.max(1, Number(amountEgp) || 1),
        accountId,
        supplierName: supplierName.trim() || undefined,
      });
    } else {
      onAddEntry({
        type,
        category,
        description: description.trim(),
        amountEgp: Math.max(1, Number(amountEgp) || 1),
        date: today,
        accountId,
        supplierName: supplierName.trim() || undefined,
        reference: `${type === 'مصروف' ? 'EXP' : 'INC'}-DEMO-${Math.floor(100 + Math.random() * 899)}`,
      });
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الإيرادات المتنوعة والمصروفات
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            أي قيد يضاف هنا ينعكس لحظياً على رصيد الحساب المالي والرسوم البيانية في لوحة التحكم.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة قيد مالي</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="بحث في البيان أو البند أو المورد..."
          className="flex-1 min-w-[220px] max-w-md px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
        />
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
                <th className="py-3 px-4">التاريخ</th>
                <th className="py-3 px-4">النوع / البند</th>
                <th className="py-3 px-4">البيان</th>
                <th className="py-3 px-4">الحساب</th>
                <th className="py-3 px-4">المبلغ</th>
                <th className="py-3 px-4">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                    {item.date}
                  </td>
                  <td className="py-3 px-4">
                    <div
                      className={`text-xs font-semibold ${
                        item.type === 'مصروف' ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {item.type}
                    </div>
                    <div className="text-xs text-slate-500">{item.category}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-slate-900">{item.description}</div>
                    {item.supplierName && (
                      <div className="text-xs text-slate-500">{item.supplierName}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {building.accountMeta[item.accountId].label}
                  </td>
                  <td className="py-3 px-4 font-mono-num font-semibold">
                    <span
                      className={
                        item.type === 'مصروف' ? 'text-rose-700' : 'text-emerald-700'
                      }
                    >
                      {item.type === 'مصروف' ? '−' : '+'} {formatEgp(item.amountEgp)}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => openModal(item)}
                      className="text-xs font-medium text-teal-700 hover:underline"
                    >
                      تعديل
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editing ? 'تعديل قيد مالي' : 'إضافة إيراد أو مصروف جديد'}
            </h2>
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
              <label className="block space-y-1">
                <span className="text-slate-600">البند</span>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>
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
                  <span className="text-slate-600">المبلغ (ج.م)</span>
                  <input
                    type="number"
                    min={1}
                    value={amountEgp}
                    onChange={(e) => setAmountEgp(Number(e.target.value))}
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
                حفظ القيد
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
  onApproveSubmissionDemo: (submissionId: string) => void;
  onRejectSubmissionDemo: (submissionId: string, reason: string) => void;
}> = ({ building, onApproveSubmissionDemo, onRejectSubmissionDemo }) => {
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [tab, setTab] = useState<'submissions' | 'receipts'>('submissions');

  const pendingCount = building.paymentSubmissions.filter(
    (s) => s.status === 'قيد المراجعة'
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الإيصالات وطلبات السداد
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            مراجعة طلبات السداد وإصدار الإيصالات في الذاكرة المحلية (معاينة تجريبية — لا تمثل ترحيلاً مالياً حقيقياً).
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
                        onClick={() => onApproveSubmissionDemo(sub.id)}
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
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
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

            <div className="flex items-center justify-end gap-2 pt-2">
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
