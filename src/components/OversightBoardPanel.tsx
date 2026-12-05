import React, { useState } from 'react';
import {
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { DemoRole, OversightChangeRecord, OversightEntityType } from '../types';

interface OversightBoardPanelProps {
  records: OversightChangeRecord[];
  activeRole: DemoRole;
  onReviewOversight: (params: {
    recordId: string;
    decision: 'approved' | 'objected';
    note?: string;
    rollback?: boolean;
  }) => void;
}

const ENTITY_LABELS: Record<OversightEntityType, string> = {
  building: 'بيانات العقار',
  unit: 'وحدة',
  person: 'مالك / مستأجر',
  charge: 'مطالبة مالية',
  assessment_run: 'دفعة مطالبات',
  income_expense: 'قيد مصروف / إيراد',
  payment_submission: 'طلب سداد',
  receipt: 'إيصال سداد',
  account: 'حساب مالي',
  budget: 'بند ميزانية',
  ticket: 'طلب صيانة',
  supplier: 'مورد',
  inventory: 'مخزون',
  meeting: 'بند تصويت / اجتماع',
  invitation: 'كود دعوة',
  membership: 'عضوية وصلاحية',
};

function statusText(status: 'pending' | 'approved' | 'objected'): {
  label: string;
  color: string;
} {
  if (status === 'approved') return { label: 'معتمد ومطابق', color: 'text-emerald-700' };
  if (status === 'objected') return { label: 'اعتراض رقابي', color: 'text-rose-700' };
  return { label: 'بانتظار المراجعة', color: 'text-amber-700' };
}

export const OversightBoardPanel: React.FC<OversightBoardPanelProps> = ({
  records,
  activeRole,
  onReviewOversight,
}) => {
  const [filter, setFilter] = useState<'all' | 'pending' | 'reviewed'>('all');
  const [objectingId, setObjectingId] = useState<string | null>(null);
  const [objectNote, setObjectNote] = useState('');
  const [objectRollback, setObjectRollback] = useState(false);

  const canReview = activeRole === 'أمين الصندوق' || activeRole === 'عضو مجلس إدارة';

  const pendingCount = records.filter(
    (r) =>
      !r.rolledBack &&
      (r.treasurerReview.status === 'pending' || r.boardReview.status === 'pending')
  ).length;

  const filtered = records.filter((r) => {
    const isPending =
      !r.rolledBack &&
      (r.treasurerReview.status === 'pending' || r.boardReview.status === 'pending');
    if (filter === 'pending') return isPending;
    if (filter === 'reviewed') return !isPending;
    return true;
  });

  const handleConfirmObjection = (recordId: string) => {
    if (objectNote.trim().length < 3) return;
    onReviewOversight({
      recordId,
      decision: 'objected',
      note: objectNote.trim(),
      rollback: objectRollback,
    });
    setObjectingId(null);
    setObjectNote('');
    setObjectRollback(false);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">
              سجل رقابة تعديلات وحذف رئيس اتحاد الملاك
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            كل تعديل أو حذف يُجريه رئيس اتحاد الملاك يُسجَّل هنا فورًا لمراجعة واعتماد أمين الصندوق
            وعضو مجلس الإدارة مع إمكانية الاعتراض واستعادة الحالة السابقة.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto shrink-0 overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: `الكل (${records.length})` },
              { id: 'pending', label: `بانتظار الرقابة (${pendingCount})` },
              { id: 'reviewed', label: 'تمت مراجعتها' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!canReview && (
        <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-100 text-xs text-slate-600">
          الدور الحالي: <strong className="text-slate-900">{activeRole}</strong> — صلاحية اعتماد أو
          الاعتراض واستعادة السجل مخصصة لـ <strong>أمين الصندوق</strong> و{' '}
          <strong>عضو مجلس إدارة</strong> فقط.
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="p-8 text-center">
          <ShieldCheck className="w-9 h-9 text-slate-300 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-700">
            {records.length === 0
              ? 'لا توجد تعديلات أو عمليات حذف مسجّلة من رئيس الاتحاد حتى الآن'
              : 'لا توجد سجلات مطابقة لهذا التصنيف'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            ستظهر هنا تلقائيًا أي تعديلات أو عمليات حذف يجريها رئيس اتحاد الملاك مع السبب ونسخة
            الاستعادة.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filtered.map((rec) => {
            const trStatus = statusText(rec.treasurerReview.status);
            const bdStatus = statusText(rec.boardReview.status);
            const myReview =
              activeRole === 'أمين الصندوق'
                ? rec.treasurerReview
                : activeRole === 'عضو مجلس إدارة'
                ? rec.boardReview
                : null;
            const isObjecting = objectingId === rec.id;

            return (
              <div key={rec.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          rec.actionType === 'delete' ? 'text-rose-700' : 'text-teal-700'
                        }`}
                      >
                        {rec.actionType === 'delete' ? (
                          <Trash2 className="w-3.5 h-3.5" />
                        ) : (
                          <Pencil className="w-3.5 h-3.5" />
                        )}
                        {rec.actionType === 'delete' ? 'حذف' : 'تعديل'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-semibold text-slate-700">
                        {ENTITY_LABELS[rec.entityType]}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono-num text-slate-500">
                        {rec.timestamp.slice(0, 16).replace('T', ' ')}
                      </span>
                      {rec.rolledBack && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="font-bold text-indigo-700">تم التراجع والاستعادة</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-bold text-slate-900 break-words">{rec.summary}</p>
                    <p className="text-xs text-slate-600 leading-relaxed break-words">
                      <span className="font-semibold text-slate-700">السبب الموثق:</span>{' '}
                      {rec.reason} · بواسطة {rec.actorName}
                    </p>
                  </div>
                </div>

                {/* Dual oversight review status row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">رقابة أمين الصندوق</span>
                      <span className={`font-bold ${trStatus.color}`}>{trStatus.label}</span>
                    </div>
                    {rec.treasurerReview.note && (
                      <p className="text-slate-600 mt-1 break-words">{rec.treasurerReview.note}</p>
                    )}
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">رقابة عضو مجلس الإدارة</span>
                      <span className={`font-bold ${bdStatus.color}`}>{bdStatus.label}</span>
                    </div>
                    {rec.boardReview.note && (
                      <p className="text-slate-600 mt-1 break-words">{rec.boardReview.note}</p>
                    )}
                  </div>
                </div>

                {rec.rolledBack && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                    تمت استعادة الحالة السابقة بواسطة <strong>{rec.rolledBackByRole}</strong>
                    {rec.rollbackNote ? ` — ${rec.rollbackNote}` : ''}
                  </div>
                )}

                {canReview && !rec.rolledBack && (
                  <div className="pt-1">
                    {isObjecting ? (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 space-y-2.5">
                        <label className="block text-xs font-bold text-rose-900">
                          ملاحظة الاعتراض الرقابي (إلزامي)
                        </label>
                        <input
                          type="text"
                          value={objectNote}
                          onChange={(e) => setObjectNote(e.target.value)}
                          placeholder="اكتب سبب الاعتراض أو سبب الاستعادة..."
                          className="w-full px-3 py-2 rounded-lg border border-rose-300 bg-white text-sm"
                        />
                        {rec.beforeSnapshot !== undefined && (
                          <label className="flex items-center gap-2 text-xs font-semibold text-rose-900 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={objectRollback}
                              onChange={(e) => setObjectRollback(e.target.checked)}
                              className="w-4 h-4 rounded border-rose-300 text-rose-600"
                            />
                            استعادة السجل إلى حالته السابقة فورًا (تراجع عن الإجراء)
                          </label>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={objectNote.trim().length < 3}
                            onClick={() => handleConfirmObjection(rec.id)}
                            className="px-3.5 py-2 min-h-[40px] rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white text-xs font-semibold"
                          >
                            {objectRollback ? 'تأكيد الاعتراض والاستعادة' : 'تسجيل الاعتراض'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setObjectingId(null);
                              setObjectNote('');
                              setObjectRollback(false);
                            }}
                            className="px-3 py-2 min-h-[40px] rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {myReview?.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              onReviewOversight({
                                recordId: rec.id,
                                decision: 'approved',
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            اعتماد ومطابقة ({activeRole})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setObjectingId(rec.id);
                            setObjectNote('');
                            setObjectRollback(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          تسجيل اعتراض
                        </button>
                        {rec.beforeSnapshot !== undefined && (
                          <button
                            type="button"
                            onClick={() => {
                              setObjectingId(rec.id);
                              setObjectNote('');
                              setObjectRollback(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            تراجع واستعادة
                          </button>
                        )}
                        {myReview?.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <Clock className="w-3.5 h-3.5" />
                            تمت مراجعتك كـ {activeRole}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
