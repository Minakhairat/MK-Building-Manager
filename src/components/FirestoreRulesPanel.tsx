import React, { useState } from 'react';
import { Check, Copy, Download, FileCode2, ShieldCheck } from 'lucide-react';
import firestoreRulesText from '../../firestore.rules?raw';
import { copyShareText } from '../utils/whatsappShare';

export function downloadFirestoreRulesFile(filename = 'firestore.rules'): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([firestoreRulesText], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const FirestoreRulesPanel: React.FC<{
  title?: string;
  compact?: boolean;
}> = ({
  title = 'الخطوة 1 (قبل لصق الإعدادات): نشر قواعد الأمان (firestore.rules) في مشروع العميل',
  compact = false,
}) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(!compact);

  const handleCopy = async () => {
    const ok = await copyShareText(firestoreRulesText);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs sm:text-sm font-bold text-slate-900">{title}</div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              افتح لوحة Firebase الخاصة بمشروع العميل ← <span className="font-semibold">Firestore Database</span> ←{' '}
              <span className="font-semibold">Rules</span> ← الصق القواعد التالية واضغط{' '}
              <span className="font-semibold">Publish</span> قبل لصق إعدادات المشروع أو تسجيل الدخول. القواعد مبنية بالكامل على دور العضو في مستند العضوية بدون أي بريد إلكتروني ثابت.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'تم نسخ قواعد الأمان' : 'نسخ قواعد firestore.rules'}</span>
        </button>
        <button
          type="button"
          onClick={() => downloadFirestoreRulesFile('firestore.rules')}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50"
        >
          <Download className="w-3.5 h-3.5 text-teal-700" />
          <span>تنزيل firestore.rules</span>
        </button>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-100"
        >
          <FileCode2 className="w-3.5 h-3.5" />
          <span>{expanded ? 'إخفاء نص القواعد' : 'عرض نص القواعد'}</span>
        </button>
      </div>

      {expanded && (
        <pre
          dir="ltr"
          className="max-h-64 overflow-auto p-3 bg-slate-900 text-slate-100 rounded-lg text-[11px] font-mono-num leading-relaxed whitespace-pre text-left"
        >
          {firestoreRulesText}
        </pre>
      )}
    </div>
  );
};
