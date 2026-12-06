import type { BuildingData } from '../types';
import {
  computeBudgetVariance,
  computeBuildingSummary,
  computeOwnerConsolidated,
  computeUnitChargeLedger,
  computeUnitFinancials,
  formatMinorExport,
  getTodayIsoDate,
  isPostedIncomeExpense,
  resolveAmountMinor,
} from './calculations';

/**
 * RPT-003: Real downloadable CSV (UTF-8 BOM, RFC-4180, formula-injection neutralized)
 * and Multi-Sheet Excel SpreadsheetML (.xls XML) exporters for DEMO financial reports.
 * All monetary amounts are exported using exact integer minor units (2 decimals, e.g., 20749.25).
 */

const UTF8_BOM = '\uFEFF';
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: string | number | null | undefined, isNumeric = false): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const treatAsNumeric = isNumeric || typeof value === 'number';
  // Neutralize CSV formula injection (DDE / spreadsheet macro attacks) on text cells
  const safe = !treatAsNumeric && FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsv(rows: Array<Array<{ value: string | number; numeric?: boolean }>>): string {
  const lines = rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell.value, Boolean(cell.numeric))).join(',')
  );
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

function txt(value: string | number): { value: string | number; numeric: false } {
  return { value, numeric: false };
}

function num(minor: number): { value: string; numeric: true } {
  return { value: formatMinorExport(minor), numeric: true };
}

export function buildFinancialSummaryCsv(building: BuildingData): string {
  const s = computeBuildingSummary(building);
  const cur = building.currency ?? 'EGP';
  const rows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    [txt('البند المالي'), txt('رمز الحساب'), txt(`القيمة (${cur})`)],
    [txt('الصندوق النقدي'), txt('1010'), num(s.cashMinor)],
    [txt('الحساب البنكي الجاري'), txt('1020'), num(s.bankMinor)],
    [txt('صندوق الاحتياطي الرأسمالي'), txt('3020'), num(s.reserveMinor)],
    [txt('إجمالي السيولة المتاحة'), txt('TOTAL-LIQ'), num(s.totalLiquidityMinor)],
    [txt('إجمالي المطالبات المفوترة'), txt('4010/4020'), num(s.totalBilledMinor)],
    [txt('إجمالي التحصيلات المعتمدة'), txt('RCP-NET'), num(s.totalCollectedMinor)],
    [txt('إجمالي المتأخرات المستحقة (ذمم الوحدات)'), txt('1200'), num(s.grossReceivablesMinor)],
    [txt('الدفعات المقدمة والأرصدة الدائنة للوحدات'), txt('2100'), num(s.advanceCreditsMinor)],
    [txt('إجمالي المصروفات المرحّلة'), txt('5000'), num(s.totalExpensesMinor)],
    [txt('إجمالي الإيرادات المتنوعة المرحّلة'), txt('4090'), num(s.totalMiscIncomeMinor)],
  ];
  return buildCsv(rows);
}

export function buildUnitReceivablesCsv(building: BuildingData): string {
  const cur = building.currency ?? 'EGP';
  const rows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    [
      txt('رمز الوحدة'),
      txt('النوع'),
      txt('المالك'),
      txt('المساحة (م²)'),
      txt('نسبة الملكية (%)'),
      txt(`إجمالي المطالبات (${cur})`),
      txt(`إجمالي المسدد (${cur})`),
      txt(`المتأخرات المستحقة 1200 (${cur})`),
      txt(`الدفعات المقدمة 2100 (${cur})`),
    ],
  ];

  let sumBilled = 0;
  let sumPaid = 0;
  let sumRec = 0;
  let sumAdv = 0;

  for (const unit of building.units) {
    const fin = computeUnitFinancials(building, unit.id);
    if (!fin) continue;
    sumBilled += fin.totalBilledMinor;
    sumPaid += fin.totalPaidMinor;
    sumRec += fin.receivableDueMinor;
    sumAdv += fin.advanceCreditMinor;
    rows.push([
      txt(unit.code),
      txt(unit.type),
      txt(fin.owner?.name ?? '—'),
      { value: unit.areaSqm, numeric: true },
      { value: unit.ownershipSharePct, numeric: true },
      num(fin.totalBilledMinor),
      num(fin.totalPaidMinor),
      num(fin.receivableDueMinor),
      num(fin.advanceCreditMinor),
    ]);
  }

  rows.push([
    txt('الإجمالي'),
    txt(''),
    txt(''),
    txt(''),
    txt(''),
    num(sumBilled),
    num(sumPaid),
    num(sumRec),
    num(sumAdv),
  ]);

  return buildCsv(rows);
}

