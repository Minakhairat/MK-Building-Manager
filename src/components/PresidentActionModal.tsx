import React, { useEffect, useState } from 'react';
import { ShieldAlert, Trash2, Pencil, X } from 'lucide-react';

interface PresidentReasonModalProps {
  open?: boolean;
  mode?: 'delete' | 'edit';
  variant?: 'danger' | 'primary';
  title: string;
  description: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (reason: string) => string | null | void;
}

export const PresidentReasonModal: React.FC<PresidentReasonModalProps> = ({
  open = true,
  mode,
  variant = 'danger',
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm,
}) => {
  const effectiveMode: 'delete' | 'edit' = mode ?? (variant === 'danger' ? 'delete' : 'edit');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reason.trim();
    if (clean.length < 3) {
      setError('يرجى كتابة سبب واضح (3 أحرف على الأقل) ليظهر في سجل رقابة أمين الصندوق ومجلس الإدارة.');
      return;
    }
    const errMsg = onConfirm(clean);
    if (typeof errMsg === 'string' && errMsg.trim()) {
      setError(errMsg);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                effectiveMode === 'delete'
                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                  : 'bg-teal-50 text-teal-700 border border-teal-200'
              }`}
            >
              {effectiveMode === 'delete' ? <Trash2 className="w-5 h-5" /> : <Pencil className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 leading-snug">{title}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                صلاحية رئيس اتحاد الملاك · خاضع لرقابة أمين الصندوق وعضو مجلس الإدارة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">{description}</p>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2 text-xs text-amber-900 leading-relaxed">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            يُوثّق هذا الإجراء تلقائيًا بنسخة احتياطية قبل التنفيذ في سجل الرقابة ليراجعه أمين
            الصندوق وعضو مجلس الإدارة مع إمكانية الاعتماد أو الاعتراض والاستعادة.
          </span>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            سبب {effectiveMode === 'delete' ? 'الحذف' : 'التعديل'} (إلزامي للرقابة)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError('');
            }}
            placeholder={
              effectiveMode === 'delete'
                ? 'مثال: مطالبة مكررة أو خطأ إدخال عند تأسيس العمارة'
                : 'مثال: تصحيح بيانات الوحدة أو قيمة المطالبة بناءً على المراجعة'
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          {error && <p className="text-xs text-rose-700 mt-1.5 font-medium">{error}</p>}
        </div>

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            إلغاء
          </button>
          <button
            type="submit"
            className={`w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl text-white text-sm font-semibold ${
              effectiveMode === 'delete'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {confirmLabel ?? (effectiveMode === 'delete' ? 'تأكيد الحذف وتوثيقه' : 'تأكيد التعديل وتوثيقه')}
          </button>
        </div>
      </form>
    </div>
  );
};
