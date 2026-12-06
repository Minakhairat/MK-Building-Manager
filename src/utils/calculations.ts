import type {
  AllocationMethod,
  BudgetLine,
  BuildingData,
  ChargeItem,
  ExpenseIncomeEntry,
  FinancialAccountId,
  PaymentAllocationRecord,
  Person,
  Unit,
} from '../types';

export const OWNERSHIP_SUM_TOLERANCE_PCT = 0.01;

/**
 * EXP-002: Only posted/reversed entries affect live account balances, expense totals, trends, and budget actuals.
 * Entries in 'pending_approval' or 'rejected' status have ZERO ledger impact.
 */
export function isPostedIncomeExpense(entry: ExpenseIncomeEntry): boolean {
  return entry.status !== 'pending_approval' && entry.status !== 'rejected';
}
const CANONICAL_PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isCanonicalPeriod(value: string): boolean {
  return CANONICAL_PERIOD_RE.test(value);
}

/**
 * D5: Egyptian mobile & landline validator.
 * Accepts 010/011/012/015 (11 digits), +201... / 00201..., or Egyptian landlines (02/03/0xx 9-10 digits).
 */
export function validateEgyptianPhone(
  raw: string,
  options?: { required?: boolean }
): { ok: boolean; normalized: string; error?: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed === '—') {
    if (options?.required) {
      return {
        ok: false,
        normalized: '',
        error: 'يرجى إدخال رقم هاتف مصري صحيح (مثال: 01012345678).',
      };
    }
    return { ok: true, normalized: '' };
  }
  // Convert Arabic-Indic digits to ASCII digits
  const ascii = trimmed.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const digitsOnly = ascii.replace(/[\s\-().]/g, '');
  let local = digitsOnly;
  if (local.startsWith('+20')) {
    local = `0${local.slice(3)}`;
  } else if (local.startsWith('0020')) {
    local = `0${local.slice(4)}`;
  } else if (local.startsWith('20') && local.length === 12) {
    local = `0${local.slice(2)}`;
  }

  const isMobile = /^01[0125]\d{8}$/.test(local);
  const isLandline = /^0[2-9]\d{7,8}$/.test(local);
  if (!isMobile && !isLandline) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'رقم الهاتف غير صالح. أدخل رقم موبايل مصري من 11 رقماً يبدأ بـ 010 أو 011 أو 012 أو 015 (أو رقم أرضي مصري).',
    };
  }
  return { ok: true, normalized: local };
}

/**
 * C4: Exact string-based decimal parser to scaled BigInt without floating-point drift.
 * Example: parseDecimalToScaledBigInt(11.2, 4) -> 112000n (exact cm² for m²).
 */
export function parseDecimalToScaledBigInt(
  value: number | string,
  decimals = 4
): bigint {
  const scale = 10n ** BigInt(decimals);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0n;
    // Normalize IEEE-754 noise via fixed decimal precision before string splitting
    const str = Number(value.toPrecision(12)).toFixed(decimals);
    const [whole, frac = ''] = str.split('.');
    return BigInt(whole) * scale + BigInt(frac.padEnd(decimals, '0').slice(0, decimals));
  }
  const clean = String(value ?? '').trim();
  const match = /^\+?(\d+)(?:\.(\d+))?$/.exec(clean);
  if (!match) return 0n;
  const whole = BigInt(match[1]);
  const frac = (match[2] ?? '').padEnd(decimals, '0').slice(0, decimals);
  return whole * scale + BigInt(frac || '0');
}

export function formatCleanDecimal(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(maxDecimals));
  return String(rounded);
}

/**
 * Exact decimal parser to integer minor units (piasters: 1 EGP = 100 piasters).
 * Avoids floating-point multiplication drift (e.g., 19.99 * 100).
 */
export function parseEgpToMinor(
  input: string | number,
  options?: { allowZero?: boolean }
): { ok: true; minor: number } | { ok: false; error: string } {
  const allowZero = options?.allowZero ?? false;

  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      return { ok: false, error: 'المبلغ يجب أن يكون رقماً حقيقياً صالحاً.' };
    }
    if (input < 0 || (!allowZero && input === 0)) {
      return {
        ok: false,
        error: allowZero
          ? 'المبلغ لا يمكن أن يكون سالباً.'
          : 'المبلغ يجب أن يكون أكبر من صفر.',
      };
    }
    const fixed = input.toFixed(6);
    const trimmed = fixed.replace(/0+$/, '').replace(/\.$/, '');
    return parseDecimalStringToMinor(trimmed, allowZero);
  }

  const raw = String(input ?? '').trim();
  if (!raw) {
    return { ok: false, error: 'يرجى إدخال قيمة المبلغ.' };
  }
  return parseDecimalStringToMinor(raw, allowZero);
}

function parseDecimalStringToMinor(
  raw: string,
  allowZero: boolean
): { ok: true; minor: number } | { ok: false; error: string } {
  if (/^-/.test(raw)) {
    return {
      ok: false,
      error: allowZero
        ? 'المبلغ لا يمكن أن يكون سالباً.'
        : 'المبلغ يجب أن يكون أكبر من صفر.',
    };
  }
  const match = /^\+?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    return { ok: false, error: 'صيغة المبلغ غير صالحة.' };
  }
  const wholeStr = match[1];
  const fracStr = match[2] ?? '';
  if (fracStr.length > 2) {
    return {
      ok: false,
      error: 'الحد الأقصى للدقة هو منزلتان عشريتان (قرش = 0.01 ج.م).',
    };
  }
  const whole = Number(wholeStr);
  const fracPadded = fracStr.padEnd(2, '0');
  const frac = Number(fracPadded);
  const minor = whole * 100 + frac;

  if (!Number.isSafeInteger(minor)) {
    return { ok: false, error: 'المبلغ يتجاوز الحد المسموح به حسابياً.' };
  }
  if (!allowZero && minor <= 0) {
    return { ok: false, error: 'المبلغ يجب أن يكون أكبر من صفر.' };
  }
  return { ok: true, minor };
}