export function buildUnitStatementCsv(building: BuildingData, unitId: string): string {
  const fin = computeUnitFinancials(building, unitId);
  const chargeLedger = computeUnitChargeLedger(building, unitId);
  const cur = building.currency ?? 'EGP';
  const rows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    [
      txt('نوع السطر'),
      txt('التاريخ'),
      txt('الفترة'),
      txt('البيان / المرجع'),
      txt(`المبلغ (${cur})`),
      txt(`المسدد على البند (${cur})`),
      txt(`المتبقي على البند (${cur})`),
      txt('الحالة'),
    ],
  ];

  for (const row of chargeLedger.charges) {
    rows.push([
      txt('مطالبة'),
      txt(row.charge.dueDate),
      txt(row.charge.period),
      txt(row.charge.title),
      num(row.amountMinor),
      num(row.paidMinor),
      num(row.remainingMinor),
      txt(
        row.status === 'paid'
          ? 'مسدد بالكامل'
          : row.status === 'partially_paid'
            ? 'سداد جزئي'
            : 'غير مسدد'
      ),
    ]);
  }

  for (const r of building.receipts.filter((x) => x.unitId === unitId)) {
    const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
    rows.push([
      txt(r.isReversal ? 'عكس إيصال' : 'إيصال سداد'),
      txt(r.issuedAt),
      txt(r.period),
      txt(`${r.receiptNumber} (${r.method})`),
      num(r.isReversal ? -amt : amt),
      txt(''),
      txt(''),
      txt(
        r.isReversal
          ? 'قيد عكسي'
          : r.reversedByReceiptId
            ? 'معكوس'
            : 'معتمد'
      ),
    ]);
  }

  if (fin) {
    rows.push([
      txt('ملخص الوحدة'),
      txt(getTodayIsoDate()),
      txt(fin.unit.code),
      txt(fin.owner?.name ?? '—'),
      num(fin.totalBilledMinor),
      num(fin.totalPaidMinor),
      num(fin.receivableDueMinor),
      txt(`دفعات مقدمة 2100: ${formatMinorExport(fin.advanceCreditMinor)}`),
    ]);
  }

  return buildCsv(rows);
}

export function buildOwnerStatementCsv(building: BuildingData, ownerId: string): string {
  const cons = computeOwnerConsolidated(building, ownerId);
  const cur = building.currency ?? 'EGP';
  const rows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    [
      txt('رمز الوحدة'),
      txt('النوع'),
      txt(`المطالبات (${cur})`),
      txt(`المسدد (${cur})`),
      txt(`المستحق 1200 (${cur})`),
      txt(`الدفعات المقدمة 2100 (${cur})`),
    ],
  ];

  if (cons) {
    for (const u of cons.units) {
      rows.push([
        txt(u.unit.code),
        txt(u.unit.type),
        num(u.totalBilledMinor),
        num(u.totalPaidMinor),
        num(u.receivableDueMinor),
        num(u.advanceCreditMinor),
      ]);
    }
    rows.push([
      txt(`إجمالي المالك: ${cons.owner.name}`),
      txt(`${cons.units.length} وحدة`),
      num(cons.totalBilledMinor),
      num(cons.totalPaidMinor),
      num(cons.grossReceivablesMinor),
      num(cons.advanceCreditsMinor),
    ]);
  }

  return buildCsv(rows);
}

