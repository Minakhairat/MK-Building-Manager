import type {
  AllocationMethod,
  BuildingData,
  FinancialAccountId,
  Person,
  Unit,
} from '../types';

export function formatEgp(amount: number): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `${formatted} ج.م`;
}

export function formatPct(value: number): string {
  return `${value.toFixed(1)}%`;
}

export function allocationMethodLabel(method: AllocationMethod): string {
  switch (method) {
    case 'equal':
      return 'توزيع متساوٍ على الوحدات';
    case 'area':
      return 'حسب المساحة (م²)';
    case 'ownership':
      return 'حسب نسبة الملكية (%)';
    case 'actual':
      return 'على أساس مصروف فعلي';
    case 'custom':
      return 'توزيع مخصص يدوياً';
  }
}

export interface AccountLedgerRow {
  id: string;
  date: string;
  kind: 'وارد' | 'منصرف';
  source: string;
  description: string;
  reference: string;
  amountEgp: number;
  runningBalanceEgp: number;
}

export function computeAccountDetails(
  building: BuildingData,
  accountId: FinancialAccountId
): {
  openingBalance: number;
  totalInflow: number;
  totalOutflow: number;
  currentBalance: number;
  rows: AccountLedgerRow[];
} {
  const openingBalance = building.openingBalances[accountId] ?? 0;

  const rawEvents: Array<{
    id: string;
    date: string;
    kind: 'وارد' | 'منصرف';
    source: string;
    description: string;
    reference: string;
    amountEgp: number;
  }> = [];

  for (const r of building.receipts) {
    if (r.accountId !== accountId) continue;
    const unit = building.units.find((u) => u.id === r.unitId);
    rawEvents.push({
      id: `rcp-${r.id}`,
      date: r.issuedAt,
      kind: 'وارد',
      source: 'إيصال سداد وحدة',
      description: `تحصيل وحدة ${unit?.code ?? r.unitId} (${r.period})`,
      reference: r.receiptNumber,
      amountEgp: r.amountEgp,
    });
  }

  for (const entry of building.incomeExpenses) {
    if (entry.accountId !== accountId) continue;
    rawEvents.push({
      id: `ie-${entry.id}`,
      date: entry.date,
      kind: entry.type === 'إيراد متنوع' ? 'وارد' : 'منصرف',
      source: entry.category,
      description: entry.description,
      reference: entry.reference,
      amountEgp: entry.amountEgp,
    });
  }

  rawEvents.sort((a, b) => a.date.localeCompare(b.date));

  let running = openingBalance;
  let totalInflow = 0;
  let totalOutflow = 0;

  const rows: AccountLedgerRow[] = rawEvents.map((ev) => {
    if (ev.kind === 'وارد') {
      running += ev.amountEgp;
      totalInflow += ev.amountEgp;
    } else {
      running -= ev.amountEgp;
      totalOutflow += ev.amountEgp;
    }
    return {
      ...ev,
      runningBalanceEgp: running,
    };
  });

  return {
    openingBalance,
    totalInflow,
    totalOutflow,
    currentBalance: running,
    rows: [...rows].reverse(),
  };
}

export interface UnitFinancialSummary {
  unit: Unit;
  owner?: Person;
  tenant?: Person;
  totalBilledEgp: number;
  totalPaidEgp: number;
  balanceDueEgp: number;
  pendingSubmissionsEgp: number;
}

export function computeUnitFinancials(
  building: BuildingData,
  unitId: string
): UnitFinancialSummary | null {
  const unit = building.units.find((u) => u.id === unitId);
  if (!unit) return null;

  const owner = building.people.find((p) => p.id === unit.ownerId);
  const tenant = unit.tenantId
    ? building.people.find((p) => p.id === unit.tenantId)
    : undefined;

  const totalBilledEgp = building.charges
    .filter((c) => c.unitId === unit.id)
    .reduce((sum, c) => sum + c.amountEgp, 0);

  const totalPaidEgp = building.receipts
    .filter((r) => r.unitId === unit.id)
    .reduce((sum, r) => sum + r.amountEgp, 0);

  const pendingSubmissionsEgp = building.paymentSubmissions
    .filter((s) => s.unitId === unit.id && s.status === 'قيد المراجعة')
    .reduce((sum, s) => sum + s.amountEgp, 0);

  return {
    unit,
    owner,
    tenant,
    totalBilledEgp,
    totalPaidEgp,
    balanceDueEgp: totalBilledEgp - totalPaidEgp,
    pendingSubmissionsEgp,
  };
}

