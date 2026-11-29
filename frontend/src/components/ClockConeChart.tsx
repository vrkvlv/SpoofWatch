import React, { useState } from 'react';
import type { ClockConeData, SiteStatus } from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';

interface ClockConeChartProps {
  cone: ClockConeData;
  n95Minutes: number | null;
  n95UncertaintyMinutes: number;
  status: SiteStatus;
  lang: UiLang;
}

export const ClockConeChart: React.FC<ClockConeChartProps> = ({
  cone,
  n95Minutes,
  n95UncertaintyMinutes,
  status,
  lang,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const t = UI_COPY[lang];

  if (n95Minutes === null || cone.t.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#A855F7]/25 bg-[#090711] px-6 py-10 text-center">
        <div className="font-mono text-sm font-bold text-[#F7F5FF]">
          {lang === 'en' ? 'N₉₅: no data' : 'N₉₅: немає даних'}
        </div>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#9E95B3]">
          {lang === 'en'
            ? 'Server returned no measured holdover margin (requires a local clock and ≥ 60 s of clean GNSS time for Kalman calibration).'
            : 'Сервер не надав виміряний запас автономності (потрібен локальний годинник і ≥ 60 с чистого GNSS-часу для калібрування Калмана).'}
        </p>
      </div>
    );
  }

  const width = 680;
  const height = 230;
  const padLeft = 48;
  const padRight = 22;
  const padTop = 24;
  const padBottom = 32;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const timesMin = cone.t.map((sec) => sec / 60);
  const maxTMin = Math.max(...timesMin, n95Minutes * 1.18, 5);
  const maxYUs = Math.max(...cone.p95_us, cone.tolerance_us * 1.32, 1.2);

  const xScale = (min: number) =>
    padLeft + Math.min(Math.max(min / maxTMin, 0), 1) * plotW;
  const yScale = (us: number) =>
    padTop + plotH - Math.min(Math.max(us / maxYUs, 0), 1) * plotH;

  const meanPoints = timesMin
    .map((m, i) => `${xScale(m).toFixed(1)},${yScale(cone.mean_us[i] ?? 0).toFixed(1)}`)
    .join(' ');

  const p95Points = timesMin
    .map((m, i) => `${xScale(m).toFixed(1)},${yScale(cone.p95_us[i] ?? 0).toFixed(1)}`)
    .join(' ');

  const areaPath = [
    ...timesMin.map(
      (m, i) =>
        `${i === 0 ? 'M' : 'L'} ${xScale(m).toFixed(1)} ${yScale(
          cone.p95_us[i] ?? 0
        ).toFixed(1)}`
    ),
    ...[...timesMin].reverse().map((m, revIdx) => {
      const origIdx = timesMin.length - 1 - revIdx;
      const mean = cone.mean_us[origIdx] ?? 0;
      const p95 = cone.p95_us[origIdx] ?? 0;
      const lower = Math.max(0, 2 * mean - p95);
      return `L ${xScale(m).toFixed(1)} ${yScale(lower).toFixed(1)}`;
    }),
    'Z',
  ].join(' ');

  const tolY = yScale(cone.tolerance_us);
  const n95X = xScale(n95Minutes);
  const ciLeftX = xScale(Math.max(0, n95Minutes - n95UncertaintyMinutes));
  const ciRightX = xScale(Math.min(maxTMin, n95Minutes + n95UncertaintyMinutes));

  const coneStroke =
    status === 'untrusted'
      ? '#EF4444'
      : status === 'suspicious'
      ? '#F59E0B'
      : '#10B981';

  const yTicks = [0, cone.tolerance_us / 2, cone.tolerance_us, +(maxYUs * 0.92).toFixed(1)];
  const xTickStep = maxTMin <= 16 ? 2 : maxTMin <= 28 ? 5 : 10;
  const xTicks: number[] = [];
  for (let m = 0; m <= maxTMin + 0.1; m += xTickStep) {
    xTicks.push(Math.round(m));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-xs text-[#9E95B3]">
          x(t) = x₀ + y·t + ½D·t² · Kalman state-space model
        </p>
        <div className="flex items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-2 text-[#9E95B3]">
            <span className="h-0.5 w-3.5 rounded-full bg-[#C084FC]" />
            {t.coneMean}
          </span>
          <span className="inline-flex items-center gap-2 text-[#F7F5FF]">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: coneStroke }}
            />
            {t.coneP95}
          </span>
        </div>
      </div>

      <div className="lux-well rounded-xl p-3">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full select-none overflow-visible"
          role="img"
          aria-label="Kalman clock error cone"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="v5ConeGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#A855F7" stopOpacity="0.16" />
              <stop offset="68%" stopColor={coneStroke} stopOpacity="0.20" />
              <stop offset="100%" stopColor={coneStroke} stopOpacity="0.30" />
            </linearGradient>
          </defs>

          {yTicks.map((val, idx) => {
            const y = yScale(val);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="rgba(192,132,252,0.08)"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#6B6280"
                  fontSize="10.5"
                  fontFamily="var(--font-mono)"
                >
                  {val.toFixed(1)}
                </text>
              </g>
            );
          })}

          {xTicks.map((m) => {
            const x = xScale(m);
            return (
              <g key={m}>
                <line
                  x1={x}
                  y1={padTop}
                  x2={x}
                  y2={padTop + plotH}
                  stroke="rgba(192,132,252,0.05)"
                  strokeWidth="1"
                />
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#6B6280"
                  fontSize="10.5"
                  fontFamily="var(--font-mono)"
                >
                  {m}m
                </text>
              </g>
            );
          })}

          {n95Minutes <= maxTMin && (
            <rect
              x={ciLeftX}
              y={padTop}
              width={Math.max(6, ciRightX - ciLeftX)}
              height={plotH}
              fill={coneStroke}
              fillOpacity="0.08"
            />
          )}

          <path d={areaPath} fill="url(#v5ConeGrad)" />

          <line
            x1={padLeft}
            y1={tolY}
            x2={width - padRight}
            y2={tolY}
            stroke="#EF4444"
            strokeOpacity="0.85"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          <rect
            x={padLeft + 8}
            y={tolY - 17}
            width={116}
            height={15}
            rx={4}
            fill="#08060E"
            fillOpacity="0.92"
          />
          <text
            x={padLeft + 12}
            y={tolY - 6}
            fill="#EF4444"
            fontSize="10"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            LIMIT {cone.tolerance_us.toFixed(1)} µs
          </text>

          <polyline
            fill="none"
            stroke="#C084FC"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={meanPoints}
          />

          <polyline
            fill="none"
            stroke={coneStroke}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={p95Points}
          />

          {n95Minutes <= maxTMin && (
            <g>
              <line
                x1={n95X}
                y1={tolY}
                x2={n95X}
                y2={padTop + plotH}
                stroke={coneStroke}
                strokeOpacity="0.75"
                strokeWidth="1.4"
                strokeDasharray="3 3"
              />
              <circle cx={n95X} cy={tolY} r="8" fill={coneStroke} fillOpacity="0.22" />
              <circle
                cx={n95X}
                cy={tolY}
                r="4.2"
                fill={coneStroke}
                stroke="#06050A"
                strokeWidth="1.8"
              />
              <g
                transform={`translate(${Math.min(
                  Math.max(n95X - 66, padLeft + 6),
                  width - padRight - 134
                )}, ${Math.max(padTop + 4, tolY + 10)})`}
              >
                <rect
                  width="132"
                  height="22"
                  rx="6"
                  fill="#140F20"
                  stroke={coneStroke}
                  strokeOpacity="0.75"
                  strokeWidth="1.2"
                />
                <text
                  x="66"
                  y="14.5"
                  textAnchor="middle"
                  fill="#F7F5FF"
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  N₉₅ = {n95Minutes.toFixed(1)} ± {n95UncertaintyMinutes.toFixed(1)}m
                </text>
              </g>
            </g>
          )}

          {timesMin.map((m, idx) => {
            const cx = xScale(m);
            const cy = yScale(cone.p95_us[idx] ?? 0);
            const isHovered = hoverIdx === idx;
            return (
              <g key={idx}>
                {isHovered && (
                  <>
                    <line
                      x1={cx}
                      y1={padTop}
                      x2={cx}
                      y2={padTop + plotH}
                      stroke="rgba(192,132,252,0.3)"
                      strokeWidth="1"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r="4.5"
                      fill="#F7F5FF"
                      stroke={coneStroke}
                      strokeWidth="2"
                    />
                  </>
                )}
                <rect
                  x={cx - plotW / (timesMin.length * 2)}
                  y={padTop}
                  width={plotW / timesMin.length}
                  height={plotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              </g>
            );
          })}

          <text
            x={13}
            y={padTop + plotH / 2}
            transform={`rotate(-90 13 ${padTop + plotH / 2})`}
            textAnchor="middle"
            fill="#6B6280"
            fontSize="10.5"
          >
            {t.coneAxisY}
          </text>
          <text
            x={width - padRight}
            y={height - 8}
            textAnchor="end"
            fill="#6B6280"
            fontSize="10.5"
          >
            {t.coneAxisX}
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#9E95B3]">
        {hoverIdx !== null ? (
          <>
            <span>Holdover t = +{(cone.t[hoverIdx] / 60).toFixed(1)} min</span>
            <span className="text-[#C084FC]">
              Kalman Mean: {cone.mean_us[hoverIdx]?.toFixed(2)} µs
            </span>
            <span className="font-semibold text-[#F7F5FF]">
              95% Bound: {cone.p95_us[hoverIdx]?.toFixed(2)} µs
            </span>
          </>
        ) : (
          <>
            <span className="text-[#6B6280]">
              Tolerance: ±{cone.tolerance_us.toFixed(1)} µs (
              {cone.tolerance_us <= 1.0 ? 'IEEE C37.118 PMU' : 'ITU-T G.8271 5G'})
            </span>
            <span className="text-[#F7F5FF]">
              {t.coneSafeMargin}{' '}
              <strong className="text-[#C084FC]">
                {n95Minutes.toFixed(1)} ± {n95UncertaintyMinutes.toFixed(1)} min
              </strong>
            </span>
          </>
        )}
      </div>
    </div>
  );
};