/**
 * Converts an existing EGP number or optional amountMinor into exact integer minor units.
 */
export function resolveAmountMinor(
  amountEgp: number,
  amountMinor?: number
): number {
  if (typeof amountMinor === 'number' && Number.isSafeInteger(amountMinor)) {
    return amountMinor;
  }
  if (!Number.isFinite(amountEgp)) return 0;
  return Math.round(amountEgp * 100);
}

export function minorToEgp(minor: number): number {
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Invalid integer minor amount: ${minor}`);
  }
  return minor / 100;
}

export interface CurrencyCatalogItem {
  code: import('../types').CurrencyCode;
  symbol: string;
  nameAr: string;
}

export const SUPPORTED_CURRENCIES: CurrencyCatalogItem[] = [
  { code: 'EGP', symbol: 'ج.م', nameAr: 'الجنيه المصري (ج.م)' },
  { code: 'SAR', symbol: 'ر.س', nameAr: 'الريال السعودي (ر.س)' },
  { code: 'AED', symbol: 'د.إ', nameAr: 'الدرهم الإماراتي (د.إ)' },
  { code: 'KWD', symbol: 'د.ك', nameAr: 'الدينار الكويتي (د.ك)' },
  { code: 'QAR', symbol: 'ر.ق', nameAr: 'الريال القطري (ر.ق)' },
  { code: 'BHD', symbol: 'د.ب', nameAr: 'الدينار البحريني (د.ب)' },
  { code: 'OMR', symbol: 'ر.ع', nameAr: 'الريال العماني (ر.ع)' },
  { code: 'JOD', symbol: 'د.أ', nameAr: 'الدينار الأردني (د.أ)' },
  { code: 'USD', symbol: '$', nameAr: 'الدولار الأمريكي ($)' },
  { code: 'EUR', symbol: '€', nameAr: 'اليورو (€)' },
];

const CURRENCY_MAP = new Map<string, CurrencyCatalogItem>(
  SUPPORTED_CURRENCIES.map((c) => [c.code, c])
);

let activeDisplayCurrency: import('../types').CurrencyCode = 'EGP';

export function isSupportedCurrency(code: unknown): code is import('../types').CurrencyCode {
  return typeof code === 'string' && CURRENCY_MAP.has(code);
}

export function normalizeCurrencyCode(code: unknown): import('../types').CurrencyCode {
  if (isSupportedCurrency(code)) return code;
  return 'EGP';
}

export function setActiveDisplayCurrency(code?: import('../types').CurrencyCode | string): void {
  activeDisplayCurrency = normalizeCurrencyCode(code);
}

export function getActiveDisplayCurrency(): import('../types').CurrencyCode {
  return activeDisplayCurrency;
}

export function getCurrencySymbol(code?: import('../types').CurrencyCode | string): string {
  const key = code ? normalizeCurrencyCode(code) : activeDisplayCurrency;
  return CURRENCY_MAP.get(key)?.symbol ?? 'ج.م';
}

export function getCurrencyNameAr(code?: import('../types').CurrencyCode | string): string {
  const key = code ? normalizeCurrencyCode(code) : activeDisplayCurrency;
  return CURRENCY_MAP.get(key)?.nameAr ?? 'الجنيه المصري (ج.م)';
}

/**
 * Consistent display formatting from integer minor units (100 minor = 1 major unit).
 * Automatically uses the active building's currency unless an explicit currency code is passed.
 */
export function formatMinorEgp(
  minor: number,
  currency?: import('../types').CurrencyCode | string
): string {
  if (!Number.isFinite(minor)) return '—';
  const symbol = getCurrencySymbol(currency);
  const intMinor = Math.trunc(minor);
  const isNegative = intMinor < 0;
  const absMinor = Math.abs(intMinor);
  const whole = Math.floor(absMinor / 100);
  const piasters = absMinor % 100;
  const wholeFormatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(whole);
  const sign = isNegative ? '-' : '';
  if (piasters === 0) {
    return `${sign}${wholeFormatted} ${symbol}`;
  }
  return `${sign}${wholeFormatted}.${String(piasters).padStart(2, '0')} ${symbol}`;
}

export function formatMinorExport(minor: number): string {
  if (!Number.isFinite(minor)) return '0.00';
  const intMinor = Math.trunc(minor);
  const isNegative = intMinor < 0;
  const absMinor = Math.abs(intMinor);
  const whole = Math.floor(absMinor / 100);
  const piasters = absMinor % 100;
  return `${isNegative ? '-' : ''}${whole}.${String(piasters).padStart(2, '0')}`;
}

export function formatEgp(
  amount: number,
  currency?: import('../types').CurrencyCode | string
): string {
  if (!Number.isFinite(amount)) return '—';
  return formatMinorEgp(Math.round(amount * 100), currency);
}

export function formatPct(value: number): string {
  if (!Number.isFinite(value)) return '0.0%';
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
  amountMinor: number;
  runningBalanceEgp: number;
  runningBalanceMinor: number;
  isReversal?: boolean;
}

export function computeAccountDetails(
  building: BuildingData,
  accountId: FinancialAccountId
): {
  openingBalance: number;
  openingBalanceMinor: number;
  totalInflow: number;
  totalInflowMinor: number;
  totalOutflow: number;
  totalOutflowMinor: number;
  currentBalance: number;
  currentBalanceMinor: number;
  rows: AccountLedgerRow[];
} {
  const openingBalanceMinor = resolveAmountMinor(
    building.openingBalances[accountId] ?? 0
  );

  const rawEvents: Array<{
    id: string;
    date: string;
    kind: 'وارد' | 'منصرف';
    source: string;
    description: string;
    reference: string;
    amountMinor: number;
    isReversal?: boolean;
  }> = [];

  for (const r of building.receipts) {
    if (r.accountId !== accountId) continue;
    const unit = building.units.find((u) => u.id === r.unitId);
    const isReversal = Boolean(r.isReversal);
    rawEvents.push({
      id: `rcp-${r.id}`,
      date: r.issuedAt,
      kind: isReversal ? 'منصرف' : 'وارد',
      source: isReversal ? 'عكس إيصال سداد' : 'إيصال سداد وحدة',
      description: isReversal
        ? `عكس تحصيل وحدة ${unit?.code ?? r.unitId} (${r.reversalReason ?? r.period})`
        : `تحصيل وحدة ${unit?.code ?? r.unitId} (${r.period})`,
      reference: r.receiptNumber,
      amountMinor: resolveAmountMinor(r.amountEgp, r.amountMinor),
      isReversal,
    });
  }

  for (const entry of building.incomeExpenses) {
    if (entry.accountId !== accountId) continue;
    if (!isPostedIncomeExpense(entry)) continue;
    const isReversal = Boolean(entry.isReversal);
    // Normal expense => outflow; Reversal of expense => inflow (restores account).
    // Normal misc income => inflow; Reversal of misc income => outflow.
    const kind: 'وارد' | 'منصرف' =
      entry.type === 'إيراد متنوع'
        ? isReversal
          ? 'منصرف'
          : 'وارد'
        : isReversal
          ? 'وارد'
          : 'منصرف';

    rawEvents.push({
      id: `ie-${entry.id}`,
      date: entry.date,
      kind,
      source: isReversal ? `عكس قيد — ${entry.category}` : entry.category,
      description: entry.description,
      reference: entry.reference,
      amountMinor: resolveAmountMinor(entry.amountEgp, entry.amountMinor),
      isReversal,
    });
  }

  rawEvents.sort((a, b) => a.date.localeCompare(b.date));

  let runningMinor = openingBalanceMinor;
  let totalInflowMinor = 0;
  let totalOutflowMinor = 0;

  const rows: AccountLedgerRow[] = rawEvents.map((ev) => {
    if (ev.kind === 'وارد') {
      runningMinor += ev.amountMinor;
      totalInflowMinor += ev.amountMinor;
    } else {
      runningMinor -= ev.amountMinor;
      totalOutflowMinor += ev.amountMinor;
    }
    return {
      ...ev,
      amountEgp: minorToEgp(ev.amountMinor),
      runningBalanceMinor: runningMinor,
      runningBalanceEgp: minorToEgp(runningMinor),
    };
  });

  return {
    openingBalance: minorToEgp(openingBalanceMinor),
    openingBalanceMinor,
    totalInflow: minorToEgp(totalInflowMinor),
    totalInflowMinor,
    totalOutflow: minorToEgp(totalOutflowMinor),
    totalOutflowMinor,
    currentBalance: minorToEgp(runningMinor),
    currentBalanceMinor: runningMinor,
    rows: [...rows].reverse(),
  };
}

export interface UnitFinancialSummary {
  unit: Unit;
  owner?: Person;
  tenant?: Person;
  totalBilledEgp: number;
  totalBilledMinor: number;
  totalPaidEgp: number;
  totalPaidMinor: number;
  /** Signed net balance: > 0 means receivable/owed; < 0 means advance credit */
  balanceDueEgp: number;
  balanceDueMinor: number;
  /** Gross receivable owed by this unit (>= 0, Account 1200) */
  receivableDueEgp: number;
  receivableDueMinor: number;
  /** Advance credit held for this unit (>= 0, Account 2100) */
  advanceCreditEgp: number;
  advanceCreditMinor: number;
  pendingSubmissionsEgp: number;
  pendingSubmissionsMinor: number;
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

  const totalBilledMinor = building.charges
    .filter((c) => c.unitId === unit.id)
    .reduce((sum, c) => sum + resolveAmountMinor(c.amountEgp, c.amountMinor), 0);

  const totalPaidMinor = building.receipts
    .filter((r) => r.unitId === unit.id)
    .reduce((sum, r) => {
      const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
      return sum + (r.isReversal ? -amt : amt);
    }, 0);

  const pendingSubmissionsMinor = building.paymentSubmissions
    .filter((s) => s.unitId === unit.id && s.status === 'قيد المراجعة')
    .reduce((sum, s) => sum + resolveAmountMinor(s.amountEgp, s.amountMinor), 0);

  const balanceDueMinor = totalBilledMinor - totalPaidMinor;
  const receivableDueMinor = Math.max(0, balanceDueMinor);
  const advanceCreditMinor = Math.max(0, -balanceDueMinor);

  return {
    unit,
    owner,
    tenant,
    totalBilledMinor,
    totalBilledEgp: minorToEgp(totalBilledMinor),
    totalPaidMinor,
    totalPaidEgp: minorToEgp(totalPaidMinor),
    balanceDueMinor,
    balanceDueEgp: minorToEgp(balanceDueMinor),
    receivableDueMinor,
    receivableDueEgp: minorToEgp(receivableDueMinor),
    advanceCreditMinor,
    advanceCreditEgp: minorToEgp(advanceCreditMinor),
    pendingSubmissionsMinor,
    pendingSubmissionsEgp: minorToEgp(pendingSubmissionsMinor),
  };
}

export interface OwnerConsolidatedSummary {
  owner: Person;
  units: UnitFinancialSummary[];
  totalBilledEgp: number;
  totalBilledMinor: number;
  totalPaidEgp: number;
  totalPaidMinor: number;
  totalBalanceDueEgp: number;
  totalBalanceDueMinor: number;
  grossReceivablesEgp: number;
  grossReceivablesMinor: number;
  advanceCreditsEgp: number;
  advanceCreditsMinor: number;
  totalPendingReviewEgp: number;
  totalPendingReviewMinor: number;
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

  const totalBilledMinor = ownedUnits.reduce((s, u) => s + u.totalBilledMinor, 0);
  const totalPaidMinor = ownedUnits.reduce((s, u) => s + u.totalPaidMinor, 0);
  const totalBalanceDueMinor = ownedUnits.reduce(
    (s, u) => s + u.balanceDueMinor,
    0
  );
  const grossReceivablesMinor = ownedUnits.reduce(
    (s, u) => s + u.receivableDueMinor,
    0
  );
  const advanceCreditsMinor = ownedUnits.reduce(
    (s, u) => s + u.advanceCreditMinor,
    0
  );
  const totalPendingReviewMinor = ownedUnits.reduce(
    (s, u) => s + u.pendingSubmissionsMinor,
    0
  );

  return {
    owner,
    units: ownedUnits,
    totalBilledMinor,
    totalBilledEgp: minorToEgp(totalBilledMinor),
    totalPaidMinor,
    totalPaidEgp: minorToEgp(totalPaidMinor),
    totalBalanceDueMinor,
    totalBalanceDueEgp: minorToEgp(totalBalanceDueMinor),
    grossReceivablesMinor,
    grossReceivablesEgp: minorToEgp(grossReceivablesMinor),
    advanceCreditsMinor,
    advanceCreditsEgp: minorToEgp(advanceCreditsMinor),
    totalPendingReviewMinor,
    totalPendingReviewEgp: minorToEgp(totalPendingReviewMinor),
  };
}

export function computeBuildingSummary(building: BuildingData) {
  const cashDet = computeAccountDetails(building, 'cash');
  const bankDet = computeAccountDetails(building, 'bank');
  const reserveDet = computeAccountDetails(building, 'reserve');
  const totalLiquidityMinor =
    cashDet.currentBalanceMinor +
    bankDet.currentBalanceMinor +
    reserveDet.currentBalanceMinor;

  const totalBilledMinor = building.charges.reduce(
    (s, c) => s + resolveAmountMinor(c.amountEgp, c.amountMinor),
    0
  );
  const totalCollectedMinor = building.receipts.reduce((s, r) => {
    const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
    return s + (r.isReversal ? -amt : amt);
  }, 0);

  // DEF-ACC-008: Calculate Gross Receivables (1200) and Advance Credits (2100) independently.
  // One unit's advance credit NEVER hides another unit's arrears.
  let grossReceivablesMinor = 0;
  let advanceCreditsMinor = 0;
  for (const unit of building.units) {
    const uFin = computeUnitFinancials(building, unit.id);
    if (!uFin) continue;
    if (uFin.balanceDueMinor > 0) {
      grossReceivablesMinor += uFin.balanceDueMinor;
    } else if (uFin.balanceDueMinor < 0) {
      advanceCreditsMinor += -uFin.balanceDueMinor;
    }
  }

  const settledBilledMinor = Math.max(0, totalBilledMinor - grossReceivablesMinor);
  const collectionRatePct =
    totalBilledMinor > 0 ? (settledBilledMinor / totalBilledMinor) * 100 : 100;

  const totalExpensesMinor = building.incomeExpenses
    .filter((e) => e.type === 'مصروف' && isPostedIncomeExpense(e))
    .reduce((s, e) => {
      const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
      return s + (e.isReversal ? -amt : amt);
    }, 0);

  const totalMiscIncomeMinor = building.incomeExpenses
    .filter((e) => e.type === 'إيراد متنوع' && isPostedIncomeExpense(e))
    .reduce((s, e) => {
      const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
      return s + (e.isReversal ? -amt : amt);
    }, 0);

  const pendingExpenseApprovalsCount = building.incomeExpenses.filter(
    (e) => e.status === 'pending_approval'
  ).length;

  const pendingPaymentsCount = building.paymentSubmissions.filter(
    (p) => p.status === 'قيد المراجعة'
  ).length;

  const openTicketsCount = building.tickets.filter(
    (t) => t.status !== 'مغلقة'
  ).length;

  return {
    cash: cashDet.currentBalance,
    cashMinor: cashDet.currentBalanceMinor,
    bank: bankDet.currentBalance,
    bankMinor: bankDet.currentBalanceMinor,
    reserve: reserveDet.currentBalance,
    reserveMinor: reserveDet.currentBalanceMinor,
    totalLiquidity: minorToEgp(totalLiquidityMinor),
    totalLiquidityMinor,
    totalBilled: minorToEgp(totalBilledMinor),
    totalBilledMinor,
    settledBilled: minorToEgp(settledBilledMinor),
    settledBilledMinor,
    totalCollected: minorToEgp(totalCollectedMinor),
    totalCollectedMinor,
    totalArrears: minorToEgp(grossReceivablesMinor),
    grossReceivablesMinor,
    totalAdvanceCredits: minorToEgp(advanceCreditsMinor),
    advanceCreditsMinor,
    collectionRatePct,
    totalExpenses: minorToEgp(totalExpensesMinor),
    totalExpensesMinor,
    totalMiscIncome: minorToEgp(totalMiscIncomeMinor),
    totalMiscIncomeMinor,
    pendingPaymentsCount,
    pendingExpenseApprovalsCount,
    openTicketsCount,
  };
}

function toCanonicalMonthKey(value: string, fallbackDate?: string): string | null {
  const candidate = value.trim().slice(0, 7);
  if (CANONICAL_PERIOD_RE.test(value.trim())) {
    return value.trim();
  }
  if (fallbackDate && CANONICAL_PERIOD_RE.test(fallbackDate.slice(0, 7))) {
    return fallbackDate.slice(0, 7);
  }
  if (CANONICAL_PERIOD_RE.test(candidate)) {
    return candidate;
  }
  return null;
}

/**
 * DEF-ACC-009: Strictly uses canonical YYYY-MM keys.
 * Separates cash transaction dates (receipt.issuedAt, entry.date) from billing-period references (receipt.period).
 */
export function computeMonthlyTrends(building: BuildingData) {
  const periodSet = new Set<string>();

  for (const c of building.charges) {
    const key = toCanonicalMonthKey(c.period, c.createdAt);
    if (key) periodSet.add(key);
  }
  for (const r of building.receipts) {
    // Group cash collections strictly by cash transaction date (issuedAt), NOT multi-month billing period label
    const key = toCanonicalMonthKey(r.issuedAt.slice(0, 7));
    if (key) periodSet.add(key);
  }
  for (const e of building.incomeExpenses) {
    if (!isPostedIncomeExpense(e)) continue;
    const key = toCanonicalMonthKey(e.date.slice(0, 7));
    if (key) periodSet.add(key);
  }

  const periods = Array.from(periodSet).sort();

  const openingTotalMinor =
    resolveAmountMinor(building.openingBalances.cash) +
    resolveAmountMinor(building.openingBalances.bank) +
    resolveAmountMinor(building.openingBalances.reserve);

  let cumulativeNetMinor = openingTotalMinor;

  return periods.map((period) => {
    const billedMinor = building.charges
      .filter((c) => toCanonicalMonthKey(c.period, c.createdAt) === period)
      .reduce((s, c) => s + resolveAmountMinor(c.amountEgp, c.amountMinor), 0);

    const collectedMinor = building.receipts
      .filter((r) => toCanonicalMonthKey(r.issuedAt.slice(0, 7)) === period)
      .reduce((s, r) => {
        const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
        return s + (r.isReversal ? -amt : amt);
      }, 0);

    const miscIncomeMinor = building.incomeExpenses
      .filter(
        (e) =>
          isPostedIncomeExpense(e) &&
          toCanonicalMonthKey(e.date.slice(0, 7)) === period &&
          e.type === 'إيراد متنوع'
      )
      .reduce((s, e) => {
        const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
        return s + (e.isReversal ? -amt : amt);
      }, 0);

    const expensesMinor = building.incomeExpenses
      .filter(
        (e) =>
          isPostedIncomeExpense(e) &&
          toCanonicalMonthKey(e.date.slice(0, 7)) === period &&
          e.type === 'مصروف'
      )
      .reduce((s, e) => {
        const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
        return s + (e.isReversal ? -amt : amt);
      }, 0);

    cumulativeNetMinor += collectedMinor + miscIncomeMinor - expensesMinor;

    return {
      period,
      label: formatArabicMonth(period),
      billed: minorToEgp(billedMinor),
      billedMinor,
      collected: minorToEgp(collectedMinor),
      collectedMinor,
      expenses: minorToEgp(expensesMinor),
      expensesMinor,
      miscIncome: minorToEgp(miscIncomeMinor),
      miscIncomeMinor,
      balance: minorToEgp(cumulativeNetMinor),
      balanceMinor: cumulativeNetMinor,
    };
  });
}

export function formatArabicMonth(period: string): string {
  if (!CANONICAL_PERIOD_RE.test(period)) {
    return period;
  }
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
  amountMinor: number;
}

export interface AllocationEvaluation {
  valid: boolean;
  canSaveDraft: boolean;
  errors: string[];
  rows: AllocationPreviewRow[];
  nonZeroRows: AllocationPreviewRow[];
  targetAmountMinor: number;
  totalAllocatedMinor: number;
  varianceMinor: number;
}

/**
 * Validated, integer minor-unit (piaster) allocation engine.
 * Fixes DEF-ACC-002, DEF-ACC-005, DEF-ACC-006, and DEF-ACC-011.
 */
export function evaluateAllocation(
  building: BuildingData,
  method: AllocationMethod,
  totalAmountInput: number | string,
  customAmounts: Record<string, number | string>,
  options?: { cycleIndex?: number }
): AllocationEvaluation {
  const units = building.units;
  const errors: string[] = [];

  if (units.length === 0) {
    return {
      valid: false,
      canSaveDraft: false,
      errors: ['لا توجد وحدات مؤهلة للتوزيع في هذا العقار.'],
      rows: [],
      nonZeroRows: [],
      targetAmountMinor: 0,
      totalAllocatedMinor: 0,
      varianceMinor: 0,
    };
  }

  const parsedTarget = parseEgpToMinor(totalAmountInput, { allowZero: false });
  if (!parsedTarget.ok) {
    errors.push(`إجمالي المبلغ المطلوب توزيعه غير صالح: ${parsedTarget.error}`);
  }
  const targetAmountMinor = parsedTarget.ok ? parsedTarget.minor : 0;

  if (method === 'custom') {
    let totalAllocatedMinor = 0;
    let hasInvalidCustomEntry = false;
    const rows: AllocationPreviewRow[] = [];

    for (const u of units) {
      const owner = building.people.find((p) => p.id === u.ownerId);
      const rawVal = customAmounts[u.id];
      const isBlank = rawVal === undefined || rawVal === '';
      const parsed = isBlank
        ? ({ ok: true as const, minor: 0 })
        : parseEgpToMinor(rawVal, { allowZero: true });

      if (!parsed.ok) {
        hasInvalidCustomEntry = true;
        errors.push(`قيمة غير صالحة للوحدة ${u.code}: ${parsed.error}`);
      }
      const amtMinor = parsed.ok ? parsed.minor : 0;
      totalAllocatedMinor += amtMinor;
      rows.push({
        unitId: u.id,
        unitCode: u.code,
        ownerName: owner?.name ?? 'غير محدد',
        weightLabel: 'مبلغ يدوي',
        sharePct: 0,
        amountMinor: amtMinor,
        amountEgp: minorToEgp(amtMinor),
      });
    }

    for (const row of rows) {
      row.sharePct =
        totalAllocatedMinor > 0
          ? (row.amountMinor / totalAllocatedMinor) * 100
          : 0;
    }

    const nonZeroRows = rows.filter((r) => r.amountMinor > 0);
    const varianceMinor = targetAmountMinor - totalAllocatedMinor;

    if (parsedTarget.ok && varianceMinor !== 0) {
      errors.push(
        varianceMinor > 0
          ? `التوزيع المخصص غير مكتمل: يتبقى ${formatMinorEgp(varianceMinor)} للوصول إلى الإجمالي المستهدف (${formatMinorEgp(targetAmountMinor)}). يمكنك حفظه كمسودة لحين استكماله.`
          : `التوزيع المخصص يتجاوز الإجمالي المستهدف بمقدار ${formatMinorEgp(-varianceMinor)} (الإجمالي المدخل ${formatMinorEgp(totalAllocatedMinor)} مقابل المستهدف ${formatMinorEgp(targetAmountMinor)}).`
      );
    }

    if (nonZeroRows.length === 0) {
      errors.push('يجب تخصيص مبلغ أكبر من صفر لوحدة واحدة على الأقل قبل الترحيل.');
    }

    return {
      valid: errors.length === 0,
      canSaveDraft: !hasInvalidCustomEntry && parsedTarget.ok,
      errors,
      rows,
      nonZeroRows,
      targetAmountMinor,
      totalAllocatedMinor,
      varianceMinor,
    };
  }

  // Non-custom methods: validate unit weights strictly (DEF-ACC-006)
  if (method === 'area' || method === 'actual') {
    const invalidUnits = units.filter(
      (u) => !Number.isFinite(u.areaSqm) || u.areaSqm <= 0
    );
    if (invalidUnits.length > 0) {
      errors.push(
        `لا يمكن التوزيع حسب المساحة لوجود وحدات بمساحة غير صالحة (<= 0 م²): ${invalidUnits.map((u) => u.code).join('، ')}.`
      );
    }
  }

  if (method === 'ownership') {
    const invalidPctUnits = units.filter(
      (u) =>
        !Number.isFinite(u.ownershipSharePct) ||
        u.ownershipSharePct <= 0 ||
        u.ownershipSharePct > 100
    );
    if (invalidPctUnits.length > 0) {
      errors.push(
        `لا يمكن التوزيع حسب نسبة الملكية لوجود نسب غير صالحة (<= 0% أو > 100%): ${invalidPctUnits.map((u) => u.code).join('، ')}.`
      );
    }
    const ownershipSum = units.reduce(
      (s, u) => s + (Number.isFinite(u.ownershipSharePct) ? u.ownershipSharePct : 0),
      0
    );
    if (Math.abs(ownershipSum - 100) > OWNERSHIP_SUM_TOLERANCE_PCT) {
      errors.push(
        `مجموع نسب الملكية يساوي ${ownershipSum.toFixed(2)}% ويجب أن يساوي 100% (بهامش ±${OWNERSHIP_SUM_TOLERANCE_PCT}%).`
      );
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      canSaveDraft: false,
      errors,
      rows: [],
      nonZeroRows: [],
      targetAmountMinor,
      totalAllocatedMinor: 0,
      varianceMinor: targetAmountMinor,
    };
  }

  // C4: Compute exact integer scaled weights (BigInt-safe, 1 m² = 10,000 cm², 0.0001% precision)
  const scaledWeights: bigint[] = units.map((u) => {
    if (method === 'equal') return 1n;
    if (method === 'area') return parseDecimalToScaledBigInt(u.areaSqm, 4);
    if (method === 'ownership') return parseDecimalToScaledBigInt(u.ownershipSharePct, 4);
    // 'actual': occupied = 1.0x area, vacant = 0.7x area (exact integer multiply)
    const areaCm2 = parseDecimalToScaledBigInt(u.areaSqm, 4);
    return u.status === 'شاغرة' ? areaCm2 * 7n : areaCm2 * 10n;
  });

  const weightSum = scaledWeights.reduce((acc, w) => acc + w, 0n);
  if (weightSum <= 0n) {
    return {
      valid: false,
      canSaveDraft: false,
      errors: ['مجموع أوزان التوزيع غير صالح.'],
      rows: [],
      nonZeroRows: [],
      targetAmountMinor,
      totalAllocatedMinor: 0,
      varianceMinor: targetAmountMinor,
    };
  }

  // DEF-ACC-011: Exact Hamilton / Largest Remainder in integer minor units (piasters)
  // with deterministic cycle-rotated sorted unitCode tie-breaking.
  const totalBig = BigInt(targetAmountMinor);
  const quotients: number[] = [];
  const exactRemainders: bigint[] = [];
  let flooredSum = 0;

  for (let i = 0; i < units.length; i++) {
    const numerator = totalBig * scaledWeights[i];
    const q = Number(numerator / weightSum);
    const rem = numerator % weightSum;
    quotients.push(q);
    exactRemainders.push(rem);
    flooredSum += q;
  }

  const remainderMinor = targetAmountMinor - flooredSum;

  const sortedCodes = [...units]
    .map((u) => u.code)
    .sort((a, b) => a.localeCompare(b, 'en'));
  const n = units.length;
  const cycleIndex = options?.cycleIndex ?? building.assessmentRuns.length;
  const rotation = n > 0 ? ((cycleIndex % n) + n) % n : 0;

  const tieRankByIndex = units.map((u) => {
    const baseRank = sortedCodes.indexOf(u.code);
    return (baseRank - rotation + n) % n;
  });

  const order = units
    .map((_, idx) => ({
      idx,
      rem: exactRemainders[idx],
      tieRank: tieRankByIndex[idx],
    }))
    .sort((a, b) => {
      if (a.rem !== b.rem) {
        return b.rem > a.rem ? 1 : -1;
      }
      return a.tieRank - b.tieRank;
    });

  const allocatedMinors = [...quotients];
  for (let i = 0; i < remainderMinor; i++) {
    allocatedMinors[order[i].idx] += 1;
  }

  const rows: AllocationPreviewRow[] = units.map((u, i) => {
    const owner = building.people.find((p) => p.id === u.ownerId);
    const cleanArea = formatCleanDecimal(u.areaSqm, 2);
    const weightedSqm = formatCleanDecimal(
      u.status === 'شاغرة' ? u.areaSqm * 0.7 : u.areaSqm,
      2
    );
    const weightLabel =
      method === 'equal'
        ? '1 حصة متساوية'
        : method === 'area'
          ? `${cleanArea} م²`
          : method === 'ownership'
            ? `${formatCleanDecimal(u.ownershipSharePct, 2)}%`
            : `${cleanArea} م² (${u.status} · وزن ${weightedSqm} م²)`;
    const sharePct =
      (Number(scaledWeights[i]) / Number(weightSum)) * 100;
    return {
      unitId: u.id,
      unitCode: u.code,
      ownerName: owner?.name ?? 'غير محدد',
      weightLabel,
      sharePct,
      amountMinor: allocatedMinors[i],
      amountEgp: minorToEgp(allocatedMinors[i]),
    };
  });

  const totalAllocatedMinor = rows.reduce((s, r) => s + r.amountMinor, 0);
  const nonZeroRows = rows.filter((r) => r.amountMinor > 0);

  return {
    valid: totalAllocatedMinor === targetAmountMinor && nonZeroRows.length > 0,
    canSaveDraft: false,
    errors:
      totalAllocatedMinor === targetAmountMinor
        ? []
        : ['فشل التحقق من حفظ إجمالي التوزيع بالقروش.'],
    rows,
    nonZeroRows,
    targetAmountMinor,
    totalAllocatedMinor,
    varianceMinor: targetAmountMinor - totalAllocatedMinor,
  };
}

/**
 * Compatibility helper returning preview rows when valid (or empty array on invalid non-custom input).
 */
export function computeAllocationPreview(
  building: BuildingData,
  method: AllocationMethod,
  totalAmountEgp: number,
  customAmounts: Record<string, number>,
  options?: { cycleIndex?: number }
): AllocationPreviewRow[] {
  const result = evaluateAllocation(
    building,
    method,
    totalAmountEgp,
    customAmounts,
    options
  );
  return result.rows;
}

/**
 * RCP-003: Per-charge PaymentAllocation status & FIFO settlement ledger.
 * Uses explicit PaymentAllocationRecord rows (non-reversed) plus deterministic FIFO
 * allocation for legacy seeded receipts that have no explicit allocation records.
 */
export interface UnitChargeStatusRow {
  charge: ChargeItem;
  amountMinor: number;
  amountEgp: number;
  paidMinor: number;
  paidEgp: number;
  remainingMinor: number;
  remainingEgp: number;
  status: 'unpaid' | 'partially_paid' | 'paid';
  allocations: PaymentAllocationRecord[];
}

export interface UnitChargeLedger {
  unitId: string;
  charges: UnitChargeStatusRow[];
  totalBilledMinor: number;
  totalAllocatedMinor: number;
  totalRemainingMinor: number;
  unallocatedAdvanceCreditMinor: number;
  unallocatedAdvanceCreditEgp: number;
}

export function computeUnitChargeLedger(
  building: BuildingData,
  unitId: string
): UnitChargeLedger {
  const unitCharges = building.charges
    .filter((c) => c.unitId === unitId)
    .sort((a, b) => {
      const dueCmp = a.dueDate.localeCompare(b.dueDate);
      if (dueCmp !== 0) return dueCmp;
      const periodCmp = a.period.localeCompare(b.period);
      if (periodCmp !== 0) return periodCmp;
      return a.id.localeCompare(b.id);
    });

  const allUnitAllocations = (building.paymentAllocations ?? []).filter(
    (a) => a.unitId === unitId
  );
  const activeAllocations = allUnitAllocations.filter((a) => !a.reversed);

  const explicitByCharge = new Map<string, PaymentAllocationRecord[]>();
  const explicitlyTrackedReceiptIds = new Set<string>();
  for (const a of allUnitAllocations) {
    if (a.receiptId) explicitlyTrackedReceiptIds.add(a.receiptId);
  }
  for (const a of activeAllocations) {
    const list = explicitByCharge.get(a.chargeId) ?? [];
    list.push(a);
    explicitByCharge.set(a.chargeId, list);
  }

  const unitReceipts = building.receipts.filter((r) => r.unitId === unitId);
  const netPaidMinor = unitReceipts.reduce((sum, r) => {
    const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
    return sum + (r.isReversal ? -amt : amt);
  }, 0);

  const receiptById = new Map(unitReceipts.map((r) => [r.id, r]));

  // Legacy receipts are receipts without explicit PaymentAllocation management (e.g., initial seed data).
  let legacyPoolMinor = unitReceipts.reduce((sum, r) => {
    const reversedTarget = r.reversesReceiptId
      ? receiptById.get(r.reversesReceiptId)
      : undefined;
    const isManaged =
      Boolean(r.allocationManaged) ||
      Boolean(reversedTarget?.allocationManaged) ||
      explicitlyTrackedReceiptIds.has(r.id) ||
      Boolean(
        r.reversesReceiptId &&
          explicitlyTrackedReceiptIds.has(r.reversesReceiptId)
      );
    if (isManaged) {
      return sum;
    }
    const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
    return sum + (r.isReversal ? -amt : amt);
  }, 0);
  legacyPoolMinor = Math.max(0, legacyPoolMinor);

  const chargeRows: UnitChargeStatusRow[] = unitCharges.map((charge) => {
    const amountMinor = resolveAmountMinor(charge.amountEgp, charge.amountMinor);
    const chargeAllocs = explicitByCharge.get(charge.id) ?? [];
    const explicitPaid = Math.min(
      amountMinor,
      chargeAllocs.reduce((s, a) => s + a.amountMinor, 0)
    );
    let paidMinor = explicitPaid;

    // Apply legacy seeded receipts FIFO to remaining unpaid portion
    if (legacyPoolMinor > 0 && paidMinor < amountMinor) {
      const legacyApply = Math.min(legacyPoolMinor, amountMinor - paidMinor);
      paidMinor += legacyApply;
      legacyPoolMinor -= legacyApply;
    }

    const remainingMinor = Math.max(0, amountMinor - paidMinor);
    const status: UnitChargeStatusRow['status'] =
      remainingMinor === 0
        ? 'paid'
        : paidMinor > 0
          ? 'partially_paid'
          : 'unpaid';

    return {
      charge,
      amountMinor,
      amountEgp: minorToEgp(amountMinor),
      paidMinor,
      paidEgp: minorToEgp(paidMinor),
      remainingMinor,
      remainingEgp: minorToEgp(remainingMinor),
      status,
      allocations: chargeAllocs,
    };
  });

  const totalBilledMinor = chargeRows.reduce((s, r) => s + r.amountMinor, 0);
  const totalAllocatedMinor = chargeRows.reduce((s, r) => s + r.paidMinor, 0);
  const totalRemainingMinor = chargeRows.reduce((s, r) => s + r.remainingMinor, 0);
  const unallocatedAdvanceCreditMinor = Math.max(
    0,
    netPaidMinor - totalAllocatedMinor
  );

  return {
    unitId,
    charges: chargeRows,
    totalBilledMinor,
    totalAllocatedMinor,
    totalRemainingMinor,
    unallocatedAdvanceCreditMinor,
    unallocatedAdvanceCreditEgp: minorToEgp(unallocatedAdvanceCreditMinor),
  };
}

/**
 * BUD-001: Planned vs Actual Budget Variance Engine (integer minor units).
 * Counts ONLY posted (non-pending, non-rejected) expenses, netting reversals accurately.
 */
export interface BudgetVarianceRow {
  category: string;
  fiscalYear: string;
  budgetLineId?: string;
  notes?: string;
  plannedMinor: number;
  plannedEgp: number;
  actualMinor: number;
  actualEgp: number;
  /** Positive = remaining under budget; Negative = overrun above budget */
  varianceMinor: number;
  varianceEgp: number;
  utilizationPct: number;
  status: 'within_budget' | 'warning' | 'overrun' | 'unbudgeted';
}

export interface BudgetVarianceSummary {
  fiscalYear: string;
  rows: BudgetVarianceRow[];
  totalPlannedMinor: number;
  totalPlannedEgp: number;
  totalActualMinor: number;
  totalActualEgp: number;
  totalVarianceMinor: number;
  totalVarianceEgp: number;
  /** C2: Separate gross savings (sum of positive row variances) so overruns are never masked */
  totalSavingsMinor: number;
  totalSavingsEgp: number;
  /** C2: Separate gross overrun (sum of absolute negative row variances) */
  totalOverrunMinor: number;
  totalOverrunEgp: number;
  utilizationPct: number;
  overrunCount: number;
  warningCount: number;
}

export function computeBudgetVariance(
  building: BuildingData,
  fiscalYear?: string
): BudgetVarianceSummary {
  const year = fiscalYear?.trim() || getTodayIsoDate().slice(0, 4);
  const lines: BudgetLine[] = (building.budgetLines ?? []).filter(
    (b) => b.fiscalYear === year
  );

  const actualByCategory = new Map<string, number>();
  for (const e of building.incomeExpenses) {
    if (e.type !== 'مصروف') continue;
    if (!isPostedIncomeExpense(e)) continue;
    if (e.date.slice(0, 4) !== year) continue;
    const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
    const signed = e.isReversal ? -amt : amt;
    actualByCategory.set(
      e.category,
      (actualByCategory.get(e.category) ?? 0) + signed
    );
  }

  const seenCategories = new Set<string>();
  const rows: BudgetVarianceRow[] = [];

  for (const line of lines) {
    seenCategories.add(line.category);
    const plannedMinor = resolveAmountMinor(line.plannedEgp, line.plannedMinor);
    const actualMinor = Math.max(0, actualByCategory.get(line.category) ?? 0);
    const varianceMinor = plannedMinor - actualMinor;
    const utilizationPct =
      plannedMinor > 0 ? (actualMinor / plannedMinor) * 100 : 0;
    const status: BudgetVarianceRow['status'] =
      actualMinor > plannedMinor
        ? 'overrun'
        : utilizationPct >= 85
          ? 'warning'
          : 'within_budget';

    rows.push({
      category: line.category,
      fiscalYear: year,
      budgetLineId: line.id,
      notes: line.notes,
      plannedMinor,
      plannedEgp: minorToEgp(plannedMinor),
      actualMinor,
      actualEgp: minorToEgp(actualMinor),
      varianceMinor,
      varianceEgp: minorToEgp(varianceMinor),
      utilizationPct,
      status,
    });
  }

  // Include posted expense categories that have no planned budget line yet
  for (const [category, rawActual] of actualByCategory.entries()) {
    if (seenCategories.has(category)) continue;
    const actualMinor = Math.max(0, rawActual);
    if (actualMinor === 0) continue;
    rows.push({
      category,
      fiscalYear: year,
      plannedMinor: 0,
      plannedEgp: 0,
      actualMinor,
      actualEgp: minorToEgp(actualMinor),
      varianceMinor: -actualMinor,
      varianceEgp: minorToEgp(-actualMinor),
      utilizationPct: 100,
      status: 'unbudgeted',
    });
  }

  const totalPlannedMinor = rows.reduce((s, r) => s + r.plannedMinor, 0);
  const totalActualMinor = rows.reduce((s, r) => s + r.actualMinor, 0);
  const totalVarianceMinor = totalPlannedMinor - totalActualMinor;
  const totalSavingsMinor = rows.reduce(
    (s, r) => s + (r.varianceMinor > 0 ? r.varianceMinor : 0),
    0
  );
  const totalOverrunMinor = rows.reduce(
    (s, r) => s + (r.varianceMinor < 0 ? -r.varianceMinor : 0),
    0
  );
  const utilizationPct =
    totalPlannedMinor > 0 ? (totalActualMinor / totalPlannedMinor) * 100 : 0;

  return {
    fiscalYear: year,
    rows,
    totalPlannedMinor,
    totalPlannedEgp: minorToEgp(totalPlannedMinor),
    totalActualMinor,
    totalActualEgp: minorToEgp(totalActualMinor),
    totalVarianceMinor,
    totalVarianceEgp: minorToEgp(totalVarianceMinor),
    totalSavingsMinor,
    totalSavingsEgp: minorToEgp(totalSavingsMinor),
    totalOverrunMinor,
    totalOverrunEgp: minorToEgp(totalOverrunMinor),
    utilizationPct,
    overrunCount: rows.filter(
      (r) => r.status === 'overrun' || r.status === 'unbudgeted'
    ).length,
    warningCount: rows.filter((r) => r.status === 'warning').length,
  };
}
