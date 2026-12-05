import React, { useState } from 'react';
import { Download, MessageCircle, Printer } from 'lucide-react';
import type { BuildingData, FinancialAccountId } from '../types';
import {
  computeAccountDetails,
  computeOwnerConsolidated,
  computeUnitChargeLedger,
  computeUnitFinancials,
  formatEgp,
  getTodayIsoDate,
} from '../utils/calculations';
import {
  buildOwnerStatementCsv,
  buildUnitStatementCsv,
  triggerFileDownload,
} from '../utils/exporters';
import {
  buildConsolidatedOwnerWhatsAppMessage,
  buildUnitStatementWhatsAppMessage,
  buildWhatsAppShareUrl,
} from '../utils/whatsappShare';

const ACCOUNT_IDS: FinancialAccountId[] = ['cash', 'bank', 'reserve'];

export const FinancialAccountsScreen: React.FC<{
  building: BuildingData;
}> = ({ building }) => {
  const [selectedAccount, setSelectedAccount] =
    useState<FinancialAccountId>('bank');

  const detailsMap = {
    cash: computeAccountDetails(building, 'cash'),
    bank: computeAccountDetails(building, 'bank'),
    reserve: computeAccountDetails(building, 'reserve'),
  };

  const activeDetails = detailsMap[selectedAccount];
  const meta = building.accountMeta[selectedAccount];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الحسابات المالية وسجل الحركات
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          انقر على أي حساب لعرض الرصيد الافتتاحي والتدفقات الداخلة والخارجة المكوّنة لرصيده الحالي.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {ACCOUNT_IDS.map((id) => {
          const info = building.accountMeta[id];
          const det = detailsMap[id];
          const selected = selectedAccount === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelectedAccount(id)}
              className={`text-right bg-white border rounded-xl p-5 transition-colors flex flex-col justify-between gap-3 ${
                selected ? 'border-teal-600 bg-teal-50/20' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div>
                <div className="text-xs text-slate-500">{info.institution}</div>
                <div className="font-display text-base font-bold text-slate-900 mt-0.5">
                  {info.label}
                </div>
              </div>
              <div className="font-mono-num text-2xl font-semibold text-slate-900">
                {formatEgp(det.currentBalance)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 border-t border-slate-100 pt-2">
                <span>وارد: {formatEgp(det.totalInflow)}</span>
                <span>منصرف: {formatEgp(det.totalOutflow)}</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              دفتر حركات: {meta.label}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{meta.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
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
                  <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                    {r.date}
                  </td>
                  <td className="py-3 px-4 font-mono-num text-xs text-slate-700">
                    {r.reference}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">{r.source}</td>
                  <td className="py-3 px-4 text-slate-900">{r.description}</td>
                  <td className="py-3 px-4 font-mono-num font-semibold">
                    <span
                      className={
                        r.kind === 'وارد' ? 'text-emerald-700' : 'text-rose-700'
                      }
                    >
                      {r.kind === 'وارد' ? '+' : '−'} {formatEgp(r.amountEgp)}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono-num text-slate-900">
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
    </div>
  );
};

export const OwnerStatementScreen: React.FC<{
  building: BuildingData;
  selectedOwnerId: string;
  onSelectOwner: (id: string) => void;
  onOpenUnitStatement: (unitId: string) => void;
}> = ({ building, selectedOwnerId, onSelectOwner, onOpenUnitStatement }) => {
  const owners = building.people.filter((p) =>
    building.units.some((u) => u.ownerId === p.id)
  );
  const currentId = owners.some((o) => o.id === selectedOwnerId)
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            كشف الحساب المجمّع للمالك
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            تجميع المطالبات والسداد والرصيد المستحق عبر جميع الوحدات المملوكة لمالك واحد.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={currentId}
            onChange={(e) => onSelectOwner(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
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
          {consolidated && (
            <>
              <a
                href={buildWhatsAppShareUrl(
                  buildConsolidatedOwnerWhatsAppMessage({
                    buildingName: building.name,
                    ownerName: consolidated.owner.name,
                    asOfDate: getTodayIsoDate(),
                    currency: 'ج.م',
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
                className="no-print inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-600 bg-emerald-50 rounded-lg text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>مشاركة واتساب</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const csv = buildOwnerStatementCsv(building, consolidated.owner.id);
                  triggerFileDownload(
                    `owner-statement-${consolidated.owner.id}.csv`,
                    csv,
                    'text/csv;charset=utf-8'
                  );
                }}
                className="no-print inline-flex items-center gap-1.5 px-3 py-2 border border-teal-600 bg-teal-50 rounded-lg text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تصدير CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة الكشف</span>
          </button>
        </div>
      </div>

      {consolidated && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">المالك</div>
              <div className="font-display text-base font-bold text-slate-900 mt-1">
                {consolidated.owner.name}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                {consolidated.units.length} وحدات مملوكة
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">إجمالي المطالبات</div>
              <div className="font-mono-num text-xl font-semibold text-slate-900 mt-1">
                {formatEgp(consolidated.totalBilledEgp)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">إجمالي المسدد</div>
              <div className="font-mono-num text-xl font-semibold text-emerald-700 mt-1">
                {formatEgp(consolidated.totalPaidEgp)}
              </div>
            </div>
            <div className="bg-white border border-teal-600 rounded-xl p-4">
              <div className="text-xs text-slate-500">صافي الرصيد المستحق</div>
              <div
                className={`font-mono-num text-xl font-semibold mt-1 ${
                  consolidated.totalBalanceDueEgp > 0
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                }`}
              >
                {formatEgp(consolidated.totalBalanceDueEgp)}
              </div>
              {consolidated.advanceCreditsEgp > 0 && (
                <div className="text-[11px] text-teal-700 mt-0.5 font-mono-num">
                  دفعات مقدمة (2100): {formatEgp(consolidated.advanceCreditsEgp)} · مستحق إجمالي (1200): {formatEgp(consolidated.grossReceivablesEgp)}
                </div>
              )}
              {consolidated.totalPendingReviewEgp > 0 && (
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                  طلبات سداد قيد المراجعة: {formatEgp(consolidated.totalPendingReviewEgp)}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-bold text-slate-900">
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
                      <td className="py-3 px-4 font-mono-num font-semibold text-slate-900">
                        {u.unit.code}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {u.unit.type} · {u.unit.areaSqm} م²
                      </td>
                      <td className="py-3 px-4 font-mono-num">
                        {formatEgp(u.totalBilledEgp)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-emerald-700">
                        {formatEgp(u.totalPaidEgp)}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-semibold text-amber-700">
                        {formatEgp(u.balanceDueEgp)}
                      </td>
                      <td className="py-3 px-4">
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
            <div className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-bold text-slate-900">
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
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                        {row.date}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-xs font-semibold text-slate-800">
                        {row.unitCode}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900">{row.description}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-800">
                        {row.debit > 0 ? formatEgp(row.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-emerald-700">
                        {row.credit > 0 ? formatEgp(row.credit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                        {formatEgp(row.runningBalance)}
                      </td>
                    </tr>
                  ))}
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
  selectedUnitId: string;
  onSelectUnit: (id: string) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
}> = ({ building, selectedUnitId, onSelectUnit, onOpenOwnerStatement }) => {
  const currentUnitId = building.units.some((u) => u.id === selectedUnitId)
    ? selectedUnitId
    : building.units[0]?.id ?? '';

  const summary = currentUnitId
    ? computeUnitFinancials(building, currentUnitId)
    : null;
  const chargeLedger = currentUnitId
    ? computeUnitChargeLedger(building, currentUnitId)
    : null;

  const ledger = summary
    ? [
        ...building.charges
          .filter((c) => c.unitId === summary.unit.id)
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            كشف حساب الوحدة المستقل
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            سجل مستقل لكل وحدة يوضح الفواتير الصادرة عليها والمدفوعات المعتمدة.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={currentUnitId}
            onChange={(e) => onSelectUnit(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
          >
            {building.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.code} — {u.type} ({u.areaSqm} م²)
              </option>
            ))}
          </select>
          {summary && (
            <>
              <a
                href={buildWhatsAppShareUrl(
                  buildUnitStatementWhatsAppMessage({
                    buildingName: building.name,
                    unitNumber: summary.unit.code,
                    ownerName: summary.owner?.name ?? 'مالك الوحدة',
                    asOfDate: getTodayIsoDate(),
                    currency: 'ج.م',
                    totalBilled: summary.totalBilledEgp,
                    totalPaid: summary.totalPaidEgp,
                    outstandingBalance: summary.balanceDueEgp,
                    advanceCredit: summary.advanceCreditEgp,
                    unpaidItems: chargeLedger?.charges
                      .filter((c) => c.remainingEgp > 0)
                      .map((c) => ({
                        title: c.charge.title,
                        dueDate: c.charge.dueDate,
                        remaining: c.remainingEgp,
                      })),
                  }),
                  summary.owner?.phone
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="no-print inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-600 bg-emerald-50 rounded-lg text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>مشاركة واتساب</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const csv = buildUnitStatementCsv(building, summary.unit.id);
                  triggerFileDownload(
                    `unit-statement-${summary.unit.code}.csv`,
                    csv,
                    'text/csv;charset=utf-8'
                  );
                }}
                className="no-print inline-flex items-center gap-1.5 px-3 py-2 border border-teal-600 bg-teal-50 rounded-lg text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>تصدير CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {summary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">الوحدة والمالك</div>
              <div className="font-display text-base font-bold text-slate-900 mt-1">
                {summary.unit.code} · {summary.unit.type}
              </div>
              {summary.owner && (
                <button
                  type="button"
                  onClick={() => onOpenOwnerStatement(summary.owner!.id)}
                  className="text-xs text-teal-700 hover:underline mt-0.5"
                >
                  المالك: {summary.owner.name}
                </button>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">إجمالي المطالبات</div>
              <div className="font-mono-num text-xl font-semibold text-slate-900 mt-1">
                {formatEgp(summary.totalBilledEgp)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">إجمالي المسدد</div>
              <div className="font-mono-num text-xl font-semibold text-emerald-700 mt-1">
                {formatEgp(summary.totalPaidEgp)}
              </div>
            </div>
            <div className="bg-white border border-teal-600 rounded-xl p-4">
              <div className="text-xs text-slate-500">المتبقي على الوحدة</div>
              <div
                className={`font-mono-num text-xl font-semibold mt-1 ${
                  summary.balanceDueEgp > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {formatEgp(summary.balanceDueEgp)}
              </div>
              {summary.advanceCreditEgp > 0 && (
                <div className="text-[11px] text-teal-700 mt-0.5 font-mono-num">
                  رصيد دائن / دفعة مقدمة (2100): {formatEgp(summary.advanceCreditEgp)}
                </div>
              )}
            </div>
          </div>

          {chargeLedger && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display text-sm font-bold text-slate-900">
                    حالة تسوية المطالبات (تخصيص FIFO على مستوى كل مطالبة)
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    يوضح المسدد والمتبقي لكل مطالبة مستقلة بالإضافة إلى الرصيد المقدم غير المخصص (حساب 2100).
                  </div>
                </div>
                {chargeLedger.unallocatedAdvanceCreditMinor > 0 && (
                  <div className="text-xs font-mono-num font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-lg">
                    رصيد مقدم غير مخصص (2100): {formatEgp(chargeLedger.unallocatedAdvanceCreditEgp)}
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
                    {chargeLedger.charges.map((row) => (
                      <tr key={row.charge.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                          <div>{row.charge.dueDate}</div>
                          <div className="text-slate-400">{row.charge.period}</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-900 font-medium">
                          {row.charge.title}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num">
                          {formatEgp(row.amountEgp)}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num text-emerald-700">
                          {formatEgp(row.paidEgp)}
                        </td>
                        <td className="py-2.5 px-4 font-mono-num font-semibold text-amber-700">
                          {formatEgp(row.remainingEgp)}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-semibold">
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
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-bold text-slate-900">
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
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600">
                        {r.date}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-500">
                        {r.period}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900">{r.description}</td>
                      <td className="py-2.5 px-4 font-mono-num">
                        {r.debit > 0 ? formatEgp(r.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-emerald-700">
                        {r.credit > 0 ? formatEgp(r.credit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                        {formatEgp(r.running)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
