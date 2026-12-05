import React, { useState } from 'react';
import { formatEgp, minorToEgp, resolveAmountMinor } from '../utils/calculations';

export interface MonthlyPoint {
  period: string;
  label: string;
  billed: number;
  collected: number;
  expenses: number;
  balance: number;
}

export const CollectionsVsAssessmentsChart: React.FC<{ data: MonthlyPoint[] }> = ({
  data,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(
    1000,
    ...data.flatMap((d) => [d.billed, d.collected])
  );

  const width = 580;
  const height = 220;
  const padX = 48;
  const padTop = 18;
  const padBottom = 38;
  const plotH = height - padTop - padBottom;
  const plotW = width - padX * 2;
  const groupW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.min(20, Math.max(10, groupW * 0.28));

  if (data.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        لا توجد مطالبات أو تحصيلات مسجلة بعد لعرض المقارنة الشهرية.
      </div>
    );
  }

  const active = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="space-y-3 w-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
            المطالبات المفوترة
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" />
            التحصيلات الفعلية
          </span>
        </div>
        <div className="font-mono-num text-[11px] sm:text-xs text-slate-700 min-h-4 break-words">
          {active
            ? `${active.label}: مطالبات ${formatEgp(active.billed)} / محصّل ${formatEgp(active.collected)}`
            : 'المس أو مرّر على الأعمدة لعرض التفاصيل'}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-48 sm:h-56 block"
        role="img"
        aria-label="رسم بياني للمطالبات مقابل التحصيلات الشهرية"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padTop + plotH * (1 - ratio);
          const val = Math.round(maxVal * ratio);
          return (
            <g key={ratio}>
              <line
                x1={padX}
                x2={width - 12}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text
                x={padX - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px]"
                style={{ fontFamily: 'IBM Plex Mono, monospace' }}
              >
                {val >= 1000 ? `${Math.round(val / 1000)}k` : val}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padX + idx * groupW + groupW / 2;
          const hBilled = (d.billed / maxVal) * plotH;
          const hCollected = (d.collected / maxVal) * plotH;
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={d.period}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={cx - groupW / 2 + 2}
                y={padTop}
                width={groupW - 4}
                height={plotH}
                fill={isHovered ? '#f1f5f9' : 'transparent'}
                rx={4}
              />
              <rect
                x={cx - barW - 2}
                y={padTop + plotH - hBilled}
                width={barW}
                height={Math.max(2, hBilled)}
                rx={3}
                fill={isHovered ? '#94a3b8' : '#cbd5e1'}
              />
              <rect
                x={cx + 2}
                y={padTop + plotH - hCollected}
                width={barW}
                height={Math.max(2, hCollected)}
                rx={3}
                fill={isHovered ? '#0f766e' : '#0d9488'}
              />
              <text
                x={cx}
                y={height - 14}
                textAnchor="middle"
                className="fill-slate-500 text-[10px]"
              >
                {d.label.split(' ')[0]}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface ExpenseSlice {
  category: string;
  amountEgp: number;
  color: string;
}

const SLICE_COLORS = ['#0f766e', '#0369a1', '#b45309', '#475569', '#059669', '#64748b'];

export const ExpenseBreakdownChart: React.FC<{
  entries: Array<{
    category: string;
    amountEgp: number;
    amountMinor?: number;
    type: string;
    status?: string;
    isReversal?: boolean;
  }>;
}> = ({ entries }) => {
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const groupedMinor = new Map<string, number>();
  for (const e of entries) {
    if (e.type !== 'مصروف') continue;
    if (e.status === 'pending_approval' || e.status === 'rejected') continue;
    const minor = resolveAmountMinor(e.amountEgp, e.amountMinor);
    const delta = e.isReversal ? -minor : minor;
    groupedMinor.set(e.category, (groupedMinor.get(e.category) ?? 0) + delta);
  }

  const slices: ExpenseSlice[] = Array.from(groupedMinor.entries())
    .filter(([, minor]) => minor > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([category, amountMinor], idx) => ({
      category,
      amountEgp: minorToEgp(amountMinor),
      color: SLICE_COLORS[idx % SLICE_COLORS.length],
    }));

  const total = slices.reduce((s, x) => s + x.amountEgp, 0);
  if (total === 0) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        لا توجد مصروفات مسجلة لعرض توزيع الفئات.
      </div>
    );
  }

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const activeSlice = slices.find((s) => s.category === selectedCat);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <div className="flex justify-center">
        <svg width="164" height="164" viewBox="0 0 164 164" className="shrink-0">
          <g transform="rotate(-90 82 82)">
            {slices.map((s) => {
              const dash = (s.amountEgp / total) * circumference;
              const currentOffset = offset;
              offset += dash;
              const isSelected = selectedCat === s.category;
              return (
                <circle
                  key={s.category}
                  cx="82"
                  cy="82"
                  r={radius}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={isSelected ? 22 : 18}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-currentOffset}
                  className="cursor-pointer transition-all"
                  onMouseEnter={() => setSelectedCat(s.category)}
                  onMouseLeave={() => setSelectedCat(null)}
                />
              );
            })}
          </g>
          <text
            x="82"
            y="76"
            textAnchor="middle"
            className="fill-slate-500 text-[10px]"
          >
            {activeSlice ? activeSlice.category : 'إجمالي المصروف'}
          </text>
          <text
            x="82"
            y="95"
            textAnchor="middle"
            className="fill-slate-900 text-xs font-semibold"
            style={{ fontFamily: 'IBM Plex Mono, monospace' }}
          >
            {formatEgp(activeSlice ? activeSlice.amountEgp : total)}
          </text>
        </svg>
      </div>

      <div className="space-y-2 min-w-0">
        {slices.map((s) => {
          const pct = ((s.amountEgp / total) * 100).toFixed(1);
          return (
            <div
              key={s.category}
              onClick={() => setSelectedCat(selectedCat === s.category ? null : s.category)}
              onMouseEnter={() => setSelectedCat(s.category)}
              onMouseLeave={() => setSelectedCat(null)}
              className={`flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                selectedCat === s.category ? 'bg-slate-100' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-slate-700 truncate">{s.category}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 font-mono-num text-slate-900">
                <span>{formatEgp(s.amountEgp)}</span>
                <span className="text-slate-400">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BalanceTrendChart: React.FC<{ data: MonthlyPoint[] }> = ({
  data,
}) => {
  if (data.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        لا توجد بيانات كافية لرسم تطور الرصيد.
      </div>
    );
  }

  const width = 580;
  const height = 160;
  const padX = 54;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padX - 16;
  const plotH = height - padTop - padBottom;

  const minVal = Math.min(...data.map((d) => d.balance)) * 0.96;
  const maxVal = Math.max(...data.map((d) => d.balance)) * 1.02;
  const span = Math.max(1000, maxVal - minVal);

  const points = data.map((d, idx) => {
    const x =
      data.length === 1
        ? padX + plotW / 2
        : padX + (idx / (data.length - 1)) * plotW;
    const y = padTop + plotH - ((d.balance - minVal) / span) * plotH;
    return { x, y, ...d };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${points[0].x},${padTop + plotH} ${polyline} ${points[points.length - 1].x},${padTop + plotH}`;

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 sm:h-40 block"
        role="img"
        aria-label="تطور الرصيد النقدي المجمع للعقار"
      >
      {[0, 0.5, 1].map((r) => {
        const y = padTop + plotH * (1 - r);
        const val = Math.round(minVal + span * r);
        return (
          <g key={r}>
            <line
              x1={padX}
              x2={width - 16}
              y1={y}
              y2={y}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
            />
            <text
              x={padX - 6}
              y={y + 3}
              textAnchor="end"
              className="fill-slate-400 text-[10px]"
              style={{ fontFamily: 'IBM Plex Mono, monospace' }}
            >
              {`${Math.round(val / 1000)}k`}
            </text>
          </g>
        );
      })}

      <polygon points={area} fill="#ccfbf1" fillOpacity="0.45" />
      <polyline
        fill="none"
        stroke="#0f766e"
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={polyline}
      />

      {points.map((p) => (
        <g key={p.period}>
          <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke="#0f766e" strokeWidth="2" />
          <text
            x={p.x}
            y={height - 8}
            textAnchor="middle"
            className="fill-slate-500 text-[10px]"
          >
            {p.label.split(' ')[0]}
          </text>
        </g>
      ))}
    </svg>
    </div>
  );
};
