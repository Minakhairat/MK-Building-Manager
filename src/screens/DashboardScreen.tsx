import React from 'react';
import {
  ArrowLeft,
  Building2,
  ClipboardCheck,
  ShieldCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { BuildingData, ScreenId } from '../types';
import {
  computeBuildingSummary,
  computeMonthlyTrends,
  computeOwnerConsolidated,
  formatEgp,
  formatPct,
} from '../utils/calculations';
import {
  BalanceTrendChart,
  CollectionsVsAssessmentsChart,
  ExpenseBreakdownChart,
} from '../components/Charts';

export const DashboardScreen: React.FC<{
  building: BuildingData;
  onNavigate: (screen: ScreenId) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
  onOpenUnitStatement: (unitId: string) => void;
}> = ({ building, onNavigate, onOpenOwnerStatement }) => {
  const summary = computeBuildingSummary(building);
  const trends = computeMonthlyTrends(building);
  const pendingOversightCount = (building.oversightLog ?? []).filter(
    (r) =>
      !r.rolledBack &&
      (r.treasurerReview.status === 'pending' || r.boardReview.status === 'pending')
  ).length;

  const ownersWithUnits = building.people
    .map((p) => computeOwnerConsolidated(building, p.id))
    .filter((o): o is NonNullable<typeof o> => o !== null && o.units.length > 0)
    .sort((a, b) => b.totalBalanceDueEgp - a.totalBalanceDueEgp);

  const kpis = [
    {
      label: 'الصندوق النقدي',
      value: formatEgp(summary.cash),
      hint: building.accountMeta.cash.institution,
      accent: false,
    },
    {
      label: 'الحساب البنكي الجاري',
      value: formatEgp(summary.bank),
      hint: building.accountMeta.bank.institution,
      accent: false,
    },
    {
      label: 'صندوق الاحتياطي',
      value: formatEgp(summary.reserve),
      hint: 'مخصص للأعمال الكبرى',
      accent: false,
    },
    {
      label: 'إجمالي السيولة المتاحة',
      value: formatEgp(summary.totalLiquidity),
      hint: `نسبة التحصيل ${formatPct(summary.collectionRatePct)} (${formatEgp(summary.settledBilled)} ÷ ${formatEgp(summary.totalBilled)})`,
      accent: true,
    },
    {
      label: 'التحصيلات المعتمدة',
      value: formatEgp(summary.totalCollected),
      hint:
        summary.totalAdvanceCredits > 0
          ? `مسدد من المطالبات: ${formatEgp(summary.settledBilled)} · دفعات مقدمة (2100): ${formatEgp(summary.totalAdvanceCredits)}`
          : `مسدد من أصل ${formatEgp(summary.totalBilled)} مطالبات`,
      accent: false,
    },
    {
      label: 'إجمالي المصروفات',
      value: formatEgp(summary.totalExpenses),
      hint: `إيرادات متنوعة ${formatEgp(summary.totalMiscIncome)}`,
      accent: false,
    },
    {
      label: 'متأخرات الوحدات (حساب 1200)',
      value: formatEgp(summary.totalArrears),
      hint:
        summary.totalAdvanceCredits > 0
          ? `دفعات مقدمة مستبعدة من نسبة التحصيل: ${formatEgp(summary.totalAdvanceCredits)}`
          : `${summary.pendingPaymentsCount} طلب سداد قيد المراجعة`,
      accent: false,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900">
            لوحة التحكم المالية والتشغيلية
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            {building.associationName} · {building.units.length} وحدات · الجنيه المصري
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pendingOversightCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-indigo-50 border border-indigo-200 rounded-lg text-xs font-semibold text-indigo-900 hover:bg-indigo-100 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-indigo-700" />
              <span>رقابة تعديلات الرئيس ({pendingOversightCount})</span>
            </button>
          )}
          {summary.pendingExpenseApprovalsCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('income-expenses')}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-amber-50 border border-amber-300 rounded-lg text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="w-4 h-4 text-amber-700" />
              <span>
                مصروفات معلقة ({summary.pendingExpenseApprovalsCount})
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-4 h-4 text-teal-700" />
            <span>
              طلبات السداد ({summary.pendingPaymentsCount})
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('assessments')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <span>مطالبة جديدة</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 7 KPIs + Financial Accounts Shortcut Card */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className={`bg-white border rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-1.5 min-w-0 ${
              k.accent ? 'border-teal-600' : 'border-slate-200'
            }`}
          >
            <div className="text-[11px] sm:text-xs text-slate-500 leading-snug">{k.label}</div>
            <div className="font-mono-num text-base sm:text-xl font-semibold text-slate-900 break-words">
              {k.value}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 truncate">{k.hint}</div>
          </div>
        ))}

        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          className="bg-slate-900 text-white rounded-xl p-3.5 sm:p-4 text-right flex flex-col justify-between gap-2 hover:bg-slate-800 transition-colors min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs text-slate-300">
            <span className="truncate">الحسابات والدفاتر</span>
            <Wallet className="w-4 h-4 text-teal-400 shrink-0" />
          </div>
          <div className="font-display text-sm sm:text-base font-bold leading-snug">
            حركة الحسابات الثلاثة
          </div>
          <div className="text-[11px] sm:text-xs text-teal-300 inline-flex items-center gap-1">
            <span>فتح الدفتر</span>
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          </div>
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                المطالبات المفوترة مقابل التحصيلات
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                أداء التحصيل الشهري لوحدات العقار
              </p>
            </div>
          </div>
          <CollectionsVsAssessmentsChart data={trends} />
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              توزيع المصروفات حسب البند
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              المس أو مرّر على أي بند لعرض حصته من إجمالي الإنفاق
            </p>
          </div>
          <ExpenseBreakdownChart entries={building.incomeExpenses} />
        </div>
      </div>

      {/* Balance Trend */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              تطور الرصيد النقدي المجمّع للعقار
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يشمل الأرصدة الافتتاحية + التحصيلات والإيرادات المتنوعة − المصروفات
            </p>
          </div>
          <div className="font-mono-num text-xs sm:text-sm font-semibold text-teal-700">
            الرصيد الحالي: {formatEgp(summary.totalLiquidity)}
          </div>
        </div>
        <BalanceTrendChart data={trends} />
      </div>

      {/* Bottom 2-column operational & multi-unit owner summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                موقف الملاك المجمّع (متعددو الوحدات)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                انقر على أي مالك لفتح كشف الحساب المجمّع لجميع وحداته
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('owner-statement')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0"
            >
              عرض الكشوف
            </button>
          </div>

          {ownersWithUnits.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              لا توجد وحدات مرتبطة بملاك بعد. يمكنك إضافتها من شاشة الوحدات والملاك.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {ownersWithUnits.slice(0, 5).map((o) => (
                <button
                  key={o.owner.id}
                  type="button"
                  onClick={() => onOpenOwnerStatement(o.owner.id)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-right hover:bg-slate-50 px-2 rounded-md transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {o.owner.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {o.units.length} {o.units.length > 1 ? 'وحدات' : 'وحدة'}:{' '}
                      {o.units.map((u) => u.unit.code).join('، ')}
                    </div>
                  </div>
                  <div className="text-left shrink-0">
                    <div
                      className={`font-mono-num text-xs sm:text-sm font-semibold ${
                        o.totalBalanceDueEgp > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {o.totalBalanceDueEgp > 0
                        ? `مستحق ${formatEgp(o.totalBalanceDueEgp)}`
                        : 'لا توجد مستحقات'}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono-num">
                      مدفوع {formatEgp(o.totalPaidEgp)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                تذاكر الصيانة والشكاوى النشطة
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {summary.openTicketsCount} تذاكر مفتوحة أو قيد التنفيذ حالياً
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0"
            >
              إدارة الصيانة
            </button>
          </div>

          {building.tickets.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              لا توجد طلبات صيانة أو شكاوى مسجلة حتى الآن.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {building.tickets.slice(0, 4).map((t) => (
                <div key={t.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-mono-num">{t.ticketCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{t.area}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          t.priority === 'عاجلة'
                            ? 'text-rose-700 font-semibold'
                            : 'text-slate-600'
                        }
                      >
                        {t.priority}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 mt-1 break-words">
                      {t.title}
                    </div>
                  </div>
                  <div className="text-left shrink-0">
                    <div
                      className={`text-xs font-semibold ${
                        t.status === 'مغلقة'
                          ? 'text-emerald-700'
                          : t.status === 'قيد التنفيذ'
                            ? 'text-teal-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {t.status}
                    </div>
                    <div className="text-xs text-slate-400 font-mono-num mt-0.5">
                      {formatEgp(t.estimatedCostEgp)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              <span>دعوات نشطة: {building.invitations.filter((i) => i.status === 'نشطة').length}</span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-slate-700 hover:text-slate-900 font-medium"
            >
              فتح مركز التقارير
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
