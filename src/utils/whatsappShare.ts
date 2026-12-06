/**
 * MK Building Manager — WhatsApp Share & Formatted Arabic Export Helpers
 *
 * Builds clean, trustworthy, plain-language Arabic WhatsApp summaries for:
 *  - Official sequential payment receipts
 *  - Single-unit account statements
 *  - Consolidated multi-unit owner statements
 *  - Building QR / Code invitations
 *
 * Uses canonical `https://wa.me/...` links (rendered via `<a target="_blank" rel="noopener noreferrer">`,
 * avoiding `window.open` inside sandboxed iframes) plus clipboard copy fallback.
 */

export function normalizeWhatsAppPhone(rawPhone?: string, defaultCountryCode = '20'): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) {
    // Egyptian local mobile/landline (e.g. 010xxxxxxxx -> 2010xxxxxxxx)
    digits = `${defaultCountryCode}${digits.slice(1)}`;
  }
  return /^\d{8,15}$/.test(digits) ? digits : '';
}

export function buildWhatsAppShareUrl(message: string, phone?: string): string {
  const normalized = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message.trim());
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export async function copyShareText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function fmtAmount(amount: number, currency: string): string {
  return `${Math.round(amount).toLocaleString('en-US')} ${currency}`;
}

export function buildReceiptWhatsAppMessage(params: {
  buildingName: string;
  receiptNumber: string;
  unitNumber: string;
  payerName: string;
  amount: number;
  currency: string;
  paymentDate: string;
  paymentMethodLabel: string;
  referenceNumber?: string;
  allocatedSummary?: string[];
  advanceCreditAdded?: number;
  remainingBalance?: number;
}): string {
  const lines: string[] = [
    `✅ *إيصال سداد رسمي — ${params.buildingName}*`,
    `رقم الإيصال: *${params.receiptNumber}*`,
    `التاريخ: ${params.paymentDate}`,
    `الوحدة: شقة ${params.unitNumber}`,
    `المُسدِّد: ${params.payerName}`,
    `المبلغ المدفوع: *${fmtAmount(params.amount, params.currency)}*`,
    `طريقة الدفع: ${params.paymentMethodLabel}`,
  ];
  if (params.referenceNumber) {
    lines.push(`رقم المرجع: ${params.referenceNumber}`);
  }
  if (params.allocatedSummary && params.allocatedSummary.length > 0) {
    lines.push('');
    lines.push('📌 *تفاصيل التوزيع:*');
    for (const item of params.allocatedSummary.slice(0, 6)) {
      lines.push(`• ${item}`);
    }
  }
  if (params.advanceCreditAdded && params.advanceCreditAdded > 0) {
    lines.push(`• رصيد مقدم مضاف للوحدة: ${fmtAmount(params.advanceCreditAdded, params.currency)}`);
  }
  if (typeof params.remainingBalance === 'number') {
    lines.push('');
    lines.push(
      params.remainingBalance > 0
        ? `الرصيد المتبقي على الوحدة: *${fmtAmount(params.remainingBalance, params.currency)}*`
        : '✨ حساب الوحدة خالص بالكامل — شكرًا لالتزامكم.'
    );
  }
  lines.push('— إدارة اتحاد الملاك (MK Building Manager)');
  return lines.join('\n');
}

export function buildUnitStatementWhatsAppMessage(params: {
  buildingName: string;
  unitNumber: string;
  ownerName: string;
  asOfDate: string;
  currency: string;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  advanceCredit: number;
  unpaidItems?: Array<{ title: string; dueDate: string; remaining: number }>;
}): string {
  const lines: string[] = [
    `📄 *كشف حساب وحدة — ${params.buildingName}*`,
    `الوحدة: *شقة ${params.unitNumber}*`,
    `المالك / الساكن: ${params.ownerName}`,
    `تاريخ الكشف: ${params.asOfDate}`,
    '━━━━━━━━━━━━━━━━',
    `إجمالي المطالبات: ${fmtAmount(params.totalBilled, params.currency)}`,
    `إجمالي المسدد: ${fmtAmount(params.totalPaid, params.currency)}`,
    params.outstandingBalance > 0
      ? `🔴 *المطلوب سداده الآن: ${fmtAmount(params.outstandingBalance, params.currency)}*`
      : '🟢 *حالة الحساب: خالص بالكامل (0 متأخرات)*',
  ];
  if (params.advanceCredit > 0) {
    lines.push(`💰 رصيد مقدم لك: ${fmtAmount(params.advanceCredit, params.currency)}`);
  }
  if (params.unpaidItems && params.unpaidItems.length > 0) {
    lines.push('');
    lines.push('📌 *البنود المستحقة:*');
    for (const item of params.unpaidItems.slice(0, 8)) {
      lines.push(`• ${item.title} (${item.dueDate}): ${fmtAmount(item.remaining, params.currency)}`);
    }
  }
  lines.push('— إدارة اتحاد الملاك (MK Building Manager)');
  return lines.join('\n');
}