export function buildExpensesCsv(building: BuildingData): string {
  const cur = building.currency ?? 'EGP';
  const rows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    [
      txt('المرجع'),
      txt('التاريخ'),
      txt('النوع'),
      txt('الحالة'),
      txt('البند'),
      txt('البيان'),
      txt('الحساب'),
      txt(`المبلغ الصافي (${cur})`),
    ],
  ];

  let netExpenses = 0;
  let netMisc = 0;

  for (const e of building.incomeExpenses) {
    const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
    const posted = isPostedIncomeExpense(e);
    const signed = e.isReversal ? -amt : amt;
    if (posted) {
      if (e.type === 'مصروف') netExpenses += signed;
      else netMisc += signed;
    }
    rows.push([
      txt(e.reference),
      txt(e.date),
      txt(e.isReversal ? `عكس ${e.type}` : e.type),
      txt(
        e.status === 'pending_approval'
          ? 'بانتظار الاعتماد'
          : e.status === 'rejected'
            ? 'مرفوض'
            : e.reversedByEntryId
              ? 'معكوس'
              : 'مرحّل'
      ),
      txt(e.category),
      txt(e.description),
      txt(building.accountMeta[e.accountId].label),
      num(posted ? signed : 0),
    ]);
  }

  rows.push([
    txt('صافي المصروفات المرحّلة'),
    txt(''),
    txt('مصروف'),
    txt(''),
    txt(''),
    txt(''),
    txt(''),
    num(netExpenses),
  ]);
  rows.push([
    txt('صافي الإيرادات المتنوعة المرحّلة'),
    txt(''),
    txt('إيراد متنوع'),
    txt(''),
    txt(''),
    txt(''),
    txt(''),
    num(netMisc),
  ]);

  return buildCsv(rows);
}

export function buildBudgetVarianceCsv(building: BuildingData, fiscalYear?: string): string {
  const bv = computeBudgetVariance(building, fiscalYear);
  const cur = building.currency ?? 'EGP';
  const rows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    [
      txt('السنة المالية'),
      txt('البند'),
      txt(`المخطط (${cur})`),
      txt(`الفعلي المرحّل (${cur})`),
      txt(`المتبقي / التجاوز (${cur})`),
      txt('نسبة التنفيذ (%)'),
      txt('الحالة'),
    ],
  ];

  for (const r of bv.rows) {
    rows.push([
      txt(r.fiscalYear),
      txt(r.category),
      num(r.plannedMinor),
      num(r.actualMinor),
      num(r.varianceMinor),
      { value: r.utilizationPct.toFixed(2), numeric: true },
      txt(
        r.status === 'overrun'
          ? 'تجاوز الميزانية'
          : r.status === 'unbudgeted'
            ? 'مصروف خارج الميزانية'
            : r.status === 'warning'
              ? 'قرب الحد'
              : 'ضمن الميزانية'
      ),
    ]);
  }

  rows.push([
    txt(bv.fiscalYear),
    txt('الإجمالي'),
    num(bv.totalPlannedMinor),
    num(bv.totalActualMinor),
    num(bv.totalVarianceMinor),
    { value: bv.utilizationPct.toFixed(2), numeric: true },
    txt(`تجاوزات: ${bv.overrunCount}`),
  ]);

  return buildCsv(rows);
}

function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlWorksheet(
  name: string,
  headers: string[],
  dataRows: Array<Array<{ value: string | number; numeric?: boolean }>>
): string {
  const safeName = escapeXml(name.slice(0, 31));
  const headerXml = `<Row>${headers
    .map((h) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('')}</Row>`;
  const bodyXml = dataRows
    .map(
      (row) =>
        `<Row>${row
          .map((cell) =>
            cell.numeric
              ? `<Cell><Data ss:Type="Number">${escapeXml(cell.value)}</Data></Cell>`
              : `<Cell><Data ss:Type="String">${escapeXml(cell.value)}</Data></Cell>`
          )
          .join('')}</Row>`
    )
    .join('\n');

  return `<Worksheet ss:Name="${safeName}" ss:RightToLeft="1"><Table>\n${headerXml}\n${bodyXml}\n</Table></Worksheet>`;
}

/**
 * Generates a real multi-sheet Microsoft Excel SpreadsheetML (.xls) XML workbook
 * opening natively in Microsoft Excel & LibreOffice Calc with RTL Arabic sheets and exact numeric cells.
 */
