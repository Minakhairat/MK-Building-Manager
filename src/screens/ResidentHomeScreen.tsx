import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileText,
  Home,
  Megaphone,
  MessageCircle,
  Send,
  ShieldCheck,
  Upload,
  Vote,
  Wrench,
  X,
} from 'lucide-react';
import type { BuildingData, DemoRole, FinancialAccountId, ScreenId } from '../types';
import {
  computeOwnerConsolidated,
  computeUnitChargeLedger,
  computeUnitFinancials,
  formatEgp,
  getTodayIsoDate,
} from '../utils/calculations';
import {
  buildUnitStatementWhatsAppMessage,
  buildWhatsAppShareUrl,
  copyShareText,
} from '../utils/whatsappShare';
import { validatePaymentProofFile } from '../services/tenantLiveRepository';

/**
 * MK Building Manager — Banking-Grade Simple Home View ("ملخصي")
 *
 * Designed for all ages: ultra-clear single-focus balance card, one dominant CTA,
 * plain Arabic labels, strict Owner vs Tenant data separation, and 1-click WhatsApp sharing.
 */

interface ResidentHomeScreenProps {
  building: BuildingData;
  activeRole: DemoRole;
  allowedUnitIds?: string[];
  selectedUnitId: string;
  onSelectUnit: (unitId: string) => void;
  onNavigate: (screen: ScreenId) => void;
  onOpenUnitStatement: (unitId: string) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
  onSubmitPaymentProof: (payload: {
    unitId: string;
    ownerId: string;
    amountEgp: number;
    method: 'تحويل بنكي' | 'إنستاباي' | 'نقدي للصندوق';
    referenceNumber: string;
    accountId: FinancialAccountId;
    notes?: string;
    proofFile?: File | null;
  }) => void;
}