export function buildConsolidatedOwnerWhatsAppMessage(params: {
  buildingName: string;
  ownerName: string;
  asOfDate: string;
  currency: string;
  units: Array<{ unitNumber: string; outstanding: number; advanceCredit: number }>;
  totalOutstanding: number;
  totalAdvanceCredit: number;
}): string {
  const lines: string[] = [
    `📊 *كشف حساب مجمّع للمالك — ${params.buildingName}*`,
    `المالك: *${params.ownerName}*`,
    `عدد الوحدات: ${params.units.length}`,
    `تاريخ الكشف: ${params.asOfDate}`,
    '━━━━━━━━━━━━━━━━',
  ];
  for (const u of params.units) {
    const status =
      u.outstanding > 0
        ? `مطلوب ${fmtAmount(u.outstanding, params.currency)}`
        : u.advanceCredit > 0
          ? `خالص (+مقدم ${fmtAmount(u.advanceCredit, params.currency)})`
          : 'خالص';
    lines.push(`• شقة ${u.unitNumber}: ${status}`);
  }
  lines.push('━━━━━━━━━━━━━━━━');
  lines.push(
    params.totalOutstanding > 0
      ? `🔴 *إجمالي المطلوب سداده: ${fmtAmount(params.totalOutstanding, params.currency)}*`
      : '🟢 *جميع الوحدات خالصة بالكامل*'
  );
  if (params.totalAdvanceCredit > 0) {
    lines.push(`💰 إجمالي الرصيد المقدم: ${fmtAmount(params.totalAdvanceCredit, params.currency)}`);
  }
  lines.push('— إدارة اتحاد الملاك (MK Building Manager)');
  return lines.join('\n');
}

export function buildInviteJoinUrl(
  buildingId: string,
  inviteCode: string,
  sovereignDeliveryCode?: string
): string {
  const cleanBuilding = buildingId.trim();
  const cleanCode = inviteCode.trim();
  if (typeof window === 'undefined') {
    const cfgPart = sovereignDeliveryCode
      ? `&cfg=${encodeURIComponent(sovereignDeliveryCode)}`
      : '';
    return `https://app.mkbuilding.com/?b=${encodeURIComponent(cleanBuilding)}&c=${encodeURIComponent(cleanCode)}${cfgPart}`;
  }
  const baseUrl = new URL('./', window.location.href);
  baseUrl.search = '';
  baseUrl.hash = '';
  baseUrl.searchParams.set('b', cleanBuilding);
  baseUrl.searchParams.set('c', cleanCode);
  if (sovereignDeliveryCode) {
    baseUrl.searchParams.set('cfg', sovereignDeliveryCode);
  }
  return baseUrl.toString();
}

export function buildInviteWhatsAppMessage(params: {
  buildingName: string;
  roleLabel: string;
  unitLabel?: string;
  inviteCode: string;
  joinUrl: string;
  expiresAt?: string;
}): string {
  const lines: string[] = [
    `🏢 *دعوة للانضمام إلى تطبيق ${params.buildingName}*`,
    `الصفة: *${params.roleLabel}*`,
  ];
  if (params.unitLabel) {
    lines.push(`الوحدة: ${params.unitLabel}`);
  }
  lines.push('');
  lines.push(`🔑 كود الدعوة: *${params.inviteCode}*`);
  lines.push(`🔗 رابط الانضمام المباشر:\n${params.joinUrl}`);
  if (params.expiresAt) {
    lines.push(`⏳ صالح حتى: ${params.expiresAt}`);
  }
  lines.push('');
  lines.push('افتح الرابط أو امسح كود الـ QR لمتابعة كشف حسابك، الإيصالات، الإعلانات، والتصويت بسهولة.');
  return lines.join('\n');
}