export interface OwnerConsolidatedSummary {
  owner: Person;
  units: UnitFinancialSummary[];
  totalBilledEgp: number;
  totalPaidEgp: number;
  totalBalanceDueEgp: number;
  totalPendingReviewEgp: number;
}

export function computeOwnerConsolidated(
  building: BuildingData,
  ownerId: string
): OwnerConsolidatedSummary | null {
  const owner = building.people.find((p) => p.id === ownerId);
  if (!owner) return null;

  const ownedUnits = building.units
    .filter((u) => u.ownerId === ownerId)
    .map((u) => computeUnitFinancials(building, u.id))
    .filter((x): x is UnitFinancialSummary => x !== null);

  return {
    owner,
    units: ownedUnits,
    totalBilledEgp: ownedUnits.reduce((sum, u) => sum + u.totalBilledEgp, 0),
    totalPaidEgp: ownedUnits.reduce((sum, u) => sum + u.totalPaidEgp, 0),
    totalBalanceDueEgp: ownedUnits.reduce((sum, u) => sum + u.balanceDueEgp, 0),
    totalPendingReviewEgp: ownedUnits.reduce(
      (sum, u) => sum + u.pendingSubmissionsEgp,
      0
    ),
  };
}

export function computeBuildingSummary(building: BuildingData) {
  const cash = computeAccountDetails(building, 'cash').currentBalance;
  const bank = computeAccountDetails(building, 'bank').currentBalance;
  const reserve = computeAccountDetails(building, 'reserve').currentBalance;
  const totalLiquidity = cash + bank + reserve;

  const totalBilled = building.charges.reduce((s, c) => s + c.amountEgp, 0);
  const totalCollected = building.receipts.reduce((s, r) => s + r.amountEgp, 0);
  const totalArrears = Math.max(0, totalBilled - totalCollected);
  const collectionRatePct = totalBilled > 0 ? (totalCollected / totalBilled) * 100 : 100;

  const totalExpenses = building.incomeExpenses
    .filter((e) => e.type === 'مصروف')
    .reduce((s, e) => s + e.amountEgp, 0);

  const totalMiscIncome = building.incomeExpenses
    .filter((e) => e.type === 'إيراد متنوع')
    .reduce((s, e) => s + e.amountEgp, 0);

  const pendingPaymentsCount = building.paymentSubmissions.filter(
    (p) => p.status === 'قيد المراجعة'
  ).length;

  const openTicketsCount = building.tickets.filter(
    (t) => t.status !== 'مغلقة'
  ).length;

  return {
    cash,
    bank,
    reserve,
    totalLiquidity,
    totalBilled,
    totalCollected,
    totalArrears,
    collectionRatePct,
    totalExpenses,
    totalMiscIncome,
    pendingPaymentsCount,
    openTicketsCount,
  };
}

export function computeMonthlyTrends(building: BuildingData) {
  const periods = Array.from(
    new Set([
      ...building.charges.map((c) => c.period),
      ...building.receipts.map((r) => r.period),
      ...building.incomeExpenses.map((e) => e.date.slice(0, 7)),
    ])
  ).sort();

  const openingTotal =
    building.openingBalances.cash +
    building.openingBalances.bank +
    building.openingBalances.reserve;

  let cumulativeNet = openingTotal;

  return periods.map((period) => {
    const billed = building.charges
      .filter((c) => c.period === period)
      .reduce((s, c) => s + c.amountEgp, 0);

    const collected = building.receipts
      .filter((r) => r.period === period)
      .reduce((s, r) => s + r.amountEgp, 0);

    const miscIncome = building.incomeExpenses
      .filter((e) => e.date.startsWith(period) && e.type === 'إيراد متنوع')
      .reduce((s, e) => s + e.amountEgp, 0);

    const expenses = building.incomeExpenses
      .filter((e) => e.date.startsWith(period) && e.type === 'مصروف')
      .reduce((s, e) => s + e.amountEgp, 0);

    cumulativeNet += collected + miscIncome - expenses;

    return {
      period,
      label: formatArabicMonth(period),
      billed,
      collected,
      expenses,
      miscIncome,
      balance: cumulativeNet,
    };
  });
}