export function buildFinancialWorkbookExcelXml(
  building: BuildingData,
  fiscalYear?: string
): string {
  const s = computeBuildingSummary(building);
  const bv = computeBudgetVariance(building, fiscalYear);
  const cur = building.currency ?? 'EGP';

  const sheet1 = xmlWorksheet(
    'الملخص المالي',
    ['البند المالي', 'رمز الحساب', `القيمة (${cur})`],
    [
      [txt('العقار'), txt(building.name), txt(getTodayIsoDate())],
      [txt('الصندوق النقدي'), txt('1010'), num(s.cashMinor)],
      [txt('الحساب البنكي الجاري'), txt('1020'), num(s.bankMinor)],
      [txt('صندوق الاحتياطي الرأسمالي'), txt('3020'), num(s.reserveMinor)],
      [txt('إجمالي السيولة المتاحة'), txt('TOTAL-LIQ'), num(s.totalLiquidityMinor)],
      [txt('إجمالي المطالبات'), txt('4010/4020'), num(s.totalBilledMinor)],
      [txt('إجمالي التحصيلات'), txt('RCP-NET'), num(s.totalCollectedMinor)],
      [txt('المتأخرات المستحقة (1200)'), txt('1200'), num(s.grossReceivablesMinor)],
      [txt('الدفعات المقدمة (2100)'), txt('2100'), num(s.advanceCreditsMinor)],
      [txt('صافي المصروفات المرحّلة'), txt('5000'), num(s.totalExpensesMinor)],
      [txt('صافي الإيرادات المتنوعة'), txt('4090'), num(s.totalMiscIncomeMinor)],
    ]
  );

  const unitRows: Array<Array<{ value: string | number; numeric?: boolean }>> = [];
  for (const unit of building.units) {
    const fin = computeUnitFinancials(building, unit.id);
    if (!fin) continue;
    unitRows.push([
      txt(unit.code),
      txt(fin.owner?.name ?? '—'),
      num(fin.totalBilledMinor),
      num(fin.totalPaidMinor),
      num(fin.receivableDueMinor),
      num(fin.advanceCreditMinor),
    ]);
  }
  const sheet2 = xmlWorksheet(
    'ذمم الوحدات',
    ['الوحدة', 'المالك', `المطالبات (${cur})`, `المسدد (${cur})`, 'المتأخرات 1200', 'دفعات مقدمة 2100'],
    unitRows
  );

  const expRows: Array<Array<{ value: string | number; numeric?: boolean }>> =
    building.incomeExpenses.map((e) => {
      const amt = resolveAmountMinor(e.amountEgp, e.amountMinor);
      const posted = isPostedIncomeExpense(e);
      const signed = e.isReversal ? -amt : amt;
      return [
        txt(e.reference),
        txt(e.date),
        txt(e.type),
        txt(e.status ?? 'posted'),
        txt(e.category),
        txt(e.description),
        num(posted ? signed : 0),
      ];
    });
  const sheet3 = xmlWorksheet(
    'المصروفات والإيرادات',
    ['المرجع', 'التاريخ', 'النوع', 'الحالة', 'البند', 'البيان', `الأثر المالي (${cur})`],
    expRows
  );

  const budgetRows: Array<Array<{ value: string | number; numeric?: boolean }>> = [
    ...bv.rows.map((r) => [
      txt(r.fiscalYear),
      txt(r.category),
      num(r.plannedMinor),
      num(r.actualMinor),
      num(r.varianceMinor),
      { value: Number(r.utilizationPct.toFixed(2)), numeric: true },
      txt(r.status),
    ]),
    [
      txt(bv.fiscalYear),
      txt('الإجمالي'),
      num(bv.totalPlannedMinor),
      num(bv.totalActualMinor),
      num(bv.totalVarianceMinor),
      { value: Number(bv.utilizationPct.toFixed(2)), numeric: true },
      txt(`تجاوزات: ${bv.overrunCount}`),
    ],
  ];
  const sheet4 = xmlWorksheet(
    'الميزانية مقابل الفعلي',
    ['السنة', 'البند', `المخطط (${cur})`, `الفعلي (${cur})`, `الفرق (${cur})`, 'النسبة %', 'الحالة'],
    budgetRows
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Arial" ss:Size="10"/></Style>
  <Style ss:ID="hdr"><Font ss:FontName="Arial" ss:Size="10" ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style>
 </Styles>
 ${sheet1}
 ${sheet2}
 ${sheet3}
 ${sheet4}
</Workbook>`;
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
