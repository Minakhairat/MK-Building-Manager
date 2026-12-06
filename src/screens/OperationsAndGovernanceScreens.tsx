import React, { useEffect, useState } from 'react';
import {
  Camera,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  buildInviteJoinUrl,
  buildInviteWhatsAppMessage,
  buildWhatsAppShareUrl,
  copyShareText,
} from '../utils/whatsappShare';
import { FirestoreRulesPanel } from '../components/FirestoreRulesPanel';

const UNIFIED_ASSOCIATION_ROLES: DemoRole[] = [
  'مالك وحدة',
  'مستأجر',
  'عضو مجلس إدارة',
  'أمين الصندوق',
  'رئيس اتحاد الملاك',
];
import type {
  AllocationMethod,
  BankOverdraftPolicy,
  BuildingData,
  BuildingMembership,
  DemoRole,
  InventoryItem,
  Invitation,
  MaintenanceTicket,
  MeetingAgendaItem,
  Supplier,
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
  validateEgyptianPhone,
} from '../utils/calculations';
import { compressImageToDataUrl } from '../services/sparkWorkspaceService';
import { QrVisual } from '../components/QrVisual';
import { PresidentReasonModal } from '../components/PresidentActionModal';
import { OversightBoardPanel } from '../components/OversightBoardPanel';

