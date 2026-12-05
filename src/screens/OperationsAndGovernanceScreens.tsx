import React, { useEffect, useState } from 'react';
import { Copy, Download, FileSpreadsheet, MessageCircle, Plus, Printer } from 'lucide-react';
import {
  buildInviteWhatsAppMessage,
  buildWhatsAppShareUrl,
  copyShareText,
} from '../utils/whatsappShare';
import type {
  AllocationMethod,
  BankOverdraftPolicy,
  BuildingData,
  BuildingMembership,
  DemoRole,
  Invitation,
  MaintenanceTicket,
} from '../types';
import type { ActionOutcome } from '../App';
import {
  allocationMethodLabel,
  computeBudgetVariance,
  computeBuildingSummary,
  formatEgp,
  formatMinorEgp,
  formatPct,
  getTodayIsoDate,
  minorToEgp,
} from '../utils/calculations';
import {
  buildBudgetVarianceCsv,
  buildExpensesCsv,
  buildFinancialSummaryCsv,
  buildFinancialWorkbookExcelXml,
  buildUnitReceivablesCsv,
  triggerFileDownload,
} from '../utils/exporters';
import { QrVisual } from '../components/QrVisual';

export const MaintenanceScreen: React.FC<{
  building: BuildingData;
  onAddTicket: (ticket: Omit<MaintenanceTicket, 'id' | 'ticketCode'>) => void;
  onCycleTicketStatus: (ticketId: string) => void;
}> = ({ building, onAddTicket, onCycleTicketStatus }) => {
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('المصاعد');
  const [priority, setPriority] = useState<MaintenanceTicket['priority']>('متوسطة');
  const [estimatedCostEgp, setEstimatedCostEgp] = useState(800);
  const [showForm, setShowForm] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddTicket({
      title: title.trim(),
      area,
      priority,
      status: 'مفتوحة',
      reportedBy: 'مستخدم المعاينة التجريبي',
      createdAt: getTodayIsoDate(),
      estimatedCostEgp: Math.max(0, Number(estimatedCostEgp) || 0),
    });
    setTitle('');
    setShowForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            طلبات الصيانة والشكاوى
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            تسجيل البلاغات وتحديث حالتها محلياً بين مفتوحة وقيد التنفيذ ومغلقة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>فتح بلاغ صيانة</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="sm:col-span-2 space-y-1">
              <span className="text-slate-600">وصف العطل أو الشكوى</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: ضعف ضغط المياه بالدور الخامس"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">القسم / المنطقة</span>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">الأولوية</span>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as MaintenanceTicket['priority'])
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
              >
                <option value="عاجلة">عاجلة</option>
                <option value="متوسطة">متوسطة</option>
                <option value="عادية">عادية</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">التكلفة التقديرية (ج.م)</span>
              <input
                type="number"
                min={0}
                value={estimatedCostEgp}
                onChange={(e) => setEstimatedCostEgp(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg"
            >
              إضافة البلاغ
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {building.tickets.map((t) => (
          <div
            key={t.id}
            className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono-num font-semibold text-slate-800">
                  {t.ticketCode}
                </span>
                <span aria-hidden="true">·</span>
                <span>{t.area}</span>
                <span aria-hidden="true">·</span>
                <span>بلاغ من: {t.reportedBy}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{t.createdAt}</span>
              </div>
              <div className="text-sm font-semibold text-slate-900">{t.title}</div>
              <div className="text-xs text-slate-500 font-mono-num">
                التكلفة التقديرية: {formatEgp(t.estimatedCostEgp)} · الأولوية:{' '}
                {t.priority}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span
                className={`text-xs font-semibold ${
                  t.status === 'مغلقة'
                    ? 'text-emerald-700'
                    : t.status === 'قيد التنفيذ'
                      ? 'text-teal-700'
                      : 'text-amber-700'
                }`}
              >
                {t.status}
              </span>
              <button
                type="button"
                onClick={() => onCycleTicketStatus(t.id)}
                className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                تغيير الحالة
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const SuppliersInventoryScreen: React.FC<{
  building: BuildingData;
  onAdjustInventory: (itemId: string, delta: number) => void;
}> = ({ building, onAdjustInventory }) => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الموردون والمخزون التشغيلي
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          متابعة عقود الصيانة والخدمات مع التحكم الفوري في كميات المخزون.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 font-display text-base font-bold text-slate-900">
            سجل الموردين وعقود الخدمة
          </div>
          <div className="divide-y divide-slate-100">
            {building.suppliers.map((s) => (
              <div key={s.id} className="p-4 flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {s.name}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{s.service}</div>
                  <div className="text-xs text-slate-500 mt-1 font-mono-num">
                    {s.phone} · {s.contractType}
                  </div>
                </div>
                <div className="text-left shrink-0">
                  <div className="font-mono-num text-sm font-semibold text-slate-900">
                    {s.monthlyRetainerEgp > 0
                      ? `${formatEgp(s.monthlyRetainerEgp)} / شهر`
                      : 'حسب الاستدعاء'}
                  </div>
                  <div className="text-xs text-emerald-700 font-medium mt-0.5">
                    {s.status}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 font-display text-base font-bold text-slate-900">
            جرد المخزون والمستلزمات
          </div>
          <div className="divide-y divide-slate-100">
            {building.inventory.map((inv) => {
              const low = inv.quantity <= inv.minThreshold;
              return (
                <div
                  key={inv.id}
                  className="p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {inv.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {inv.category} · {inv.location} · الحد الأدنى{' '}
                      <span className="font-mono-num">{inv.minThreshold}</span>
                    </div>
                    {low && (
                      <div className="text-xs text-amber-700 font-medium mt-0.5">
                        يوصى بإعادة التوريد
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAdjustInventory(inv.id, -1)}
                      className="w-8 h-8 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 font-mono-num"
                    >
                      −
                    </button>
                    <span className="min-w-16 text-center font-mono-num text-sm font-semibold text-slate-900">
                      {inv.quantity} {inv.unitLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustInventory(inv.id, 1)}
                      className="w-8 h-8 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 font-mono-num"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export const MeetingsVotingScreen: React.FC<{
  building: BuildingData;
  onCastVote: (meetingId: string, vote: 'yes' | 'no' | 'abstain') => void;
}> = ({ building, onCastVote }) => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الجمعية العمومية والتصويت
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          استطلاع قرارات الملاك ومحاكاة التصويت المحلي داخل الجلسة الحالية.
        </p>
      </div>

      <div className="space-y-4">
        {building.meetings.map((m) => {
          const total = m.votesYes + m.votesNo + m.votesAbstain;
          const yesPct = total > 0 ? Math.round((m.votesYes / total) * 100) : 0;
          return (
            <div
              key={m.id}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 font-mono-num">
                    {m.meetingTitle} · {m.meetingDate}
                  </div>
                  <h2 className="font-display text-base font-bold text-slate-900 mt-1">
                    {m.motionTitle}
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">{m.description}</p>
                </div>
                <span className="text-xs font-semibold text-teal-700 whitespace-nowrap shrink-0">
                  {m.status}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600 font-mono-num">
                  <span>
                    موافق: {m.votesYes} ({yesPct}%) · رافض: {m.votesNo} · ممتنع:{' '}
                    {m.votesAbstain}
                  </span>
                  <span>إجمالي الأصوات: {total}</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-md overflow-hidden flex">
                  <div
                    className="bg-teal-600 h-full transition-all"
                    style={{ width: `${yesPct}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(
                  [
                    { key: 'yes', label: 'أوافق على القرار' },
                    { key: 'no', label: 'أرفض القرار' },
                    { key: 'abstain', label: 'أمتنع عن التصويت' },
                  ] as const
                ).map((opt) => {
                  const chosen = m.userVote === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => onCastVote(m.id, opt.key)}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        chosen
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const InvitationsQrScreen: React.FC<{
  building: BuildingData;
  onAddInvitation: (inv: Omit<Invitation, 'id' | 'code' | 'status'>) => void;
}> = ({ building, onAddInvitation }) => {
  const [selectedId, setSelectedId] = useState(
    building.invitations[0]?.id ?? ''
  );
  const [inviteeName, setInviteeName] = useState('');
  const [phone, setPhone] = useState('');
  const [unitCode, setUnitCode] = useState(building.units[0]?.code ?? '');
  const [role, setRole] = useState<Invitation['role']>('مالك');

  const activeInv =
    building.invitations.find((i) => i.id === selectedId) ??
    building.invitations[0];

  const [copiedInv, setCopiedInv] = useState(false);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteeName.trim()) return;
    const expiryDate = new Date(`${getTodayIsoDate()}T00:00:00Z`);
    expiryDate.setUTCDate(expiryDate.getUTCDate() + 30);
    onAddInvitation({
      inviteeName: inviteeName.trim(),
      phone: phone.trim() || '0100-000-0000',
      unitCode: unitCode || 'A-101',
      role,
      expiresAt: expiryDate.toISOString().slice(0, 10),
    });
    setInviteeName('');
    setPhone('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الدعوات ومعاينة رمز الاستجابة السريعة (QR)
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          توليد دعوات انضمام محلية تجريبية مع معاينة بصرية لرمز QR بدون إرسال رسائل أو ربط سحابي.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h2 className="font-display text-base font-bold text-slate-900">
              إنشاء دعوة تجريبية جديدة
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600">اسم المدعو</span>
                <input
                  type="text"
                  required
                  value={inviteeName}
                  onChange={(e) => setInviteeName(e.target.value)}
                  placeholder="الاسم الكامل"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">رقم الهاتف</span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0100-xxx-xxxx"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الوحدة</span>
                <select
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  {building.units.map((u) => (
                    <option key={u.id} value={u.code}>
                      {u.code}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الدور</span>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Invitation['role'])}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="مالك">مالك</option>
                  <option value="مستأجر">مستأجر</option>
                  <option value="عضو مجلس">عضو مجلس</option>
                </select>
              </label>
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
            >
              توليد رمز الدعوة التجريبي
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {building.invitations.map((inv) => (
              <button
                key={inv.id}
                type="button"
                onClick={() => setSelectedId(inv.id)}
                className={`w-full p-4 text-right flex items-center justify-between gap-3 transition-colors ${
                  activeInv?.id === inv.id ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {inv.inviteeName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                    {inv.code} · وحدة {inv.unitCode} · {inv.role}
                  </div>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    inv.status === 'نشطة' ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {inv.status}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col items-center text-center space-y-4">
          {activeInv ? (
            <>
              <div className="text-xs font-semibold text-amber-800">
                DEMO INVITATION PREVIEW · غير مربوط بمصادقة فعلية
              </div>
              <QrVisual code={activeInv.code} size={180} />
              <div>
                <div className="font-display text-base font-bold text-slate-900">
                  {activeInv.inviteeName}
                </div>
                <div className="font-mono-num text-sm text-teal-800 font-semibold mt-1">
                  {activeInv.code}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  الوحدة: {activeInv.unitCode} · الصلاحية: {activeInv.role}
                </div>
                <div className="text-xs text-slate-400 font-mono-num mt-0.5">
                  صالح حتى {activeInv.expiresAt}
                </div>
              </div>
              {(() => {
                const origin =
                  typeof window !== 'undefined' ? window.location.origin : 'https://app.mkbuilding.com';
                const joinUrl = `${origin}/join?b=${encodeURIComponent(building.id)}&c=${encodeURIComponent(activeInv.code)}`;
                const inviteMsg = buildInviteWhatsAppMessage({
                  buildingName: building.name,
                  roleLabel: activeInv.role,
                  unitLabel: `شقة ${activeInv.unitCode}`,
                  inviteCode: activeInv.code,
                  joinUrl,
                  expiresAt: activeInv.expiresAt,
                });
                return (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2 w-full">
                    <a
                      href={buildWhatsAppShareUrl(inviteMsg, activeInv.phone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800 whitespace-nowrap"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>إرسال الدعوة عبر واتساب</span>
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyShareText(inviteMsg);
                        if (ok) {
                          setCopiedInv(true);
                          setTimeout(() => setCopiedInv(false), 2000);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedInv ? 'تم النسخ' : 'نسخ النص'}</span>
                    </button>
                  </div>
                );
              })()}
            </>
          ) : (
            <div className="text-sm text-slate-500">اختر دعوة لمعاينة رمز QR.</div>
          )}
        </div>
      </div>
    </div>
  );
};

export const ReportsCenterScreen: React.FC<{
  building: BuildingData;
}> = ({ building }) => {
  const [previewDoc, setPreviewDoc] = useState<
    'liquidity' | 'arrears' | 'expenses' | 'budget' | null
  >(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const summary = computeBuildingSummary(building);
  const currentYear = getTodayIsoDate().slice(0, 4);
  const budget = computeBudgetVariance(building, currentYear);

  const docs = [
    {
      id: 'liquidity' as const,
      title: 'ملخص الموقف المالي والسيولة الختامية',
      desc: 'تقرير شامل بأرصدة الصندوق والبنك والاحتياطي وإجمالي المتحصلات.',
      metric: formatEgp(summary.totalLiquidity),
      onCsv: () => {
        triggerFileDownload(
          `${building.id}-financial-summary.csv`,
          buildFinancialSummaryCsv(building),
          'text/csv;charset=utf-8'
        );
        setExportNotice('تم تنزيل ملف ملخص الموقف المالي بصيغة CSV (UTF-8 BOM).');
      },
    },
    {
      id: 'arrears' as const,
      title: 'بيان متأخرات الوحدات ونسبة التحصيل',
      desc: 'ملخص التحصيل مقابل المطالبات وقائمة الوحدات ذات الرصيد المستحق.',
      metric: `نسبة التحصيل ${formatPct(summary.collectionRatePct)}`,
      onCsv: () => {
        triggerFileDownload(
          `${building.id}-unit-receivables.csv`,
          buildUnitReceivablesCsv(building),
          'text/csv;charset=utf-8'
        );
        setExportNotice('تم تنزيل بيان ذمم ومتأخرات الوحدات بصيغة CSV (UTF-8 BOM).');
      },
    },
    {
      id: 'expenses' as const,
      title: 'تقرير المصروفات والإيرادات التشغيلية',
      desc: 'بيان تفصيلي بجميع بنود الصرف الإدارية والصيانة والعقود الدورية.',
      metric: formatEgp(summary.totalExpenses),
      onCsv: () => {
        triggerFileDownload(
          `${building.id}-expenses-income.csv`,
          buildExpensesCsv(building),
          'text/csv;charset=utf-8'
        );
        setExportNotice('تم تنزيل سجل المصروفات والإيرادات بصيغة CSV (UTF-8 BOM).');
      },
    },
    {
      id: 'budget' as const,
      title: `تقرير الميزانية مقابل الفعلي (${budget.fiscalYear})`,
      desc: 'مقارنة الميزانية المخططة مع المصروفات المرحّلة فعلياً وتنبيهات التجاوز.',
      metric: `نسبة التنفيذ ${formatPct(budget.utilizationPct)} · ${budget.overrunCount} تجاوز`,
      onCsv: () => {
        triggerFileDownload(
          `${building.id}-budget-variance-${currentYear}.csv`,
          buildBudgetVarianceCsv(building, currentYear),
          'text/csv;charset=utf-8'
        );
        setExportNotice('تم تنزيل تقرير الميزانية مقابل الفعلي بصيغة CSV (UTF-8 BOM).');
      },
    },
  ];

  const handleDownloadExcelWorkbook = () => {
    const xml = buildFinancialWorkbookExcelXml(building, currentYear);
    triggerFileDownload(
      `${building.id}-financial-pack-${currentYear}.xls`,
      xml,
      'application/vnd.ms-excel;charset=utf-8'
    );
    setExportNotice(
      'تم تنزيل ملف Excel متعدد الأوراق (.xls) يحتوي على 4 أوراق عربية RTL مطابقة للأرصدة الحالية.'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            التقارير ومركز المستندات والتصدير
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            معاينة وطباعة وتصدير تقارير العقار فعلياً إلى ملفات CSV و Excel (.xls) بدقة القرش من البيانات الحالية في الذاكرة (DEMO).
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadExcelWorkbook}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>تصدير حزمة Excel الشاملة (4 أوراق .xls)</span>
        </button>
      </div>

      {exportNotice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="font-semibold text-emerald-800 hover:underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      <div className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
        ملاحظة شفافية: التصدير الفعلي لملفات <strong>CSV (UTF-8 BOM)</strong> و<strong>Excel (.xls)</strong> مفعّل ويعمل محلياً بدقة الوحدات الفرعية؛ بينما توليد ملفات <strong>PDF عربية مستقلة</strong> مؤجل للمرحلة الخادمية (يمكن استخدام طباعة المتصفح من المعاينة).
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {docs.map((doc) => (
          <div
            key={doc.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="text-xs font-mono-num text-teal-700 font-semibold">
                {doc.metric}
              </div>
              <h2 className="font-display text-base font-bold text-slate-900">
                {doc.title}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">{doc.desc}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewDoc(doc.id)}
                className="flex-1 py-2 px-3 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                معاينة المستند
              </button>
              <button
                type="button"
                onClick={doc.onCsv}
                className="inline-flex items-center gap-1.5 py-2 px-3 border border-teal-600 bg-teal-50 text-teal-900 text-xs font-semibold rounded-lg hover:bg-teal-100 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {previewDoc && (
        <div className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="print-modal-content bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-semibold text-amber-800">
                  DEMO / NON-PRODUCTION REPORT PREVIEW
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-1">
                  {docs.find((d) => d.id === previewDoc)?.title}
                </h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  {building.associationName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة</span>
              </button>
            </div>

            {previewDoc === 'liquidity' && (
              <dl className="divide-y divide-slate-100 text-sm">
                <div className="py-2.5 flex justify-between">
                  <dt className="text-slate-600">الصندوق النقدي</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatEgp(summary.cash)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between">
                  <dt className="text-slate-600">الحساب البنكي الجاري</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatEgp(summary.bank)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between">
                  <dt className="text-slate-600">صندوق الاحتياطي الرأسمالي</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatEgp(summary.reserve)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between font-bold text-base">
                  <dt className="text-slate-900">إجمالي السيولة المتاحة</dt>
                  <dd className="font-mono-num text-teal-800">
                    {formatEgp(summary.totalLiquidity)}
                  </dd>
                </div>
              </dl>
            )}

            {previewDoc === 'arrears' && (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">إجمالي المطالبات</span>
                  <span className="font-mono-num font-semibold">
                    {formatEgp(summary.totalBilled)}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">إجمالي المحصل</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatEgp(summary.totalCollected)}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100 font-bold">
                  <span className="text-slate-900">إجمالي المتأخرات المستحقة (حساب 1200)</span>
                  <span className="font-mono-num text-amber-700">
                    {formatEgp(summary.totalArrears)}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-600">الدفعات المقدمة والأرصدة الدائنة للوحدات (حساب 2100)</span>
                  <span className="font-mono-num font-semibold text-teal-700">
                    {formatEgp(summary.totalAdvanceCredits)}
                  </span>
                </div>
              </div>
            )}

            {previewDoc === 'expenses' && (
              <div className="divide-y divide-slate-100 text-xs">
                {building.incomeExpenses.map((e) => (
                  <div key={e.id} className="py-2.5 flex justify-between gap-4">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {e.description}
                      </div>
                      <div className="text-slate-500">
                        {e.date} · {e.category} · {e.type}
                        {e.status === 'pending_approval'
                          ? ' · بانتظار الاعتماد'
                          : e.status === 'rejected'
                            ? ' · مرفوض'
                            : ''}
                      </div>
                    </div>
                    <div className="font-mono-num font-semibold shrink-0">
                      {formatEgp(e.amountEgp)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {previewDoc === 'budget' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 rounded-lg">
                  <div>
                    <div className="text-slate-500">المخطط ({budget.fiscalYear})</div>
                    <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                      {formatMinorEgp(budget.totalPlannedMinor)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">الفعلي المرحّل</div>
                    <div className="font-mono-num font-bold text-teal-800 mt-0.5">
                      {formatMinorEgp(budget.totalActualMinor)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">الانحراف (المتبقي)</div>
                    <div
                      className={`font-mono-num font-bold mt-0.5 ${
                        budget.totalVarianceMinor < 0
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {formatMinorEgp(budget.totalVarianceMinor)}
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-slate-100">
                  {budget.rows.map((r) => (
                    <div key={r.category} className="py-2 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900">{r.category}</div>
                        <div className="text-slate-500">
                          مخطط {formatMinorEgp(r.plannedMinor)} · فعلي {formatMinorEgp(r.actualMinor)}
                        </div>
                      </div>
                      <div className="text-left font-mono-num">
                        <div
                          className={
                            r.status === 'overrun' || r.status === 'unbudgeted'
                              ? 'text-rose-700 font-bold'
                              : r.status === 'warning'
                                ? 'text-amber-700 font-semibold'
                                : 'text-emerald-700 font-semibold'
                          }
                        >
                          {formatMinorEgp(r.varianceMinor)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.utilizationPct.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="no-print flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg"
              >
                إغلاق المعاينة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const SettingsMembershipScreen: React.FC<{
  building: BuildingData;
  onChangeDefaultMethod: (method: AllocationMethod) => void;
  onChangeBankOverdraftPolicy: (policy: BankOverdraftPolicy) => void;
  onUpdateExpenseApprovalPolicy: (payload: {
    enabled: boolean;
    dualControlThresholdInput: number | string;
  }) => ActionOutcome;
  onChangeAutoApplyAdvanceCredits: (enabled: boolean) => void;
  onToggleMemberStatus: (memberId: string) => void;
  onChangeMemberRole: (
    memberId: string,
    role: BuildingMembership['role']
  ) => void;
}> = ({
  building,
  onChangeDefaultMethod,
  onChangeBankOverdraftPolicy,
  onUpdateExpenseApprovalPolicy,
  onChangeAutoApplyAdvanceCredits,
  onToggleMemberStatus,
  onChangeMemberRole,
}) => {
  const [approvalEnabled, setApprovalEnabled] = useState(
    building.expenseApprovalPolicy?.enabled ?? true
  );
  const [thresholdInput, setThresholdInput] = useState(
    String(
      minorToEgp(building.expenseApprovalPolicy?.dualControlThresholdMinor ?? 500000)
    )
  );
  const [policyMsg, setPolicyMsg] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);

  useEffect(() => {
    setApprovalEnabled(building.expenseApprovalPolicy?.enabled ?? true);
    setThresholdInput(
      String(
        minorToEgp(building.expenseApprovalPolicy?.dualControlThresholdMinor ?? 500000)
      )
    );
    setPolicyMsg(null);
    setPolicyError(null);
  }, [
    building.id,
    building.expenseApprovalPolicy?.enabled,
    building.expenseApprovalPolicy?.dualControlThresholdMinor,
  ]);

  const handleSaveApprovalPolicy = (e: React.FormEvent) => {
    e.preventDefault();
    setPolicyError(null);
    setPolicyMsg(null);
    const outcome = onUpdateExpenseApprovalPolicy({
      enabled: approvalEnabled,
      dualControlThresholdInput: thresholdInput,
    });
    if (!outcome.ok) {
      setPolicyError(outcome.error ?? 'تعذر حفظ سياسة الاعتماد.');
      return;
    }
    setPolicyMsg('تم تحديث سياسة اعتماد المصروفات والرقابة المزدوجة (DEMO).');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الإعدادات وإدارة العضوية
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          ضبط السياسات المالية (التوزيع، السحب على المكشوف، الرقابة المزدوجة، والدفعات المقدمة) وأدوار أعضاء الاتحاد.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-slate-900">
          السياسة المالية الافتراضية للعقار
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {(
            ['equal', 'area', 'ownership', 'actual', 'custom'] as AllocationMethod[]
          ).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeDefaultMethod(m)}
              className={`px-3.5 py-2.5 rounded-lg border text-right font-medium transition-colors ${
                building.defaultAllocationMethod === m
                  ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {allocationMethodLabel(m)}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            سياسة السحب على المكشوف للحساب البنكي (تجريبي)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            السحب على المكشوف من الصندوق النقدي الفعلي أو صندوق الاحتياطي محظور دائماً. يمكن ضبط سياسة الحساب البنكي الجاري فقط:
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <button
            type="button"
            onClick={() => onChangeBankOverdraftPolicy('block')}
            className={`px-3.5 py-2.5 rounded-lg border text-right transition-colors ${
              building.overdraftPolicy.bank === 'block'
                ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div>منع السحب على المكشوف بالكامل (الافتراضي الآمن)</div>
            <div className="text-[11px] text-slate-500 font-normal mt-0.5">
              يرفض أي مصروف بنكي يتجاوز الرصيد المتاح.
            </div>
          </button>
          <button
            type="button"
            onClick={() => onChangeBankOverdraftPolicy('warn_with_authorization')}
            className={`px-3.5 py-2.5 rounded-lg border text-right transition-colors ${
              building.overdraftPolicy.bank === 'warn_with_authorization'
                ? 'border-amber-600 bg-amber-50 text-amber-950 font-semibold'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div>تحذير مع اشتراط تفويض معتمد وسبب موثق</div>
            <div className="text-[11px] text-slate-500 font-normal mt-0.5">
              يسمح بالسحب البنكي فقط لرئيس الاتحاد أو أمين الصندوق مع تسجيل سبب وتدقيق تجريبي.
            </div>
          </button>
        </div>
      </div>

      {/* EXP-002: Dual-Control Expense Approval Policy */}
      <form
        onSubmit={handleSaveApprovalPolicy}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            سياسة اعتماد المصروفات والرقابة المزدوجة (EXP-002)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            المصروفات التي تتجاوز الحد المحدد (أو المقدّمة من عضو مجلس إدارة) تدخل حالة «بانتظار الاعتماد» بدون أثر على الأرصدة لحين اعتمادها من دور مخوّل آخر (رئيس الاتحاد / أمين الصندوق).
          </p>
        </div>

        {policyError && (
          <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
            {policyError}
          </div>
        )}
        {policyMsg && (
          <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
            {policyMsg}
          </div>
        )}

        <div className="flex flex-wrap items-end gap-4 text-xs">
          <label className="flex items-center gap-2 text-slate-800 font-medium py-2">
            <input
              type="checkbox"
              checked={approvalEnabled}
              onChange={(e) => setApprovalEnabled(e.target.checked)}
            />
            <span>تفعيل مسار اعتماد المصروفات والرقابة المزدوجة</span>
          </label>

          <label className="space-y-1">
            <span className="text-slate-600 block">
              حد الاعتماد المزدوج (ج.م)
            </span>
            <input
              type="number"
              step="0.01"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              className="w-40 px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
            />
          </label>

          <button
            type="submit"
            className="px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800"
          >
            حفظ سياسة الاعتماد
          </button>
        </div>
      </form>

      {/* RCP-003: Advance Credit (2100) Auto-Apply Policy */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            التطبيق التلقائي للدفعات المقدمة — حساب 2100 (RCP-003)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            عند إصدار مطالبة جديدة لوحدة لديها رصيد دائن مقدم، يتم خصم الرصيد المقدم تلقائياً لتسوية المطالبة الجديدة (FIFO).
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onChangeAutoApplyAdvanceCredits(!building.autoApplyAdvanceCredits)
          }
          className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
            building.autoApplyAdvanceCredits
              ? 'border-teal-600 bg-teal-50 text-teal-900'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          {building.autoApplyAdvanceCredits ? 'مفعّل تلقائياً' : 'معطّل (يدوي)'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 font-display text-base font-bold text-slate-900">
          أعضاء وصلاحيات الاتحاد (محلي في الذاكرة)
        </div>
        <div className="divide-y divide-slate-100">
          {building.memberships.map((mem) => (
            <div
              key={mem.id}
              className="p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {mem.name}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                  الوحدات: {mem.unitSummary}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={mem.role}
                  onChange={(e) =>
                    onChangeMemberRole(mem.id, e.target.value as DemoRole)
                  }
                  className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                >
                  <option value="رئيس اتحاد الملاك">رئيس اتحاد الملاك</option>
                  <option value="أمين الصندوق">أمين الصندوق</option>
                  <option value="عضو مجلس إدارة">عضو مجلس إدارة</option>
                  <option value="مالك وحدة">مالك وحدة</option>
                </select>
                <button
                  type="button"
                  onClick={() => onToggleMemberStatus(mem.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    mem.status === 'نشط'
                      ? 'border-emerald-200 text-emerald-700 bg-emerald-50'
                      : 'border-slate-200 text-slate-500 bg-slate-50'
                  }`}
                >
                  {mem.status}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