export function formatArabicMonth(period: string): string {
  const [year, month] = period.split('-');
  const names: Record<string, string> = {
    '01': 'يناير',
    '02': 'فبراير',
    '03': 'مارس',
    '04': 'أبريل',
    '05': 'مايو',
    '06': 'يونيو',
    '07': 'يوليو',
    '08': 'أغسطس',
    '09': 'سبتمبر',
    '10': 'أكتوبر',
    '11': 'نوفمبر',
    '12': 'ديسمبر',
  };
  return `${names[month] ?? month} ${year}`;
}

export interface AllocationPreviewRow {
  unitId: string;
  unitCode: string;
  ownerName: string;
  weightLabel: string;
  sharePct: number;
  amountEgp: number;
}

export function computeAllocationPreview(
  building: BuildingData,
  method: AllocationMethod,
  totalAmountEgp: number,
  customAmounts: Record<string, number>
): AllocationPreviewRow[] {
  const units = building.units;
  if (units.length === 0) return [];

  if (method === 'custom') {
    const totalCustom = units.reduce(
      (s, u) => s + Math.max(0, Math.round(customAmounts[u.id] ?? 0)),
      0
    );
    return units.map((u) => {
      const owner = building.people.find((p) => p.id === u.ownerId);
      const amt = Math.max(0, Math.round(customAmounts[u.id] ?? 0));
      return {
        unitId: u.id,
        unitCode: u.code,
        ownerName: owner?.name ?? 'غير محدد',
        weightLabel: 'مبلغ يدوي',
        sharePct: totalCustom > 0 ? (amt / totalCustom) * 100 : 0,
        amountEgp: amt,
      };
    });
  }

  const cleanTotal = Math.max(0, Math.round(totalAmountEgp));
  const weights = units.map((u) => {
    if (method === 'equal') return 1;
    if (method === 'area') return Math.max(1, u.areaSqm);
    if (method === 'ownership') return Math.max(0.1, u.ownershipSharePct);
    // 'actual': weight proportionally by unit area & occupancy factor
    return u.status === 'شاغرة' ? u.areaSqm * 0.7 : u.areaSqm;
  });

  const weightSum = weights.reduce((a, b) => a + b, 0);
  const rawAllocations = weights.map((w) => (cleanTotal * w) / weightSum);
  const floored = rawAllocations.map((v) => Math.floor(v));
  let remainder = cleanTotal - floored.reduce((a, b) => a + b, 0);

  // Largest remainder distribution so sum matches totalAmountEgp exactly
  const order = rawAllocations
    .map((v, idx) => ({ idx, frac: v - floored[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < remainder; i++) {
    floored[order[i % order.length].idx] += 1;
  }

  return units.map((u, i) => {
    const owner = building.people.find((p) => p.id === u.ownerId);
    const weightLabel =
      method === 'equal'
        ? '1 حصة متساوية'
        : method === 'area'
          ? `${u.areaSqm} م²`
          : method === 'ownership'
            ? `${u.ownershipSharePct.toFixed(1)}%`
            : `${u.areaSqm} م² (${u.status})`;
    return {
      unitId: u.id,
      unitCode: u.code,
      ownerName: owner?.name ?? 'غير محدد',
      weightLabel,
      sharePct: (weights[i] / weightSum) * 100,
      amountEgp: floored[i],
    };
  });
}