export const MaintenanceScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  onAddTicket: (ticket: Omit<MaintenanceTicket, 'id' | 'ticketCode'>) => void;
  onCycleTicketStatus: (ticketId: string) => void;
  onEditTicket?: (ticket: MaintenanceTicket, reason: string) => ActionOutcome;
  onDeleteTicket?: (ticketId: string, reason: string) => ActionOutcome;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  onAddTicket,
  onCycleTicketStatus,
  onEditTicket,
  onDeleteTicket,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const canManageMaintenance =
    activeRole === 'رئيس اتحاد الملاك' ||
    activeRole === 'أمين الصندوق' ||
    activeRole === 'عضو مجلس إدارة';
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('المصاعد');
  const [priority, setPriority] = useState<MaintenanceTicket['priority']>('متوسطة');
  const [estimatedCostEgp, setEstimatedCostEgp] = useState(0);
  const [assignedTo, setAssignedTo] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [editingTicket, setEditingTicket] = useState<MaintenanceTicket | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editPriority, setEditPriority] = useState<MaintenanceTicket['priority']>('متوسطة');
  const [editStatus, setEditStatus] = useState<MaintenanceTicket['status']>('مفتوحة');
  const [editCost, setEditCost] = useState('0');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [editPhotoDataUrl, setEditPhotoDataUrl] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [deletingTicket, setDeletingTicket] = useState<MaintenanceTicket | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handlePhotoUpload = async (
    file: File | undefined,
    onLoaded: (dataUrl: string) => void
  ) => {
    setPhotoError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('يرجى اختيار ملف صورة (JPG / PNG / WebP).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPhotoError('حجم الصورة كبير جداً (الحد الأقصى 8 ميجا قبل الضغط).');
      return;
    }
    try {
      const compressed = await compressImageToDataUrl(file);
      if (compressed) {
        onLoaded(compressed);
      } else {
        setPhotoError('تعذر ضغط الصورة المختارة (جرب صورة أصغر حجماً).');
      }
    } catch {
      setPhotoError('تعذر قراءة أو ضغط الصورة المختارة.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!title.trim()) {
      setCreateError('يرجى إدخال وصف العطل أو الشكوى.');
      return;
    }
    onAddTicket({
      title: title.trim(),
      area: area.trim() || 'عام',
      priority,
      status: 'مفتوحة',
      reportedBy: isLiveMode ? activeRole : 'مستخدم المعاينة التجريبي',
      createdAt: getTodayIsoDate(),
      estimatedCostEgp: Math.max(0, Number(estimatedCostEgp) || 0),
      assignedTo: assignedTo.trim() || undefined,
      photoDataUrl: photoDataUrl || undefined,
    });
    setTitle('');
    setEstimatedCostEgp(0);
    setAssignedTo('');
    setPhotoDataUrl('');
    setPhotoError(null);
    setShowForm(false);
    setNotice('تم تسجيل بلاغ الصيانة بنجاح.');
  };

  const openEdit = (t: MaintenanceTicket) => {
    setEditingTicket(t);
    setEditTitle(t.title);
    setEditArea(t.area);
    setEditPriority(t.priority);
    setEditStatus(t.status);
    setEditCost(String(t.estimatedCostEgp));
    setEditAssignedTo(t.assignedTo ?? '');
    setEditPhotoDataUrl(t.photoDataUrl ?? '');
    setEditReason('');
    setEditError(null);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTicket || !onEditTicket) return;
    setEditError(null);
    if (!editTitle.trim()) {
      setEditError('يرجى إدخال وصف البلاغ.');
      return;
    }
    if (editReason.trim().length < 3) {
      setEditError('يرجى كتابة سبب التعديل (3 أحرف على الأقل) لرقابة مجلس الإدارة.');
      return;
    }
    const today = getTodayIsoDate();
    const res = onEditTicket(
      {
        ...editingTicket,
        title: editTitle.trim(),
        area: editArea.trim() || 'عام',
        priority: editPriority,
        status: editStatus,
        estimatedCostEgp: Math.max(0, Number(editCost) || 0),
        assignedTo: editAssignedTo.trim() || undefined,
        photoDataUrl: editPhotoDataUrl || undefined,
        closedAt:
          editStatus === 'مغلقة'
            ? editingTicket.closedAt || today
            : undefined,
        updatedAt: today,
      },
      editReason.trim()
    );
    if (!res.ok) {
      setEditError(res.error ?? 'تعذر تعديل البلاغ.');
      return;
    }
    setEditingTicket(null);
    setNotice('تم تعديل بلاغ الصيانة وتسجيل التعديل في سجل الرقابة.');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            طلبات الصيانة والشكاوى
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            تسجيل البلاغات مع صور العطل وتحديد الفني المكلف ومتابعة حالة التنفيذ والإغلاق.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setPhotoError(null);
            setShowForm((v) => !v);
          }}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>فتح بلاغ صيانة</span>
        </button>
      </div>

      {notice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline">
            إخفاء
          </button>
        </div>
      )}

      {showForm && (
        <form
          noValidate
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          {createError && (
            <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {createError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="sm:col-span-2 space-y-1">
              <span className="text-slate-600">وصف العطل أو الشكوى *</span>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setCreateError(null);
                }}
                placeholder="مثال: ضعف ضغط المياه بالدور الخامس"
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">القسم / المنطقة</span>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">الأولوية</span>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as MaintenanceTicket['priority'])
                }
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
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
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">الفني / المسؤول المكلف (اختياري)</span>
              <input
                type="text"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                placeholder="مثال: شركة المصاعد أو فني السباكة"
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
              />
            </label>
            <div className="sm:col-span-2 space-y-1">
              <span className="text-slate-600 block">صورة العطل (اختياري — تُضغط تلقائياً)</span>
              <div className="flex flex-wrap items-center gap-3 p-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs font-semibold text-teal-800 cursor-pointer hover:bg-slate-50">
                  <Camera className="w-4 h-4" />
                  <span>{photoDataUrl ? 'تغيير الصورة' : 'إرفاق صورة'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) =>
                      void handlePhotoUpload(e.target.files?.[0], setPhotoDataUrl)
                    }
                    className="hidden"
                  />
                </label>
                {photoDataUrl && (
                  <>
                    <img
                      src={photoDataUrl}
                      alt="معاينة صورة البلاغ"
                      className="h-12 w-12 rounded-md object-cover border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl('')}
                      className="text-xs text-rose-700 hover:underline"
                    >
                      إزالة
                    </button>
                  </>
                )}
              </div>
              {photoError && <div className="text-[11px] text-rose-700">{photoError}</div>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg"
            >
              إضافة البلاغ
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2.5 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg"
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
            className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3 min-w-0">
              {t.photoDataUrl && (
                <img
                  src={t.photoDataUrl}
                  alt={`صورة البلاغ ${t.ticketCode}`}
                  className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                />
              )}
              <div className="space-y-1 min-w-0">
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
                <div className="text-sm font-semibold text-slate-900 break-words">{t.title}</div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-mono-num">
                    التكلفة التقديرية: {formatEgp(t.estimatedCostEgp)}
                  </span>
                  <span>· الأولوية: {t.priority}</span>
                  {t.assignedTo && <span>· المكلف: {t.assignedTo}</span>}
                  {t.closedAt && (
                    <span className="text-emerald-700 font-mono-num">
                      · أُغلق في: {t.closedAt}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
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
              {canManageMaintenance && (
                <button
                  type="button"
                  onClick={() => onCycleTicketStatus(t.id)}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  تغيير الحالة
                </button>
              )}
              {isPresident && onEditTicket && (
                <button
                  type="button"
                  onClick={() => openEdit(t)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-teal-50 border border-teal-200 text-teal-800 rounded-lg text-xs font-medium"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>تعديل</span>
                </button>
              )}
              {isPresident && onDeleteTicket && (
                <button
                  type="button"
                  onClick={() => setDeletingTicket(t)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف</span>
                </button>
              )}
            </div>
          </div>
        ))}
        {building.tickets.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            لا توجد بلاغات صيانة مسجلة حالياً.
          </div>
        )}
      </div>

      {editingTicket && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              تعديل بلاغ الصيانة ({editingTicket.ticketCode})
            </h2>
            {editError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {editError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">الوصف *</span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">المنطقة</span>
                  <input
                    type="text"
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">التكلفة التقديرية (ج.م)</span>
                  <input
                    type="number"
                    min={0}
                    value={editCost}
                    onChange={(e) => setEditCost(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-slate-600">الفني / المسؤول المكلف</span>
                <input
                  type="text"
                  value={editAssignedTo}
                  onChange={(e) => setEditAssignedTo(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">الأولوية</span>
                  <select
                    value={editPriority}
                    onChange={(e) =>
                      setEditPriority(e.target.value as MaintenanceTicket['priority'])
                    }
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="عاجلة">عاجلة</option>
                    <option value="متوسطة">متوسطة</option>
                    <option value="عادية">عادية</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الحالة</span>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(e.target.value as MaintenanceTicket['status'])
                    }
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="مفتوحة">مفتوحة</option>
                    <option value="قيد التنفيذ">قيد التنفيذ</option>
                    <option value="مغلقة">مغلقة</option>
                  </select>
                </label>
              </div>
              <div className="space-y-1">
                <span className="text-slate-600 block">صورة العطل</span>
                <div className="flex flex-wrap items-center gap-3 p-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs font-semibold text-teal-800 cursor-pointer">
                    <Camera className="w-4 h-4" />
                    <span>{editPhotoDataUrl ? 'تغيير الصورة' : 'إرفاق صورة'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        void handlePhotoUpload(e.target.files?.[0], setEditPhotoDataUrl)
                      }
                      className="hidden"
                    />
                  </label>
                  {editPhotoDataUrl && (
                    <>
                      <img
                        src={editPhotoDataUrl}
                        alt="معاينة الصورة"
                        className="h-10 w-10 rounded object-cover border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => setEditPhotoDataUrl('')}
                        className="text-xs text-rose-700 hover:underline"
                      >
                        إزالة
                      </button>
                    </>
                  )}
                </div>
              </div>
              <label className="block space-y-1">
                <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                  <span>سبب التعديل (للرقابة) *</span>
                </span>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                />
              </label>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTicket(null)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold"
              >
                حفظ التعديل
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingTicket && onDeleteTicket && (
        <PresidentReasonModal
          title={`حذف البلاغ (${deletingTicket.ticketCode})`}
          description="سيتم حذف بلاغ الصيانة وتوثيق النسخة الأصلية في سجل رقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingTicket(null)}
          onConfirm={(reason) => {
            const res = onDeleteTicket(deletingTicket.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف البلاغ.';
            setNotice(`تم حذف البلاغ ${deletingTicket.ticketCode} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingTicket(null);
            return null;
          }}
        />
      )}
    </div>
  );
};

export const SuppliersInventoryScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  onAdjustInventory: (itemId: string, delta: number) => void;
  onUpsertSupplier?: (
    supplier: Omit<Supplier, 'id'> & { id?: string },
    reason?: string
  ) => ActionOutcome;
  onDeleteSupplier?: (supplierId: string, reason: string) => ActionOutcome;
  onUpsertInventory?: (
    item: Omit<InventoryItem, 'id'> & { id?: string },
    reason?: string
  ) => ActionOutcome;
  onDeleteInventory?: (itemId: string, reason: string) => ActionOutcome;
}> = ({
  building,
  activeRole,
  onAdjustInventory,
  onUpsertSupplier,
  onDeleteSupplier,
  onUpsertInventory,
  onDeleteInventory,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const [notice, setNotice] = useState<string | null>(null);

  // Supplier modal state
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supService, setSupService] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supContract, setSupContract] = useState<Supplier['contractType']>('عقد شهري');
  const [supRetainer, setSupRetainer] = useState('0');
  const [supStatus, setSupStatus] = useState<Supplier['status']>('نشط');
  const [supReason, setSupReason] = useState('');
  const [supError, setSupError] = useState<string | null>(null);
  const [deletingSupplier, setDeletingSupplier] = useState<Supplier | null>(null);

  // Inventory modal state
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [editingInv, setEditingInv] = useState<InventoryItem | null>(null);
  const [invName, setInvName] = useState('');
  const [invCategory, setInvCategory] = useState('مستلزمات صيانة');
  const [invQty, setInvQty] = useState('1');
  const [invMin, setInvMin] = useState('1');
  const [invUnitLabel, setInvUnitLabel] = useState('قطعة');
  const [invLocation, setInvLocation] = useState('غرفة المخزن');
  const [invReason, setInvReason] = useState('');
  const [invError, setInvError] = useState<string | null>(null);
  const [deletingInv, setDeletingInv] = useState<InventoryItem | null>(null);

  const openSupplierModal = (s?: Supplier) => {
    setSupError(null);
    setSupReason('');
    if (s) {
      setEditingSupplier(s);
      setSupName(s.name);
      setSupService(s.service);
      setSupPhone(s.phone);
      setSupContract(s.contractType);
      setSupRetainer(String(s.monthlyRetainerEgp));
      setSupStatus(s.status);
    } else {
      setEditingSupplier(null);
      setSupName('');
      setSupService('');
      setSupPhone('');
      setSupContract('عقد شهري');
      setSupRetainer('0');
      setSupStatus('نشط');
    }
    setSupplierModalOpen(true);
  };

  const handleSaveSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpsertSupplier) return;
    setSupError(null);
    if (!supName.trim()) {
      setSupError('يرجى إدخال اسم المورد أو الشركة.');
      return;
    }
    if (!supService.trim()) {
      setSupError('يرجى إدخال نوع الخدمة المقدمة.');
      return;
    }
    const cleanPhone = supPhone.trim();
    if (cleanPhone && cleanPhone !== '—') {
      const check = validateEgyptianPhone(cleanPhone);
      if (!check.ok) {
        setSupError(check.error ?? 'رقم هاتف المورد غير صالح.');
        return;
      }
    }
    if (editingSupplier && isPresident && supReason.trim().length < 3) {
      setSupError('يرجى كتابة سبب التعديل لرقابة أمين الصندوق ومجلس الإدارة.');
      return;
    }
    const res = onUpsertSupplier(
      {
        id: editingSupplier?.id,
        name: supName.trim(),
        service: supService.trim() || 'خدمات عامة',
        phone: cleanPhone || '—',
        contractType: supContract,
        monthlyRetainerEgp: Math.max(0, Number(supRetainer) || 0),
        status: supStatus,
      },
      supReason.trim() || undefined
    );
    if (!res.ok) {
      setSupError(res.error ?? 'تعذر حفظ المورد.');
      return;
    }
    setSupplierModalOpen(false);
    setNotice(editingSupplier ? 'تم تحديث المورد وتسجيل الإجراء في سجل الرقابة.' : 'تمت إضافة المورد بنجاح.');
  };

  const openInvModal = (item?: InventoryItem) => {
    setInvError(null);
    setInvReason('');
    if (item) {
      setEditingInv(item);
      setInvName(item.name);
      setInvCategory(item.category);
      setInvQty(String(item.quantity));
      setInvMin(String(item.minThreshold));
      setInvUnitLabel(item.unitLabel);
      setInvLocation(item.location);
    } else {
      setEditingInv(null);
      setInvName('');
      setInvCategory('مستلزمات صيانة');
      setInvQty('1');
      setInvMin('1');
      setInvUnitLabel('قطعة');
      setInvLocation('غرفة المخزن');
    }
    setInvModalOpen(true);
  };

  const handleSaveInv = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpsertInventory) return;
    setInvError(null);
    if (!invName.trim()) {
      setInvError('يرجى إدخال اسم صنف المخزون.');
      return;
    }
    if (editingInv && isPresident && invReason.trim().length < 3) {
      setInvError('يرجى كتابة سبب التعديل لرقابة أمين الصندوق ومجلس الإدارة.');
      return;
    }
    const res = onUpsertInventory(
      {
        id: editingInv?.id,
        name: invName.trim(),
        category: invCategory.trim() || 'عام',
        quantity: Math.max(0, Number(invQty) || 0),
        minThreshold: Math.max(0, Number(invMin) || 0),
        unitLabel: invUnitLabel.trim() || 'وحدة',
        location: invLocation.trim() || 'المخزن',
      },
      invReason.trim() || undefined
    );
    if (!res.ok) {
      setInvError(res.error ?? 'تعذر حفظ صنف المخزون.');
      return;
    }
    setInvModalOpen(false);
    setNotice(editingInv ? 'تم تحديث صنف المخزون وتسجيل الإجراء في سجل الرقابة.' : 'تمت إضافة صنف المخزون بنجاح.');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الموردون والمخزون التشغيلي
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          متابعة عقود الصيانة والخدمات مع التحكم الفوري في كميات المخزون.
        </p>
      </div>

      {notice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline">
            إخفاء
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">
              سجل الموردين وعقود الخدمة
            </h2>
            {onUpsertSupplier && (
              <button
                type="button"
                onClick={() => openSupplierModal()}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مورد</span>
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {building.suppliers.map((s) => (
              <div key={s.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 break-words">
                    {s.name}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{s.service}</div>
                  <div className="text-xs text-slate-500 mt-1 font-mono-num">
                    {s.phone} · {s.contractType}
                  </div>
                </div>
                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="text-left">
                    <div className="font-mono-num text-sm font-semibold text-slate-900">
                      {s.monthlyRetainerEgp > 0
                        ? `${formatEgp(s.monthlyRetainerEgp)} / شهر`
                        : 'حسب الاستدعاء'}
                    </div>
                    <div className="text-xs text-emerald-700 font-medium mt-0.5">
                      {s.status}
                    </div>
                  </div>
                  {isPresident && onUpsertSupplier && onDeleteSupplier && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openSupplierModal(s)}
                        className="text-xs font-medium text-teal-700 hover:underline"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingSupplier(s)}
                        className="text-xs font-medium text-rose-700 hover:underline"
                      >
                        حذف
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {building.suppliers.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                لا يوجد موردون مسجلون حالياً.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">
              جرد المخزون والمستلزمات
            </h2>
            {onUpsertInventory && (
              <button
                type="button"
                onClick={() => openInvModal()}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صنف</span>
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {building.inventory.map((inv) => {
              const low = inv.quantity <= inv.minThreshold;
              return (
                <div
                  key={inv.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 break-words">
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
                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAdjustInventory(inv.id, -1)}
                        className="w-9 h-9 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 font-mono-num"
                      >
                        −
                      </button>
                      <span className="min-w-16 text-center font-mono-num text-sm font-semibold text-slate-900">
                        {inv.quantity} {inv.unitLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAdjustInventory(inv.id, 1)}
                        className="w-9 h-9 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 font-mono-num"
                      >
                        +
                      </button>
                    </div>
                    {isPresident && onUpsertInventory && onDeleteInventory && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openInvModal(inv)}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingInv(inv)}
                          className="text-xs font-medium text-rose-700 hover:underline"
                        >
                          حذف
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {building.inventory.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                لا توجد أصناف مخزون مسجلة حالياً.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Supplier Add/Edit Modal */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveSupplier}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editingSupplier ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
            </h2>
            {supError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {supError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">اسم المورد / الشركة</span>
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">الخدمة</span>
                <input
                  type="text"
                  required
                  value={supService}
                  onChange={(e) => setSupService(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">الهاتف</span>
                  <input
                    type="text"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">نوع التعاقد</span>
                  <select
                    value={supContract}
                    onChange={(e) => setSupContract(e.target.value as Supplier['contractType'])}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="عقد شهري">عقد شهري</option>
                    <option value="عقد سنوي">عقد سنوي</option>
                    <option value="حسب الطلب">حسب الطلب</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">القيمة الشهرية (ج.م)</span>
                  <input
                    type="number"
                    min={0}
                    value={supRetainer}
                    onChange={(e) => setSupRetainer(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الحالة</span>
                  <select
                    value={supStatus}
                    onChange={(e) => setSupStatus(e.target.value as Supplier['status'])}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                  >
                    <option value="نشط">نشط</option>
                    <option value="قيد التجديد">قيد التجديد</option>
                  </select>
                </label>
              </div>
              {editingSupplier && isPresident && (
                <label className="block space-y-1">
                  <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-700" />
                    <span>سبب التعديل (للرقابة) *</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={supReason}
                    onChange={(e) => setSupReason(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                  />
                </label>
              )}
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSupplierModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inventory Add/Edit Modal */}
      {invModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSaveInv}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editingInv ? 'تعديل صنف مخزون' : 'إضافة صنف مخزون'}
            </h2>
            {invError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {invError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">اسم الصنف</span>
                <input
                  type="text"
                  required
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">التصنيف</span>
                  <input
                    type="text"
                    value={invCategory}
                    onChange={(e) => setInvCategory(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الموقع</span>
                  <input
                    type="text"
                    value={invLocation}
                    onChange={(e) => setInvLocation(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-slate-600">الكمية</span>
                  <input
                    type="number"
                    min={0}
                    value={invQty}
                    onChange={(e) => setInvQty(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الحد الأدنى</span>
                  <input
                    type="number"
                    min={0}
                    value={invMin}
                    onChange={(e) => setInvMin(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">الوحدة</span>
                  <input
                    type="text"
                    value={invUnitLabel}
                    onChange={(e) => setInvUnitLabel(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
              </div>
              {editingInv && isPresident && (
                <label className="block space-y-1">
                  <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-700" />
                    <span>سبب التعديل (للرقابة) *</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={invReason}
                    onChange={(e) => setInvReason(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                  />
                </label>
              )}
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setInvModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {deletingSupplier && onDeleteSupplier && (
        <PresidentReasonModal
          title={`حذف المورد: ${deletingSupplier.name}`}
          description="سيتم حذف المورد وتوثيق النسخة الأصلية في سجل رقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingSupplier(null)}
          onConfirm={(reason) => {
            const res = onDeleteSupplier(deletingSupplier.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف المورد.';
            setNotice(`تم حذف المورد ${deletingSupplier.name} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingSupplier(null);
            return null;
          }}
        />
      )}

      {deletingInv && onDeleteInventory && (
        <PresidentReasonModal
          title={`حذف الصنف: ${deletingInv.name}`}
          description="سيتم حذف الصنف من المخزون وتوثيق النسخة الأصلية في سجل رقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeletingInv(null)}
          onConfirm={(reason) => {
            const res = onDeleteInventory(deletingInv.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف الصنف.';
            setNotice(`تم حذف الصنف ${deletingInv.name} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingInv(null);
            return null;
          }}
        />
      )}
    </div>
  );
};

export const MeetingsVotingScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  onCastVote: (meetingId: string, vote: 'yes' | 'no' | 'abstain') => void;
  onUpsertMeeting?: (
    meeting: Omit<MeetingAgendaItem, 'id' | 'votesYes' | 'votesNo' | 'votesAbstain'> & {
      id?: string;
    },
    reason?: string
  ) => ActionOutcome;
  onDeleteMeeting?: (meetingId: string, reason: string) => ActionOutcome;
}> = ({ building, activeRole, onCastVote, onUpsertMeeting, onDeleteMeeting }) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MeetingAgendaItem | null>(null);
  const [meetingTitle, setMeetingTitle] = useState('الجمعية العمومية');
  const [meetingDate, setMeetingDate] = useState(getTodayIsoDate());
  const [motionTitle, setMotionTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<MeetingAgendaItem['status']>('التصويت مفتوح');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<MeetingAgendaItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openModal = (m?: MeetingAgendaItem) => {
    setError(null);
    setReason('');
    if (m) {
      setEditing(m);
      setMeetingTitle(m.meetingTitle);
      setMeetingDate(m.meetingDate);
      setMotionTitle(m.motionTitle);
      setDescription(m.description);
      setStatus(m.status);
    } else {
      setEditing(null);
      setMeetingTitle('اجتماع الجمعية العمومية');
      setMeetingDate(getTodayIsoDate());
      setMotionTitle('');
      setDescription('');
      setStatus('التصويت مفتوح');
    }
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpsertMeeting) return;
    setError(null);
    if (editing && isPresident && reason.trim().length < 3) {
      setError('يرجى كتابة سبب التعديل لرقابة أمين الصندوق وعضو مجلس الإدارة.');
      return;
    }
    const res = onUpsertMeeting(
      {
        id: editing?.id,
        meetingTitle: meetingTitle.trim() || 'الجمعية العمومية',
        meetingDate,
        motionTitle: motionTitle.trim(),
        description: description.trim(),
        status,
      },
      reason.trim() || undefined
    );
    if (!res.ok) {
      setError(res.error ?? 'تعذر حفظ القرار.');
      return;
    }
    setModalOpen(false);
    setNotice(editing ? 'تم تعديل القرار وتسجيل الإجراء في سجل الرقابة.' : 'تم طرح القرار للتصويت بنجاح.');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الجمعية العمومية والتصويت
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            طرح قرارات الملاك واستطلاع التصويت عليها بشفافية كاملة.
          </p>
        </div>
        {onUpsertMeeting && (
          <button
            type="button"
            onClick={() => openModal()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>طرح قرار للتصويت</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline">
            إخفاء
          </button>
        </div>
      )}

      <div className="space-y-4">
        {building.meetings.map((m) => {
          const total = m.votesYes + m.votesNo + m.votesAbstain;
          const yesPct = total > 0 ? Math.round((m.votesYes / total) * 100) : 0;
          return (
            <div
              key={m.id}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 font-mono-num">
                    {m.meetingTitle} · {m.meetingDate}
                  </div>
                  <h2 className="font-display text-base font-bold text-slate-900 mt-1 break-words">
                    {m.motionTitle}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1">{m.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-semibold text-teal-700 whitespace-nowrap">
                    {m.status}
                  </span>
                  {isPresident && onUpsertMeeting && (
                    <button
                      type="button"
                      onClick={() => openModal(m)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 border border-teal-200 text-teal-800 rounded-lg text-xs font-medium"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                  )}
                  {isPresident && onDeleteMeeting && (
                    <button
                      type="button"
                      onClick={() => setDeleting(m)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono-num">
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

              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 pt-1">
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
                      className={`px-3.5 py-2.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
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
        {building.meetings.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            لا توجد قرارات أو اجتماعات مطروحة للتصويت حالياً.
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <form
            noValidate
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editing ? 'تعديل القرار' : 'طرح قرار جديد للتصويت'}
            </h2>
            {error && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {error}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">عنوان الاجتماع</span>
                  <input
                    type="text"
                    required
                    value={meetingTitle}
                    onChange={(e) => setMeetingTitle(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">التاريخ</span>
                  <input
                    type="date"
                    required
                    value={meetingDate}
                    onChange={(e) => setMeetingDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-slate-600">عنوان القرار / البند</span>
                <input
                  type="text"
                  required
                  value={motionTitle}
                  onChange={(e) => setMotionTitle(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">التفاصيل</span>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">الحالة</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as MeetingAgendaItem['status'])}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="التصويت مفتوح">التصويت مفتوح</option>
                  <option value="معتمد">معتمد</option>
                  <option value="مرفوض">مرفوض</option>
                </select>
              </label>
              {editing && isPresident && (
                <label className="block space-y-1">
                  <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-700" />
                    <span>سبب التعديل (للرقابة) *</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm"
                  />
                </label>
              )}
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {deleting && onDeleteMeeting && (
        <PresidentReasonModal
          title={`حذف القرار: ${deleting.motionTitle}`}
          description="سيتم حذف البند من سجل الجمعية العمومية وتوثيق النسخة الأصلية لرقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الحذف تحت الرقابة"
          variant="danger"
          onCancel={() => setDeleting(null)}
          onConfirm={(delReason) => {
            const res = onDeleteMeeting(deleting.id, delReason);
            if (!res.ok) return res.error ?? 'تعذر حذف القرار.';
            setNotice('تم حذف القرار وتسجيل الإجراء في سجل الرقابة.');
            setDeleting(null);
            return null;
          }}
        />
      )}
    </div>
  );
};

export const InvitationsQrScreen: React.FC<{
  building: BuildingData;
  activeRole: DemoRole;
  isLiveMode?: boolean;
  sovereignDeliveryCode?: string;
  onAddInvitation: (inv: Omit<Invitation, 'id' | 'code' | 'status'>) => void;
  onDeleteInvitation?: (invitationId: string, reason: string) => ActionOutcome;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  sovereignDeliveryCode,
  onAddInvitation,
  onDeleteInvitation,
}) => {
  const isPresident = activeRole === 'رئيس اتحاد الملاك';
  const [selectedId, setSelectedId] = useState(
    building.invitations[0]?.id ?? ''
  );
  const [inviteeName, setInviteeName] = useState('');
  const [phone, setPhone] = useState('');
  const [unitCode, setUnitCode] = useState(building.units[0]?.code ?? '');
  const [role, setRole] = useState<DemoRole>('مالك وحدة');
  const [deletingInv, setDeletingInv] = useState<Invitation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [invError, setInvError] = useState<string | null>(null);

  useEffect(() => {
    setUnitCode(building.units[0]?.code ?? '');
  }, [building.id, building.units.length]);

  const activeInv =
    building.invitations.find((i) => i.id === selectedId) ??
    building.invitations[0];

  const [copiedInv, setCopiedInv] = useState(false);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setInvError(null);
    if (!inviteeName.trim()) {
      setInvError('يرجى إدخال اسم الشخص المدعو.');
      return;
    }
    const cleanPhone = phone.trim();
    if (cleanPhone && cleanPhone !== '—') {
      const check = validateEgyptianPhone(cleanPhone);
      if (!check.ok) {
        setInvError(check.error ?? 'رقم الهاتف غير صالح.');
        return;
      }
    }
    const expiryDate = new Date(`${getTodayIsoDate()}T00:00:00Z`);
    expiryDate.setUTCDate(expiryDate.getUTCDate() + 30);
    onAddInvitation({
      inviteeName: inviteeName.trim(),
      phone: cleanPhone || '—',
      unitCode: unitCode || '101',
      role,
      expiresAt: expiryDate.toISOString().slice(0, 10),
    });
    setInviteeName('');
    setPhone('');
    setNotice('تم توليد رمز الدعوة للاستخدام لمرة واحدة بنجاح.');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الدعوات ورمز الاستجابة السريعة (QR)
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          {isLiveMode
            ? 'توليد دعوات انضمام حقيقية للاستخدام مرة واحدة ومشاركتها عبر واتساب أو QR.'
            : 'توليد دعوات انضمام (استخدام واحد لكل كود) مع معاينة بصرية لرمز QR.'}
        </p>
      </div>

      {notice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline">
            إخفاء
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        <div className="lg:col-span-7 space-y-5 sm:space-y-6">
          <form
            noValidate
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
          >
            <h2 className="font-display text-base font-bold text-slate-900">
              إنشاء دعوة جديدة (استخدام واحد)
            </h2>
            {invError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {invError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600">اسم المدعو *</span>
                <input
                  type="text"
                  value={inviteeName}
                  onChange={(e) => {
                    setInviteeName(e.target.value);
                    setInvError(null);
                  }}
                  placeholder="الاسم الكامل"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">رقم الهاتف (مصري)</span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setInvError(null);
                  }}
                  placeholder="01012345678"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الوحدة</span>
                <select
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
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
                  onChange={(e) => setRole(e.target.value as DemoRole)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  {UNIFIED_ASSOCIATION_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="submit"
              className="w-full sm:w-auto px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
            >
              توليد رمز الدعوة
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {building.invitations.map((inv) => (
              <div
                key={inv.id}
                onClick={() => setSelectedId(inv.id)}
                className={`p-4 text-right flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors ${
                  activeInv?.id === inv.id ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {inv.inviteeName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono-num break-all">
                    {inv.code} · وحدة {inv.unitCode} · {inv.role}
                  </div>
                  {inv.status === 'مستخدمة' && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      استُخدم بواسطة: {inv.usedByName || 'عضو منضم'}
                      {inv.usedAt ? ` · ${inv.usedAt}` : ''}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                  <span
                    className={`text-xs font-semibold ${
                      inv.status === 'مستخدمة'
                        ? 'text-slate-500'
                        : inv.expiresAt && inv.expiresAt < getTodayIsoDate()
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {inv.status === 'نشطة' && inv.expiresAt && inv.expiresAt < getTodayIsoDate()
                      ? 'منتهية'
                      : inv.status}
                  </span>
                  {isPresident && onDeleteInvitation && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingInv(inv);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>إلغاء وحذف</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
            {building.invitations.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                لا توجد دعوات منشأة حالياً.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col items-center text-center space-y-4">
          {activeInv ? (() => {
            const joinUrl = buildInviteJoinUrl(building.id, activeInv.code, sovereignDeliveryCode);
            const inviteMsg = buildInviteWhatsAppMessage({
              buildingName: building.name,
              roleLabel: activeInv.role,
              unitLabel: `شقة ${activeInv.unitCode}`,
              inviteCode: activeInv.code,
              joinUrl,
              expiresAt: activeInv.expiresAt,
            });
            return (
              <>
                <div className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-2.5 py-1">
                  {isLiveMode
                    ? 'رمز QR فعلي — امسحه بكاميرا الهاتف لفتح الدعوة فوراً'
                    : 'رمز QR فعلي (دعوة معاينة) — يفتح رابط الانضمام مباشرة'}
                </div>
                <QrVisual value={joinUrl} code={activeInv.code} size={196} />
                <div className="min-w-0 max-w-full">
                  <div className="font-display text-base font-bold text-slate-900 break-words">
                    {activeInv.inviteeName}
                  </div>
                  <div className="font-mono-num text-sm text-teal-800 font-semibold mt-1 break-all">
                    {activeInv.code}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    الوحدة: {activeInv.unitCode} · الصلاحية: {activeInv.role}
                  </div>
                  <div className="text-xs text-slate-400 font-mono-num mt-0.5">
                    صالح حتى {activeInv.expiresAt} · الحالة: {activeInv.status}
                  </div>
                  {activeInv.status === 'مستخدمة' && (
                    <div className="text-xs text-slate-600 mt-1">
                      مستهلك بواسطة: {activeInv.usedByName || 'عضو منضم'}
                      {activeInv.usedAt ? ` (${activeInv.usedAt})` : ''}
                    </div>
                  )}
                </div>
                <div
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono-num text-slate-600 break-all text-left"
                  dir="ltr"
                >
                  {joinUrl}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1 w-full">
                  <a
                    href={buildWhatsAppShareUrl(inviteMsg, activeInv.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>إرسال عبر واتساب</span>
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
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-slate-200 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedInv ? 'تم النسخ' : 'نسخ الدعوة والرابط'}</span>
                  </button>
                  <a
                    href={joinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح رابط الدعوة</span>
                  </a>
                </div>
              </>
            );
          })() : (
            <div className="text-sm text-slate-500 py-8">اختر دعوة لمعاينة رمز QR.</div>
          )}
        </div>
      </div>

      {deletingInv && onDeleteInvitation && (
        <PresidentReasonModal
          title={`إلغاء وحذف الدعوة (${deletingInv.code})`}
          description="سيتم حذف الدعوة فوراً وتوثيق الإجراء في سجل رقابة أمين الصندوق وعضو مجلس الإدارة."
          confirmLabel="تأكيد الإلغاء والحذف"
          variant="danger"
          onCancel={() => setDeletingInv(null)}
          onConfirm={(reason) => {
            const res = onDeleteInvitation(deletingInv.id, reason);
            if (!res.ok) return res.error ?? 'تعذر حذف الدعوة.';
            setNotice(`تم إلغاء وحذف الدعوة ${deletingInv.code} وتسجيل الإجراء في سجل الرقابة.`);
            setDeletingInv(null);
            return null;
          }}
        />
      )}
    </div>
  );
};

export const ReportsCenterScreen: React.FC<{
  building: BuildingData;
  isLiveMode?: boolean;
}> = ({ building, isLiveMode = false }) => {
  const [previewDoc, setPreviewDoc] = useState<
    'liquidity' | 'arrears' | 'expenses' | 'budget' | null
  >(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [periodFrom, setPeriodFrom] = useState<string>('');
  const [periodTo, setPeriodTo] = useState<string>('');

  const inRange = (dateStr: string) => {
    const ym = (dateStr || '').slice(0, 7);
    if (periodFrom && ym < periodFrom) return false;
    if (periodTo && ym > periodTo) return false;
    return true;
  };

  const hasPeriodFilter = Boolean(periodFrom || periodTo);
  const scopedBuilding: BuildingData = hasPeriodFilter
    ? {
        ...building,
        charges: building.charges.filter((c) => inRange(c.period || c.createdAt)),
        receipts: building.receipts.filter((r) => inRange(r.issuedAt)),
        incomeExpenses: building.incomeExpenses.filter((e) => inRange(e.date)),
      }
    : building;

  const summary = computeBuildingSummary(scopedBuilding);
  const currentYear = (periodFrom || periodTo || getTodayIsoDate()).slice(0, 4);
  const budget = computeBudgetVariance(scopedBuilding, currentYear);

  const docs = [
    {
      id: 'liquidity' as const,
      title: 'ملخص الموقف المالي والسيولة الختامية',
      desc: 'تقرير شامل بأرصدة الصندوق والبنك والاحتياطي وإجمالي المتحصلات.',
      metric: formatEgp(summary.totalLiquidity),
      onCsv: async () => {
        const { buildFinancialSummaryCsv, triggerFileDownload } = await import(
          '../utils/exporters'
        );
        triggerFileDownload(
          `${building.id}-financial-summary.csv`,
          buildFinancialSummaryCsv(scopedBuilding),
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
      onCsv: async () => {
        const { buildUnitReceivablesCsv, triggerFileDownload } = await import(
          '../utils/exporters'
        );
        triggerFileDownload(
          `${building.id}-unit-receivables.csv`,
          buildUnitReceivablesCsv(scopedBuilding),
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
      onCsv: async () => {
        const { buildExpensesCsv, triggerFileDownload } = await import(
          '../utils/exporters'
        );
        triggerFileDownload(
          `${building.id}-expenses-income.csv`,
          buildExpensesCsv(scopedBuilding),
          'text/csv;charset=utf-8'
        );
        setExportNotice('تم تنزيل سجل المصروفات والإيرادات بصيغة CSV (UTF-8 BOM).');
      },
    },
    {
      id: 'budget' as const,
      title: `تقرير الميزانية مقابل الفعلي (${budget.fiscalYear})`,
      desc: 'مقارنة الميزانية المخططة مع المصروفات المرحّلة فعلياً مع فصل الوفر عن التجاوز.',
      metric: `وفر ${formatMinorEgp(budget.totalSavingsMinor)} · تجاوز ${formatMinorEgp(budget.totalOverrunMinor)}`,
      onCsv: async () => {
        const { buildBudgetVarianceCsv, triggerFileDownload } = await import(
          '../utils/exporters'
        );
        triggerFileDownload(
          `${building.id}-budget-variance-${currentYear}.csv`,
          buildBudgetVarianceCsv(scopedBuilding, currentYear),
          'text/csv;charset=utf-8'
        );
        setExportNotice('تم تنزيل تقرير الميزانية مقابل الفعلي بصيغة CSV (UTF-8 BOM).');
      },
    },
  ];

  const handleDownloadExcelWorkbook = async () => {
    const { buildFinancialWorkbookExcelXml, triggerFileDownload } = await import(
      '../utils/exporters'
    );
    const xml = buildFinancialWorkbookExcelXml(scopedBuilding, currentYear);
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
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            التقارير ومركز المستندات والتصدير
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            معاينة وطباعة وتصدير تقارير العقار إلى ملفات CSV و Excel (.xls) و PDF بدقة القرش.
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-200 text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة / حفظ PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadExcelWorkbook()}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>تصدير حزمة Excel (.xls)</span>
          </button>
        </div>
      </div>

      {/* Period range filter (C6) */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-end gap-3 text-xs">
        <label className="space-y-1 flex-1">
          <span className="text-slate-600 font-medium">من شهر</span>
          <input
            type="month"
            value={periodFrom}
            onChange={(e) => setPeriodFrom(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num bg-white"
          />
        </label>
        <label className="space-y-1 flex-1">
          <span className="text-slate-600 font-medium">إلى شهر</span>
          <input
            type="month"
            value={periodTo}
            onChange={(e) => setPeriodTo(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num bg-white"
          />
        </label>
        {hasPeriodFilter && (
          <button
            type="button"
            onClick={() => {
              setPeriodFrom('');
              setPeriodTo('');
            }}
            className="px-3.5 py-2.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            عرض كل الفترات
          </button>
        )}
      </div>

      {hasPeriodFilter && (
        <div className="px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900">
          التقارير والتصدير مفلترة حالياً على الفترة:{' '}
          <strong className="font-mono-num">
            {periodFrom || 'البداية'} ← {periodTo || 'الآن'}
          </strong>
        </div>
      )}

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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {docs.map((doc) => (
          <div
            key={doc.id}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4"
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
                className="flex-1 py-2.5 px-3 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
              >
                معاينة المستند
              </button>
              <button
                type="button"
                onClick={() => void doc.onCsv()}
                className="inline-flex items-center gap-1.5 py-2.5 px-3 border border-teal-600 bg-teal-50 text-teal-900 text-xs font-semibold rounded-lg hover:bg-teal-100 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {previewDoc && (
        <div className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-4">
          <div className="print-modal-content bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-4 sm:p-6 space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                {!isLiveMode && (
                  <div className="text-[11px] font-semibold text-amber-800">
                    DEMO / NON-PRODUCTION REPORT PREVIEW
                  </div>
                )}
                <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 mt-1">
                  {docs.find((d) => d.id === previewDoc)?.title}
                </h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  {building.associationName}
                  {hasPeriodFilter
                    ? ` · الفترة: ${periodFrom || 'البداية'} ← ${periodTo || 'الآن'}`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 shrink-0"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة / PDF</span>
              </button>
            </div>

            {previewDoc === 'liquidity' && (
              <dl className="divide-y divide-slate-100 text-sm">
                <div className="py-2.5 flex justify-between gap-2">
                  <dt className="text-slate-600">الصندوق النقدي</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatEgp(summary.cash)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-2">
                  <dt className="text-slate-600">الحساب البنكي الجاري</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatEgp(summary.bank)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-2">
                  <dt className="text-slate-600">صندوق الاحتياطي الرأسمالي</dt>
                  <dd className="font-mono-num font-semibold">
                    {formatEgp(summary.reserve)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-2 font-bold text-base">
                  <dt className="text-slate-900">إجمالي السيولة المتاحة</dt>
                  <dd className="font-mono-num text-teal-800">
                    {formatEgp(summary.totalLiquidity)}
                  </dd>
                </div>
              </dl>
            )}

            {previewDoc === 'arrears' && (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between gap-2 py-2 border-b border-slate-100">
                  <span className="text-slate-600">إجمالي المطالبات</span>
                  <span className="font-mono-num font-semibold">
                    {formatEgp(summary.totalBilled)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-2 border-b border-slate-100">
                  <span className="text-slate-600">إجمالي المحصل (بما يشمل الدفعات المقدمة)</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatEgp(summary.totalCollected)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-2 border-b border-slate-100 font-bold">
                  <span className="text-slate-900">إجمالي المتأخرات المستحقة</span>
                  <span className="font-mono-num text-amber-700">
                    {formatEgp(summary.totalArrears)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-2">
                  <span className="text-slate-600">دفعات مقدمة (رصيد دائن — حساب 2100)</span>
                  <span className="font-mono-num font-semibold text-teal-700">
                    {formatEgp(summary.totalAdvanceCredits)}
                  </span>
                </div>
              </div>
            )}

            {previewDoc === 'expenses' && (
              <div className="divide-y divide-slate-100 text-xs">
                {scopedBuilding.incomeExpenses.map((e) => (
                  <div key={e.id} className="py-2.5 flex justify-between gap-4">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {e.description}
                      </div>
                      <div className="text-slate-500">
                        {e.date} · {e.category} · {e.type}
                      </div>
                    </div>
                    <div className="font-mono-num font-semibold shrink-0">
                      {formatEgp(e.amountEgp)}
                    </div>
                  </div>
                ))}
                {scopedBuilding.incomeExpenses.length === 0 && (
                  <div className="py-6 text-center text-slate-500">
                    لا توجد قيود مسجلة في هذه الفترة.
                  </div>
                )}
              </div>
            )}

            {previewDoc === 'budget' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 bg-slate-50 rounded-lg">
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
                    <div className="text-emerald-700">إجمالي الوفر</div>
                    <div className="font-mono-num font-bold text-emerald-700 mt-0.5">
                      {formatMinorEgp(budget.totalSavingsMinor)}
                    </div>
                  </div>
                  <div>
                    <div className="text-rose-700">إجمالي التجاوز</div>
                    <div className="font-mono-num font-bold text-rose-700 mt-0.5">
                      {formatMinorEgp(budget.totalOverrunMinor)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">صافي الانحراف</div>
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
                    <div
                      key={r.category}
                      className={`py-2 px-2 rounded flex items-center justify-between gap-3 ${
                        r.status === 'overrun' || r.status === 'unbudgeted'
                          ? 'bg-rose-50/60'
                          : ''
                      }`}
                    >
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
                className="px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg"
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
  activeRole: DemoRole;
  isLiveMode?: boolean;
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
  onReviewOversight?: (params: {
    recordId: string;
    decision: 'approved' | 'objected';
    note?: string;
    rollback?: boolean;
  }) => ActionOutcome;
}> = ({
  building,
  activeRole,
  isLiveMode = false,
  onChangeDefaultMethod,
  onChangeBankOverdraftPolicy,
  onUpdateExpenseApprovalPolicy,
  onChangeAutoApplyAdvanceCredits,
  onToggleMemberStatus,
  onChangeMemberRole,
  onReviewOversight,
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
    setPolicyMsg('تم تحديث سياسة اعتماد المصروفات والرقابة المزدوجة بنجاح.');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
          الإعدادات والرقابة وإدارة العضوية
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1">
          سجل رقابة تعديلات وحذف رئيس الاتحاد، وضبط السياسات المالية وأدوار أعضاء الاتحاد.
        </p>
      </div>

      {/* Prominent Board Oversight Panel (Treasurer + Board Member review & rollback) */}
      {onReviewOversight && (
        <OversightBoardPanel
          records={building.oversightLog ?? []}
          activeRole={activeRole}
          onReviewOversight={onReviewOversight}
        />
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-slate-900">
          السياسة المالية الافتراضية للعقار
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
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

      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            سياسة السحب على المكشوف للحساب البنكي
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
              يسمح بالسحب البنكي فقط لرئيس الاتحاد أو أمين الصندوق مع تسجيل سبب موثق.
            </div>
          </button>
        </div>
      </div>

      {/* EXP-002: Dual-Control Expense Approval Policy */}
      <form
        onSubmit={handleSaveApprovalPolicy}
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            سياسة اعتماد المصروفات والرقابة المزدوجة
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            المصروفات التي تتجاوز الحد المحدد (أو المقدّمة من عضو مجلس إدارة) تدخل حالة «بانتظار الاعتماد» بدون أثر على الأرصدة لحين اعتمادها من دور مخوّل آخر.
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

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3 sm:gap-4 text-xs">
          <label className="flex items-center gap-2 text-slate-800 font-medium py-1">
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
              className="w-full sm:w-40 px-3 py-2.5 border border-slate-200 rounded-lg text-sm font-mono-num"
            />
          </label>

          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2.5 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800"
          >
            حفظ سياسة الاعتماد
          </button>
        </div>
      </form>

      {/* RCP-003: Advance Credit (2100) Auto-Apply Policy */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            التطبيق التلقائي للدفعات المقدمة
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
          className={`w-full sm:w-auto px-4 py-2.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
            building.autoApplyAdvanceCredits
              ? 'border-teal-600 bg-teal-50 text-teal-900'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          {building.autoApplyAdvanceCredits ? 'مفعّل تلقائياً' : 'معطّل (يدوي)'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 font-display text-base font-bold text-slate-900">
          أعضاء وصلاحيات الاتحاد {isLiveMode ? '' : '(في الذاكرة)'}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">الاسم (حساب Google)</th>
                <th className="py-3 px-4 font-semibold">اسم المدعو</th>
                <th className="py-3 px-4 font-semibold">البريد الإلكتروني</th>
                <th className="py-3 px-4 font-semibold">الوحدة</th>
                <th className="py-3 px-4 font-semibold">تاريخ الصلاحية</th>
                <th className="py-3 px-4 font-semibold">الدور والحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {building.memberships.map((mem) => {
                const effectiveDate = mem.updatedAt || mem.joinedAt;
                const displayAccountName = mem.name?.trim() || mem.email?.trim() || '—';
                return (
                  <tr key={mem.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {displayAccountName}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                      {mem.inviteeName?.trim() || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 font-mono-num whitespace-nowrap">
                      {mem.email ? mem.email : '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-slate-700 whitespace-nowrap">
                      {mem.unitSummary}
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                      <div>{effectiveDate || '—'}</div>
                      {mem.joinedAt && mem.updatedAt && mem.joinedAt !== mem.updatedAt && (
                        <div className="text-[10px] text-slate-400">
                          انضم: {mem.joinedAt}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <select
                          value={mem.role}
                          onChange={(e) =>
                            onChangeMemberRole(mem.id, e.target.value as DemoRole)
                          }
                          className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
                        >
                          {UNIFIED_ASSOCIATION_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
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
                    </td>
                  </tr>
                );
              })}
              {building.memberships.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-slate-500">
                    لا يوجد أعضاء مسجلون في هذه العمارة حالياً.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sovereign Client Firebase Connector & Rules Panel (Read-only in Demo) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">
              ربط مشروع Firebase الخاص بالعميل وقواعد الأمان
            </h2>
            {!isLiveMode && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-amber-50 text-amber-900 border border-amber-200">
                متاح للقراءة فقط في وضع العرض التجريبي
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            {!isLiveMode
              ? 'متاح للقراءة فقط في وضع العرض التجريبي — وتبقى بيانات المبنى المالية ووحداته وحساباته في التشغيل الفعلي محفوظة بالكامل داخل مشروع Firebase الخاص بالعميل وحده.'
              : 'بيانات المبنى المالية ووحداته وحساباته تبقى محفوظة بالكامل داخل مشروع Firebase الخاص بالعميل وحده — ولا يُخزَّن في المنصة سوى رابط التوجيه العام. انشر قواعد الأمان التالية داخل مشروع العميل قبل لصق الإعدادات.'}
          </p>
        </div>
        <FirestoreRulesPanel compact />
      </div>
    </div>
  );
};