export const ResidentHomeScreen: React.FC<ResidentHomeScreenProps> = ({
  building,
  activeRole,
  allowedUnitIds,
  selectedUnitId,
  onSelectUnit,
  onNavigate,
  onOpenUnitStatement,
  onOpenOwnerStatement,
  onSubmitPaymentProof,
}) => {
  const isTenant = activeRole === 'مستأجر';

  // Pick appropriate visible units based on role & explicit scope
  const visibleUnits = useMemo(() => {
    if (allowedUnitIds && allowedUnitIds.length > 0) {
      const scoped = building.units.filter((u) => allowedUnitIds.includes(u.id));
      if (scoped.length > 0) return scoped;
    }
    if (isTenant) {
      const leased = building.units.filter((u) => u.status === 'مؤجرة' || Boolean(u.tenantId));
      return leased.length > 0 ? leased : building.units.slice(0, 1);
    }
    const primaryOwnerId = building.units[0]?.ownerId;
    const owned = primaryOwnerId
      ? building.units.filter((u) => u.ownerId === primaryOwnerId)
      : [];
    return owned.length > 0 ? owned : building.units.slice(0, 1);
  }, [building.units, isTenant, allowedUnitIds]);

  const activeUnit =
    visibleUnits.find((u) => u.id === selectedUnitId) ?? visibleUnits[0] ?? building.units[0];

  const [showPayModal, setShowPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'إنستاباي' | 'تحويل بنكي' | 'نقدي للصندوق'>('إنستاباي');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payFieldErrors, setPayFieldErrors] = useState<{ amount?: string; ref?: string }>({});
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    };
  }, [proofPreviewUrl]);

  const unitFin = activeUnit ? computeUnitFinancials(building, activeUnit.id) : null;
  const chargeLedger = activeUnit ? computeUnitChargeLedger(building, activeUnit.id) : null;
  const ownerConsolidated =
    !isTenant && activeUnit
      ? computeOwnerConsolidated(building, activeUnit.ownerId)
      : null;

  // Strict Tenant filtering: exclude owner-only special capital assessments ('تسوية خاصة')
  const visibleCharges = useMemo(() => {
    if (!chargeLedger) return [];
    if (!isTenant) return chargeLedger.charges;
    return chargeLedger.charges.filter((row) => row.charge.category !== 'تسوية خاصة');
  }, [chargeLedger, isTenant]);

  const visibleOutstandingEgp = useMemo(() => {
    if (!unitFin) return 0;
    if (!isTenant) return unitFin.balanceDueEgp;
    return visibleCharges.reduce((sum, row) => sum + row.remainingEgp, 0);
  }, [unitFin, isTenant, visibleCharges]);

  const visibleTotalBilledEgp = useMemo(() => {
    if (!unitFin) return 0;
    if (!isTenant) return unitFin.totalBilledEgp;
    return visibleCharges.reduce((sum, row) => sum + row.amountEgp, 0);
  }, [unitFin, isTenant, visibleCharges]);

  const visibleTotalPaidEgp = useMemo(() => {
    if (!unitFin) return 0;
    if (!isTenant) return unitFin.totalPaidEgp;
    return visibleCharges.reduce((sum, row) => sum + row.paidEgp, 0);
  }, [unitFin, isTenant, visibleCharges]);

  const residentName = useMemo(() => {
    if (!activeUnit) return 'ساكن';
    if (isTenant && activeUnit.tenantId) {
      return building.people.find((p) => p.id === activeUnit.tenantId)?.name ?? 'المستأجر المقيم';
    }
    return building.people.find((p) => p.id === activeUnit.ownerId)?.name ?? 'مالك الوحدة';
  }, [activeUnit, building.people, isTenant]);

  const residentPhone = useMemo(() => {
    if (!activeUnit) return '';
    const personId = isTenant && activeUnit.tenantId ? activeUnit.tenantId : activeUnit.ownerId;
    return building.people.find((p) => p.id === personId)?.phone ?? '';
  }, [activeUnit, building.people, isTenant]);

  const recentReceipts = useMemo(() => {
    if (!activeUnit) return [];
    return [...building.receipts]
      .filter((r) => r.unitId === activeUnit.id && !r.isReversal)
      .reverse()
      .slice(0, 4);
  }, [building.receipts, activeUnit]);

  const pendingSubmissions = useMemo(() => {
    if (!activeUnit) return [];
    return building.paymentSubmissions.filter(
      (s) => s.unitId === activeUnit.id && s.status === 'قيد المراجعة'
    );
  }, [building.paymentSubmissions, activeUnit]);

  const openMotions = building.meetings.filter((m) => m.status === 'التصويت مفتوح');

  const whatsappMessage = activeUnit
    ? buildUnitStatementWhatsAppMessage({
        buildingName: building.name,
        unitNumber: activeUnit.code,
        ownerName: residentName,
        asOfDate: getTodayIsoDate(),
        currency: 'ج.م',
        totalBilled: visibleTotalBilledEgp,
        totalPaid: visibleTotalPaidEgp,
        outstandingBalance: visibleOutstandingEgp,
        advanceCredit: isTenant ? 0 : unitFin?.advanceCreditEgp ?? 0,
        unpaidItems: visibleCharges
          .filter((c) => c.remainingEgp > 0)
          .map((c) => ({
            title: c.charge.title,
            dueDate: c.charge.dueDate,
            remaining: c.remainingEgp,
          })),
      })
    : '';

  const whatsappHref = buildWhatsAppShareUrl(whatsappMessage, residentPhone);

  const clearProofSelection = () => {
    if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    setProofPreviewUrl(null);
    setProofFile(null);
    setProofError(null);
  };

  const handleOpenPayModal = () => {
    setPayAmount(visibleOutstandingEgp > 0 ? String(Math.round(visibleOutstandingEgp)) : '');
    setPayRef('');
    setPayNotes('');
    setPayFieldErrors({});
    clearProofSelection();
    setShowPayModal(true);
  };

  const handleProofFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    clearProofSelection();
    if (!file) return;
    const check = validatePaymentProofFile(file);
    if (!check.ok) {
      setProofError(check.error);
      return;
    }
    setProofFile(file);
    if (file.type.startsWith('image/')) {
      setProofPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleSubmitProof = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUnit) return;
    const num = Number(payAmount);
    const errors: { amount?: string; ref?: string } = {};
    if (!Number.isFinite(num) || num <= 0) {
      errors.amount = 'يرجى إدخال مبلغ صحيح أكبر من صفر.';
    }
    if (!payRef.trim()) {
      errors.ref = 'يرجى إدخال رقم المرجع أو العملية.';
    }
    if (errors.amount || errors.ref) {
      setPayFieldErrors(errors);
      return;
    }
    setPayFieldErrors({});
    onSubmitPaymentProof({
      unitId: activeUnit.id,
      ownerId: activeUnit.ownerId,
      amountEgp: num,
      method: payMethod,
      referenceNumber: payRef.trim(),
      accountId: payMethod === 'نقدي للصندوق' ? 'cash' : 'bank',
      notes: payNotes.trim() || undefined,
      proofFile,
    });
    clearProofSelection();
    setShowPayModal(false);
    setFeedback(
      `تم إرسال إثبات السداد بمبلغ ${formatEgp(num)}${proofFile ? ' مع المرفق' : ''} بنجاح. سيقوم أمين الصندوق بمراجعته وإصدار الإيصال الرسمي لك.`
    );
  };

  const handleCopySummary = async () => {
    const ok = await copyShareText(whatsappMessage);
    if (ok) {
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2500);
    }
  };

  if (!activeUnit) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-slate-600">
        لا توجد وحدات مسجلة في هذا العقار حالياً.
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6 pb-8">
      {/* Greeting & Unit Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">
            {building.name} · {isTenant ? 'حساب مستأجر' : 'حساب مالك وحدة'}
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5 truncate">
            أهلاً بك، {residentName}
          </h1>
        </div>

        {visibleUnits.length > 1 && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <span className="text-xs text-slate-500 shrink-0">الشقة:</span>
            <select
              value={activeUnit.id}
              onChange={(e) => onSelectUnit(e.target.value)}
              className="flex-1 sm:flex-none px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-900"
            >
              {visibleUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  شقة {u.code} ({u.floor})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {feedback && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start justify-between gap-3 text-sm text-emerald-950">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-800 hover:underline text-xs font-semibold shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Banking-Style Primary Hero Balance Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-7 space-y-5 sm:space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Home className="w-4 h-4 text-teal-700 shrink-0" />
              <span className="truncate">
                شقة <strong className="font-mono-num text-slate-800">{activeUnit.code}</strong> ·{' '}
                {activeUnit.floor} · {activeUnit.areaSqm} م²
              </span>
            </div>
            <div className="text-sm font-medium text-slate-600 pt-1">
              {visibleOutstandingEgp > 0 ? 'المطلوب سداده الآن' : 'حالة الحساب'}
            </div>
            <div
              className={`font-mono-num text-2xl sm:text-4xl font-bold tracking-tight ${
                visibleOutstandingEgp > 0 ? 'text-slate-900' : 'text-emerald-700'
              }`}
            >
              {visibleOutstandingEgp > 0
                ? formatEgp(visibleOutstandingEgp)
                : 'خالص بالكامل (0 ج.م)'}
            </div>
            {!isTenant && unitFin && unitFin.advanceCreditEgp > 0 && (
              <p className="text-xs sm:text-sm text-teal-800 font-medium">
                رصيدك المقدم لدى الاتحاد:{' '}
                <span className="font-mono-num font-bold">
                  {formatEgp(unitFin.advanceCreditEgp)}
                </span>
              </p>
            )}
            {pendingSubmissions.length > 0 && (
              <p className="text-xs text-amber-800 font-medium">
                يوجد {pendingSubmissions.length} إثبات سداد قيد مراجعة أمين الصندوق حالياً.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
            <button
              type="button"
              onClick={handleOpenPayModal}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 bg-teal-700 text-white text-sm font-semibold rounded-xl hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>إرسال إثبات سداد</span>
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-3 bg-white border border-slate-200 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>واتساب</span>
            </a>
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-3 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-xl hover:bg-slate-50 whitespace-nowrap"
              title="نسخ ملخص الحساب"
            >
              <Copy className="w-4 h-4 shrink-0" />
              <span>{copiedNotice ? 'تم النسخ' : 'نسخ الملخص'}</span>
            </button>
          </div>
        </div>

        {/* Clean 3-column summary row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-slate-100">
          <div>
            <div className="text-xs text-slate-500">إجمالي المطالبات</div>
            <div className="font-mono-num text-lg font-semibold text-slate-900 mt-0.5">
              {formatEgp(visibleTotalBilledEgp)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">إجمالي المسدد المعتمد</div>
            <div className="font-mono-num text-lg font-semibold text-emerald-700 mt-0.5">
              {formatEgp(visibleTotalPaidEgp)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {isTenant ? 'نطاق البيانات' : 'إجمالي وحداتك بالعمارة'}
            </div>
            <div className="text-sm font-semibold text-slate-800 mt-1">
              {isTenant
                ? 'مستحقات التشغيل فقط (حساب المالك معزول)'
                : `${ownerConsolidated?.units.length ?? 1} وحدة · صافي مستحق ${formatEgp(
                    ownerConsolidated?.totalBalanceDueEgp ?? visibleOutstandingEgp
                  )}`}
            </div>
          </div>
        </div>
      </section>

      {/* Tenant Privacy Notice (Demonstrates Owner vs Tenant Separation clearly) */}
      {isTenant && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <span>
            أنت تتصفح بصفة <strong>مستأجر</strong>: يظهر لك فقط اشتراكات التشغيل والخدمات وإيصالاتك الشخصية. صندوق الاحتياطي الرأسمالي ومطالبات الملكية الخاصة محجوبة تلقائياً لصالح المالك.
          </span>
        </div>
      )}

      {/* Simple Banking Quick Actions */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isTenant ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-3`}>
        <button
          type="button"
          onClick={() => onOpenUnitStatement(activeUnit.id)}
          className="bg-white border border-slate-200 rounded-xl p-4 text-right hover:border-teal-600 transition-colors space-y-2"
        >
          <FileText className="w-5 h-5 text-teal-700" />
          <div className="font-display text-sm font-bold text-slate-900">كشف حساب الشقة</div>
          <div className="text-xs text-slate-500">كل المطالبات والإيصالات بالتفصيل</div>
        </button>

        {!isTenant ? (
          <button
            type="button"
            onClick={() => onOpenOwnerStatement(activeUnit.ownerId)}
            className="bg-white border border-slate-200 rounded-xl p-4 text-right hover:border-teal-600 transition-colors space-y-2"
          >
            <Home className="w-5 h-5 text-teal-700" />
            <div className="font-display text-sm font-bold text-slate-900">كشف المالك المجمّع</div>
            <div className="text-xs text-slate-500">ملخص جميع وحداتك في شاشة واحدة</div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="bg-white border border-slate-200 rounded-xl p-4 text-right hover:border-teal-600 transition-colors space-y-2"
          >
            <CheckCircle2 className="w-5 h-5 text-teal-700" />
            <div className="font-display text-sm font-bold text-slate-900">إيصالاتي المعتمدة</div>
            <div className="text-xs text-slate-500">معاينة وطباعة ومشاركة الإيصالات</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-right hover:border-teal-600 transition-colors space-y-2"
        >
          <Wrench className="w-5 h-5 text-teal-700" />
          <div className="font-display text-sm font-bold text-slate-900">بلاغ صيانة</div>
          <div className="text-xs text-slate-500">أبلغ عن أي عطل وتابع التنفيذ</div>
        </button>

        {!isTenant && (
          <button
            type="button"
            onClick={() => onNavigate('meetings')}
            className="bg-white border border-slate-200 rounded-xl p-4 text-right hover:border-teal-600 transition-colors space-y-2"
          >
            <Vote className="w-5 h-5 text-teal-700" />
            <div className="font-display text-sm font-bold text-slate-900">
              التصويت والإعلانات
            </div>
            <div className="text-xs text-slate-500">
              {openMotions.length > 0
                ? `${openMotions.length} قرار مفتوح للتصويت`
                : 'متابعة قرارات وإعلانات العمارة'}
            </div>
          </button>
        )}
      </div>

      {/* Two-Column Detail: Due Items & Recent Receipts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900">
              المستحقات الحالية على الشقة
            </h2>
            <button
              type="button"
              onClick={() => onOpenUnitStatement(activeUnit.id)}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              عرض الكشف الكامل
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {visibleCharges.slice(0, 6).map((row) => (
              <div
                key={row.charge.id}
                className="px-5 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {row.charge.title}
                  </div>
                  <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                    استحقاق {row.charge.dueDate} · {row.charge.category}
                  </div>
                </div>
                <div className="text-left shrink-0">
                  <div className="font-mono-num text-sm font-bold text-slate-900">
                    {row.remainingEgp > 0 ? formatEgp(row.remainingEgp) : formatEgp(row.amountEgp)}
                  </div>
                  <div
                    className={`text-xs font-semibold ${
                      row.status === 'paid'
                        ? 'text-emerald-700'
                        : row.status === 'partially_paid'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                    }`}
                  >
                    {row.status === 'paid'
                      ? 'مسدد بالكامل'
                      : row.status === 'partially_paid'
                        ? 'سداد جزئي'
                        : 'مطلوب سداده'}
                  </div>
                </div>
              </div>
            ))}
            {visibleCharges.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                لا توجد مطالبات مسجلة حتى الآن.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* Latest Receipts */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900">
                آخر الإيصالات المعتمدة
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                كل الإيصالات
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {recentReceipts.map((r) => (
                <div key={r.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono-num text-sm font-semibold text-slate-900">
                      {r.receiptNumber}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {r.issuedAt} · {r.method}
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-bold text-emerald-700">
                    +{formatEgp(r.amountEgp)}
                  </div>
                </div>
              ))}
              {recentReceipts.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  لم تصدر إيصالات لهذه الشقة بعد.
                </div>
              )}
            </div>
          </div>

          {/* Open Announcements / Voting Card (Owners only — excluded for tenants) */}
          {!isTenant && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                <Megaphone className="w-4 h-4 text-teal-700" />
                <span>آخر إعلانات وقرارات العمارة</span>
              </div>
              {openMotions.length > 0 ? (
                <div className="space-y-3">
                  {openMotions.slice(0, 2).map((m) => (
                    <div key={m.id} className="border-t border-slate-100 pt-3">
                      <div className="text-sm font-semibold text-slate-900">{m.motionTitle}</div>
                      <div className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                        {m.description}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('meetings')}
                        className="text-xs font-semibold text-teal-700 hover:underline mt-1.5"
                      >
                        شارك برأيك الآن
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">لا توجد قرارات مفتوحة حالياً.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Simple Payment Proof Submission Modal */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSubmitProof}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  إرسال إثبات سداد — شقة {activeUnit.code}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  أدخل بيانات التحويل وسيرسل لك أمين الصندوق الإيصال الرسمي فور المراجعة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">المبلغ المحوّل (ج.م) *</span>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={payAmount}
                  onChange={(e) => {
                    setPayAmount(e.target.value);
                    if (payFieldErrors.amount) {
                      setPayFieldErrors((p) => ({ ...p, amount: undefined }));
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 border rounded-lg font-mono-num text-base font-semibold ${
                    payFieldErrors.amount ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {payFieldErrors.amount && (
                  <span className="text-xs text-rose-700 block">{payFieldErrors.amount}</span>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">طريقة السداد</span>
                <select
                  value={payMethod}
                  onChange={(e) =>
                    setPayMethod(
                      e.target.value as 'إنستاباي' | 'تحويل بنكي' | 'نقدي للصندوق'
                    )
                  }
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg bg-white text-sm"
                >
                  <option value="إنستاباي">إنستاباي (InstaPay)</option>
                  <option value="تحويل بنكي">تحويل بنكي</option>
                  <option value="نقدي للصندوق">نقدي لأمين الصندوق</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  رقم المرجع / العملية (من رسالة البنك أو إنستاباي) *
                </span>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => {
                    setPayRef(e.target.value);
                    if (payFieldErrors.ref) {
                      setPayFieldErrors((p) => ({ ...p, ref: undefined }));
                    }
                  }}
                  placeholder="مثال: IPN-904821"
                  className={`w-full px-3.5 py-2.5 border rounded-lg font-mono-num text-sm ${
                    payFieldErrors.ref ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                  }`}
                />
                {payFieldErrors.ref && (
                  <span className="text-xs text-rose-700 block">{payFieldErrors.ref}</span>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  صورة إيصال التحويل أو إنستاباي (JPG / PNG / PDF حتى 5 ميجا)
                </span>
                <div className="border border-dashed border-slate-300 rounded-lg p-3 bg-slate-50 space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800 cursor-pointer hover:underline">
                    <Upload className="w-4 h-4" />
                    <span>{proofFile ? `تم اختيار: ${proofFile.name}` : 'اختر صورة أو ملف PDF'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={handleProofFileChange}
                      className="hidden"
                    />
                  </label>
                  {proofError && <div className="text-xs text-rose-700">{proofError}</div>}
                  {proofPreviewUrl && (
                    <img
                      src={proofPreviewUrl}
                      alt="معاينة إثبات السداد"
                      className="max-h-32 rounded-md border border-slate-200 object-contain"
                    />
                  )}
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">ملاحظات (اختياري)</span>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="مثال: اشتراك الشهر الحالي"
                  className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800"
              >
                إرسال للمراجعة
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
