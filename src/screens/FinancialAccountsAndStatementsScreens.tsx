import React, { useState } from 'react';
import { Download, MessageCircle, Pencil, Printer, ShieldCheck } from 'lucide-react';
import type { BuildingData, DemoRole, FinancialAccountId } from '../types';
import type { ActionOutcome } from '../App';
import {
  computeAccountDetails,
  computeOwnerConsolidated,
  computeUnitChargeLedger,
  computeUnitFinancials,
  formatEgp,
  getCurrencySymbol,
  getTodayIsoDate,
} from '../utils/calculations';
import {
  buildConsolidatedOwnerWhatsAppMessage,
  buildUnitStatementWhatsAppMessage,
  buildWhatsAppShareUrl,
} from '../utils/whatsappShare';

const ACCOUNT_IDS: FinancialAccountId[] = ['cash', 'bank', 'reserve'];

export const FinancialAccountsScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  onUpdateAccount?: (params: {
    accountId: FinancialAccountId;
    openingBalance: number;
    label: string;
    institution: string;
    subtitle: string;
    reason: string;
  }) => ActionOutcome;
}> = ({ building, activeRole, onUpdateAccount }) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const [selectedAccount, setSelectedAccount] =
    useState<FinancialAccountId>('bank');
  const [editingAccount, setEditingAccount] = useState<FinancialAccountId | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editInstitution, setEditInstitution] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editOpeningBalance, setEditOpeningBalance] = useState('0');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const detailsMap = {
    cash: computeAccountDetails(building, 'cash'),
    bank: computeAccountDetails(building, 'bank'),
    reserve: computeAccountDetails(building, 'reserve'),
  };

  const activeDetails = detailsMap[selectedAccount];
  const meta = building.accountMeta[selectedAccount];

  const openEditAccount = (id: FinancialAccountId) => {
    const info = building.accountMeta[id];
    setEditingAccount(id);
    setEditLabel(info.label);
    setEditInstitution(info.institution);
    setEditSubtitle(info.subtitle);
    setEditOpeningBalance(String(building.openingBalances[id] ?? 0));
    setEditReason('');
    setEditError(null);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount || !onUpdateAccount) return;
    setEditError(null);
    const res = onUpdateAccount({
      accountId: editingAccount,
      openingBalance: Number(editOpeningBalance),
      label: editLabel.trim() || building.accountMeta[editingAccount].label,
      institution: editInstitution.trim(),
      subtitle: editSubtitle.trim(),
      reason: editReason.trim(),
    });
    if (!res.ok) {
      setEditError(res.error ?? 'تعذر تعديل الحساب المالي.');
      return;
    }
    setEditingAccount(null);
    setFeedback('تم تحديث الحساب المالي وتسجيل التعديل في سجل رقابة أمين الصندوق ومجلس الإدارة.');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الحسابات المالية وسجل الحركات
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          انقر على أي حساب لعرض الرصيد الافتتاحي والتدفقات الداخلة والخارجة المكوّنة لرصيده الحالي.
        </p>
      </div>

      {feedback && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-800 font-semibold hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
        {ACCOUNT_IDS.map((id) => {
          const info = building.accountMeta[id];
          const det = detailsMap[id];
          const selected = selectedAccount === id;
          return (
            <div
              key={id}
              onClick={() => setSelectedAccount(id)}
              className={`cursor-pointer text-right bg-white border rounded-xl p-4 sm:p-5 transition-colors flex flex-col justify-between gap-3 ${
                selected ? 'border-teal-600 bg-teal-50/20' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 truncate">{info.institution}</div>
                  <div className="font-display text-base font-bold text-slate-900 mt-0.5 truncate">
                    {info.label}
                  </div>
                </div>
                {isPresident && onUpdateAccount && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditAccount(id);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>تعديل</span>
                  </button>
                )}
              </div>
              <div className="font-mono-num text-xl sm:text-2xl font-semibold text-slate-900">
                {formatEgp(det.currentBalance)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-slate-500 border-t border-slate-100 pt-2">
                <span className="font-mono-num">وارد: {formatEgp(det.totalInflow)}</span>
                <span className="font-mono-num">منصرف: {formatEgp(det.totalOutflow)}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900">
              دفتر حركات: {meta.label}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{meta.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
            <span>
              رصيد افتتاحي:{' '}
              <strong className="font-mono-num text-slate-900">
                {formatEgp(activeDetails.openingBalance)}
              </strong>
            </span>
            <span>
              الرصيد الحالي:{' '}
              <strong className="font-mono-num text-teal-700">
                {formatEgp(activeDetails.currentBalance)}
              </strong>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">التاريخ</th>
                <th className="py-3 px-4 font-semibold">المرجع</th>
                <th className="py-3 px-4 font-semibold">التصنيف</th>
                <th className="py-3 px-4 font-semibold">البيان</th>
                <th className="py-3 px-4 font-semibold">الحركة</th>
                <th className="py-3 px-4 font-semibold">الرصيد بعد الحركة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeDetails.rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                    {r.date}
                  </td>
                  <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                    {r.reference}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{r.source}</td>
                  <td className="py-3 px-4 text-slate-900">{r.description}</td>
                  <td className="py-3 px-4 font-mono-num font-semibold whitespace-nowrap">
                    <span
                      className={
                        r.kind === 'وارد' ? 'text-emerald-700' : 'text-rose-700'
                      }
                    >
                      {r.kind === 'وارد' ? '+' : '−'} {formatEgp(r.amountEgp)}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono-num text-slate-900 whitespace-nowrap">
                    {formatEgp(r.runningBalanceEgp)}
                  </td>
                </tr>
              ))}
              {activeDetails.rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    لا توجد حركات مسجلة في هذا الحساب حتى الآن (الرصيد الافتتاحي فقط).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editingAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveAccount}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              تعديل بيانات ورصيد الحساب المالي
            </h2>
            {editError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {editError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">اسم الحساب</span>
                <input
                  type="text"
                  required
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">البنك / الجهة</span>
                <input
                  type="text"
                  value={editInstitution}
                  onChange={(e) => setEditInstitution(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">الوصف</span>
                <input
                  type="text"
                  value={editSubtitle}
                  onChange={(e) => setEditSubtitle(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">الرصيد الافتتاحي (ج.م)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={editOpeningBalance}
                  onChange={(e) => setEditOpeningBalance(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                  <span>سبب التعديل (للرقابة) *</span>
                </span>
                <input
                  type="text"
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="مثال: إدخال الرصيد الافتتاحي المعتمد بمحضر الجرد"
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                />
              </label>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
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
    </div>
  );
};

export const OwnerStatementScreen: React.FC<{
  building: BuildingData;
  activeRole?: DemoRole;
  scopedOwnerId?: string;
  selectedOwnerId: string;
  onSelectOwner: (id: string) => void;
  onOpenUnitStatement: (unitId: string) => void;
}> = ({
  building,
  activeRole,
  scopedOwnerId,
  selectedOwnerId,
  onSelectOwner,
  onOpenUnitStatement,
}) => {
  const isOwnerScoped = activeRole === 'مالك وحدة' && Boolean(scopedOwnerId);
  const allOwners = building.people.filter((p) =>
    building.units.some((u) => u.ownerId === p.id)
  );
  const owners = isOwnerScoped
    ? allOwners.filter((o) => o.id === scopedOwnerId)
    : allOwners;
  const currentId = isOwnerScoped
    ? scopedOwnerId ?? ''
    : owners.some((o) => o.id === selectedOwnerId)
      ? selectedOwnerId
      : owners[0]?.id ?? '';

  const consolidated = currentId
    ? computeOwnerConsolidated(building, currentId)
    : null;

  const ownerUnitIds = new Set(consolidated?.units.map((u) => u.unit.id) ?? []);

  const ledger = [
    ...building.charges
      .filter((c) => ownerUnitIds.has(c.unitId))
      .map((c) => ({
        id: `ch-${c.id}`,
        date: c.createdAt,
        unitCode:
          building.units.find((u) => u.id === c.unitId)?.code ?? c.unitId,
        description: c.title,
        debit: c.amountEgp,
        credit: 0,
      })),
    ...building.receipts
      .filter((r) => ownerUnitIds.has(r.unitId))
      .map((r) => ({
        id: `rcp-${r.id}`,
        date: r.issuedAt,
        unitCode:
          building.units.find((u) => u.id === r.unitId)?.code ?? r.unitId,
        description: r.isReversal
          ? `عكس إيصال سداد ${r.receiptNumber} (${r.reversalReason ?? r.method})`
          : `إيصال سداد رقم ${r.receiptNumber} (${r.method})`,
        debit: r.isReversal ? r.amountEgp : 0,
        credit: r.isReversal ? 0 : r.amountEgp,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  let runningBalance = 0;
  const ledgerWithBalance = ledger
    .map((item) => {
      runningBalance += item.debit - item.credit;
      return { ...item, runningBalance };
    })
    .reverse();

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            كشف الحساب المجمّع للمالك
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            تجميع المطالبات والسداد والرصيد المستحق عبر جميع الوحدات المملوكة لمالك واحد.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {!isOwnerScoped && (
            <select
              value={currentId}
              onChange={(e) => onSelectOwner(e.target.value)}
              className="w-full sm:w-auto px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
            >
              {owners.map((o) => {
                const count = building.units.filter((u) => u.ownerId === o.id).length;
                return (
                  <option key={o.id} value={o.id}>
                    {o.name} ({count} {count > 1 ? 'وحدات' : 'وحدة'})
                  </option>
                );
              })}
            </select>
          )}
          {consolidated && (
            <>
              <a
                href={buildWhatsAppShareUrl(
                  buildConsolidatedOwnerWhatsAppMessage({
                    buildingName: building.name,
                    ownerName: consolidated.owner.name,
                    asOfDate: getTodayIsoDate(),
                    currency: getCurrencySymbol(building.currency),
                    units: consolidated.units.map((u) => ({
                      unitNumber: u.unit.code,
                      outstanding: u.balanceDueEgp,
                      advanceCredit: u.advanceCreditEgp,
                    })),
                    totalOutstanding: consolidated.totalBalanceDueEgp,
                    totalAdvanceCredit: consolidated.advanceCreditsEgp,
                  }),
                  consolidated.owner.phone
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="no-print flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-emerald-600 bg-emerald-50 rounded-lg text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>مشاركة واتساب</span>
              </a>
              <button
                type="button"
                onClick={async () => {
                  const { buildOwnerStatementCsv, triggerFileDownload } = await import(
                    '../utils/exporters'
                  );
                  const csv = buildOwnerStatementCsv(building, consolidated.owner.id);
                  triggerFileDownload(
                    `owner-statement-${consolidated.owner.id}.csv`,
                    csv,
                    'text/csv;charset=utf-8'
                  );
                }}
                className="no-print flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-teal-600 bg-teal-50 rounded-lg text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تصدير CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-slate-200 bg-white rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {!consolidated ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          لا يوجد ملاك مرتبطون بوحدات في هذه العمارة حالياً.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">المالك</div>
              <div className="font-display text-sm sm:text-base font-bold text-slate-900 mt-1 truncate">
                {consolidated.owner.name}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                {consolidated.units.length} وحدات مملوكة
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">إجمالي المطالبات</div>
              <div className="font-mono-num text-base sm:text-xl font-semibold text-slate-900 mt-1 truncate">
                {formatEgp(consolidated.totalBilledEgp)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">إجمالي المسدد</div>
              <div className="font-mono-num text-base sm:text-xl font-semibold text-emerald-700 mt-1 truncate">
                {formatEgp(consolidated.totalPaidEgp)}
              </div>
            </div>
            <div className="bg-white border border-teal-600 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">صافي الرصيد المستحق</div>
              <div
                className={`font-mono-num text-base sm:text-xl font-semibold mt-1 truncate ${
                  consolidated.totalBalanceDueEgp > 0
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                }`}
              >
                {formatEgp(consolidated.totalBalanceDueEgp)}
              </div>
              {consolidated.advanceCreditsEgp > 0 && (
                <div className="text-[11px] text-teal-700 mt-0.5 font-mono-num">
                  دفعة مقدمة (رصيد دائن — حساب 2100): {formatEgp(consolidated.advanceCreditsEgp)} · يُخصم تلقائياً من المطالبات القادمة
                </div>
              )}
              {consolidated.totalPendingReviewEgp > 0 && (
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                  قيد المراجعة: {formatEgp(consolidated.totalPendingReviewEgp)}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 font-display text-sm font-bold text-slate-900">
              تفصيل الرصيد حسب كل وحدة
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-4">الوحدة</th>
                    <th className="py-3 px-4">النوع / المساحة</th>
                    <th className="py-3 px-4">المطالبات</th>
                    <th className="py-3 px-4">المسدد</th>
                    <th className="py-3 px-4">المستحق</th>
                    <th className="py-3 px-4">كشف الوحدة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {consolidated.units.map((u) => (
                    <tr key={u.unit.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        {u.unit.code}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {u.unit.type} · {u.unit.areaSqm} م²
                      </td>
                      <td className="py-3 px-4 font-mono-num whitespace-nowrap">
                        {formatEgp(u.totalBilledEgp)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-emerald-700 whitespace-nowrap">
                        {formatEgp(u.totalPaidEgp)}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-semibold text-amber-700 whitespace-nowrap">
                        {formatEgp(u.balanceDueEgp)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenUnitStatement(u.unit.id)}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          فتح كشف الوحدة
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 font-display text-sm font-bold text-slate-900">
              دفتر الحركات المجمّع (مدين / دائن)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-4">التاريخ</th>
                    <th className="py-3 px-4">الوحدة</th>
                    <th className="py-3 px-4">البيان</th>
                    <th className="py-3 px-4">مدين (مطالبة)</th>
                    <th className="py-3 px-4">دائن (سداد)</th>
                    <th className="py-3 px-4">الرصيد التراكمي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerWithBalance.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {row.date}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {row.unitCode}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900">{row.description}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-800 whitespace-nowrap">
                        {row.debit > 0 ? formatEgp(row.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-emerald-700 whitespace-nowrap">
                        {row.credit > 0 ? formatEgp(row.credit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num font-semibold whitespace-nowrap">
                        {row.runningBalance < 0 ? (
                          <span className="text-teal-700">
                            دفعة مقدمة (رصيد دائن — حساب 2100): {formatEgp(Math.abs(row.runningBalance))}
                          </span>
                        ) : (
                          <span className="text-slate-900">{formatEgp(row.runningBalance)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {ledgerWithBalance.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        لا توجد مطالبات أو مدفوعات مسجلة لهذا المالك حتى الآن.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export const UnitStatementScreen: React.FC<{
  building: BuildingData;
  activeRole?: DemoRole;
  allowedUnitIds?: string[];
  selectedUnitId: string;
  onSelectUnit: (id: string) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
}> = ({
  building,
  activeRole,
  allowedUnitIds,
  selectedUnitId,
  onSelectUnit,
  onOpenOwnerStatement,
}) => {
  const isTenant = activeRole === 'مستأجر';
  const visibleUnits =
    allowedUnitIds !== undefined
      ? building.units.filter((u) => allowedUnitIds.includes(u.id))
      : building.units;
  const currentUnitId = visibleUnits.some((u) => u.id === selectedUnitId)
    ? selectedUnitId
    : visibleUnits[0]?.id ?? '';

  const summary = currentUnitId
    ? computeUnitFinancials(building, currentUnitId)
    : null;
  const chargeLedger = currentUnitId
    ? computeUnitChargeLedger(building, currentUnitId)
    : null;

  const visibleChargeRows = chargeLedger
    ? isTenant
      ? chargeLedger.charges.filter((c) => c.charge.category !== 'تسوية خاصة')
      : chargeLedger.charges
    : [];

  const displayTotalBilled = summary
    ? isTenant
      ? visibleChargeRows.reduce((s, r) => s + r.amountEgp, 0)
      : summary.totalBilledEgp
    : 0;
  const displayTotalPaid = summary
    ? isTenant
      ? visibleChargeRows.reduce((s, r) => s + r.paidEgp, 0)
      : summary.totalPaidEgp
    : 0;
  const displayBalanceDue = summary
    ? isTenant
      ? visibleChargeRows.reduce((s, r) => s + r.remainingEgp, 0)
      : summary.balanceDueEgp
    : 0;

  const ledger = summary
    ? [
        ...building.charges
          .filter(
            (c) =>
              c.unitId === summary.unit.id &&
              (!isTenant || c.category !== 'تسوية خاصة')
          )
          .map((c) => ({
            id: `ch-${c.id}`,
            date: c.createdAt,
            period: c.period,
            description: c.title,
            debit: c.amountEgp,
            credit: 0,
          })),
        ...building.receipts
          .filter((r) => r.unitId === summary.unit.id)
          .map((r) => ({
            id: `rcp-${r.id}`,
            date: r.issuedAt,
            period: r.period,
            description: r.isReversal
              ? `عكس إيصال ${r.receiptNumber} (${r.reversalReason ?? r.method})`
              : `إيصال رقم ${r.receiptNumber} (${r.method})`,
            debit: r.isReversal ? r.amountEgp : 0,
            credit: r.isReversal ? 0 : r.amountEgp,
          })),
      ].sort((a, b) => a.date.localeCompare(b.date))
    : [];

  let running = 0;
  const rows = ledger
    .map((l) => {
      running += l.debit - l.credit;
      return { ...l, running };
    })
    .reverse();

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            كشف حساب الوحدة المستقل
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            {isTenant
              ? 'سجل اشتراكات التشغيل والخدمات وإيصالات السداد الخاصة بوحدتك المستأجرة فقط.'
              : 'سجل مستقل لكل وحدة يوضح الفواتير الصادرة عليها والمدفوعات المعتمدة.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {visibleUnits.length > 1 && (
            <select
              value={currentUnitId}
              onChange={(e) => onSelectUnit(e.target.value)}
              className="w-full sm:w-auto px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
            >
              {visibleUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {u.type} ({u.areaSqm} م²)
                </option>
              ))}
            </select>
          )}
          {summary && (
            <>
              <a
                href={buildWhatsAppShareUrl(
                  buildUnitStatementWhatsAppMessage({
                    buildingName: building.name,
                    unitNumber: summary.unit.code,
                    ownerName: isTenant
                      ? summary.tenant?.name ?? 'المستأجر'
                      : summary.owner?.name ?? 'مالك الوحدة',
                    asOfDate: getTodayIsoDate(),
                    currency: getCurrencySymbol(building.currency),
                    totalBilled: displayTotalBilled,
                    totalPaid: displayTotalPaid,
                    outstandingBalance: displayBalanceDue,
                    advanceCredit: isTenant ? 0 : summary.advanceCreditEgp,
                    unpaidItems: visibleChargeRows
                      .filter((c) => c.remainingEgp > 0)
                      .map((c) => ({
                        title: c.charge.title,
                        dueDate: c.charge.dueDate,
                        remaining: c.remainingEgp,
                      })),
                  }),
                  isTenant ? summary.tenant?.phone : summary.owner?.phone
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="no-print flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-emerald-600 bg-emerald-50 rounded-lg text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>مشاركة واتساب</span>
              </a>
              <button
                type="button"
                onClick={async () => {
                  const { buildUnitStatementCsv, triggerFileDownload } = await import(
                    '../utils/exporters'
                  );
                  const csv = buildUnitStatementCsv(building, summary.unit.id);
                  triggerFileDownload(
                    `unit-statement-${summary.unit.code}.csv`,
                    csv,
                    'text/csv;charset=utf-8'
                  );
                }}
                className="no-print flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-teal-600 bg-teal-50 rounded-lg text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تصدير CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-slate-200 bg-white rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {!summary ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          لا توجد وحدات مسجلة مرتبطة بحسابك في هذه العمارة حالياً.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">
                {isTenant ? 'الوحدة المستأجرة' : 'الوحدة والمالك'}
              </div>
              <div className="font-display text-sm sm:text-base font-bold text-slate-900 mt-1 truncate">
                {summary.unit.code} · {summary.unit.type}
              </div>
              {!isTenant && summary.owner && (
                <button
                  type="button"
                  onClick={() => onOpenOwnerStatement(summary.owner!.id)}
                  className="text-xs text-teal-700 hover:underline mt-0.5 truncate max-w-full block text-right"
                >
                  المالك: {summary.owner.name}
                </button>
              )}
              {isTenant && (
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  مستحقات التشغيل فقط (حساب المالك معزول)
                </div>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">إجمالي المطالبات</div>
              <div className="font-mono-num text-base sm:text-xl font-semibold text-slate-900 mt-1 truncate">
                {formatEgp(displayTotalBilled)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">إجمالي المسدد</div>
              <div className="font-mono-num text-base sm:text-xl font-semibold text-emerald-700 mt-1 truncate">
                {formatEgp(displayTotalPaid)}
              </div>
            </div>
            <div className="bg-white border border-teal-600 rounded-xl p-3.5 sm:p-4 min-w-0">
              <div className="text-[11px] sm:text-xs text-slate-500">المتبقي على الوحدة</div>
              <div
                className={`font-mono-num text-base sm:text-xl font-semibold mt-1 truncate ${
                  displayBalanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {formatEgp(displayBalanceDue)}
              </div>
              {!isTenant && summary.advanceCreditEgp > 0 && (
                <div className="text-[11px] text-teal-700 mt-0.5 font-mono-num">
                  دفعة مقدمة (رصيد دائن — حساب 2100): {formatEgp(summary.advanceCreditEgp)} · يُخصم تلقائياً من المطالبات القادمة
                </div>
              )}
            </div>
          </div>

          {chargeLedger && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display text-sm font-bold text-slate-900">
                    حالة تسوية المطالبات (تخصيص FIFO على مستوى كل مطالبة)
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {isTenant
                      ? 'يعرض مطالبات التشغيل والخدمات المستحقة على المستأجر فقط.'
                      : 'يوضح المسدد والمتبقي لكل مطالبة مستقلة بالإضافة إلى الدفعات المقدمة غير المخصصة.'}
                  </div>
                </div>
                {!isTenant && chargeLedger.unallocatedAdvanceCreditMinor > 0 && (
                  <div className="text-xs font-mono-num font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-lg">
                    دفعة مقدمة (رصيد دائن — حساب 2100):{' '}
                    {formatEgp(chargeLedger.unallocatedAdvanceCreditEgp)} · يُخصم تلقائياً
                  </div>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4">الاستحقاق / الفترة</th>
                      <th className="py-2.5 px-4">المطالبة</th>
                      <th className="py-2.5 px-4">القيمة</th>
                      <th className="py-2.5 px-4">المسدد</th>
                      <th className="py-2.5 px-4">المتبقي</th>
                      <th className="py-2.5 px-4">حالة التسوية</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleChargeRows.map((row) => (
                      <tr key={row.charge.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          <div>{row.charge.dueDate}</div>
                          <div className="text-slate-400">{row.charge.period}</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-900 font-medium">
                          {row.charge.title}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num whitespace-nowrap">
                          {formatEgp(row.amountEgp)}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num text-emerald-700 whitespace-nowrap">
                          {formatEgp(row.paidEgp)}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num font-semibold text-amber-700 whitespace-nowrap">
                          {formatEgp(row.remainingEgp)}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              row.status === 'paid'
                                ? 'text-emerald-700'
                                : row.status === 'partially_paid'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                            }
                          >
                            {row.status === 'paid'
                              ? 'مسدد بالكامل'
                              : row.status === 'partially_paid'
                                ? 'سداد جزئي'
                                : 'غير مسدد'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {visibleChargeRows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          لا توجد مطالبات صادرة على هذه الوحدة حتى الآن (الرصيد 0 ج.م).
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 font-display text-sm font-bold text-slate-900">
              دفتر حركات الوحدة (مدين / دائن)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-4">التاريخ</th>
                    <th className="py-3 px-4">الفترة</th>
                    <th className="py-3 px-4">البيان</th>
                    <th className="py-3 px-4">مدين</th>
                    <th className="py-3 px-4">دائن</th>
                    <th className="py-3 px-4">الرصيد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {r.date}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-500 whitespace-nowrap">
                        {r.period}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900">{r.description}</td>
                      <td className="py-2.5 px-4 font-mono-num whitespace-nowrap">
                        {r.debit > 0 ? formatEgp(r.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-emerald-700 whitespace-nowrap">
                        {r.credit > 0 ? formatEgp(r.credit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num font-semibold whitespace-nowrap">
                        {r.running < 0 ? (
                          <span className="text-teal-700">
                            دفعة مقدمة (رصيد دائن — حساب 2100): {formatEgp(Math.abs(r.running))}
                          </span>
                        ) : (
                          <span className="text-slate-900">{formatEgp(r.running)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        لا توجد حركات مالية على هذه الوحدة حتى الآن.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
