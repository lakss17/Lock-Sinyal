import { useState } from 'react';
import type { SignalPoint } from '../types/rf';

interface SignalChartProps {
  history: SignalPoint[];
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 210;
const PAD_LEFT = 46;
const PAD_RIGHT = 40;
const PAD_TOP = 16;
const PAD_BOTTOM = 28;

export function SignalChart({ history }: SignalChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const innerW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const innerH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const rsrpMin = -125;
  const rsrpMax = -60;
  const sinrMin = -5;
  const sinrMax = 30;

  const mapX = (index: number, total: number) => {
    if (total <= 1) return PAD_LEFT + innerW;
    return PAD_LEFT + (index / (total - 1)) * innerW;
  };

  const mapRsrpY = (val: number) => {
    const clamped = Math.max(rsrpMin, Math.min(rsrpMax, val));
    const ratio = (clamped - rsrpMin) / (rsrpMax - rsrpMin);
    return PAD_TOP + innerH - ratio * innerH;
  };

  const mapSinrY = (val: number) => {
    const clamped = Math.max(sinrMin, Math.min(sinrMax, val));
    const ratio = (clamped - sinrMin) / (sinrMax - sinrMin);
    return PAD_TOP + innerH - ratio * innerH;
  };

  const rsrpPath = history
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(i, history.length).toFixed(1)} ${mapRsrpY(pt.rsrp).toFixed(1)}`)
    .join(' ');

  const hasAnySinr = history.some((pt) => pt.sinrAvailable !== false);

  const sinrPath = hasAnySinr
    ? history
        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(i, history.length).toFixed(1)} ${mapSinrY(pt.sinr).toFixed(1)}`)
        .join(' ')
    : '';

  const rsrpAreaPath =
    history.length > 1
      ? `${rsrpPath} L ${mapX(history.length - 1, history.length).toFixed(1)} ${(PAD_TOP + innerH).toFixed(1)} L ${mapX(0, history.length).toFixed(1)} ${(PAD_TOP + innerH).toFixed(1)} Z`
      : '';

  const activePoint =
    hoverIdx !== null && history[hoverIdx] ? history[hoverIdx] : history[history.length - 1];
  const activeIndex = hoverIdx !== null && history[hoverIdx] ? hoverIdx : history.length - 1;

  const rsrpTicks = [-65, -85, -105, -125];
  const sinrTicks = [30, 18, 6, -5];

  return (
    <div className="w-full" data-testid="signal-chart">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
            <span className="inline-block w-3 h-0.5 bg-blue-600 dark:bg-blue-400" aria-hidden="true" />
            RSRP (dBm)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
            <span
              className="inline-block w-3 h-0.5 border-t-2 border-dashed border-emerald-600 dark:border-emerald-400"
              aria-hidden="true"
            />
            SINR (dB)
          </span>
        </div>

        {activePoint && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
            <span>{activePoint.timestamp}</span>
            <span className="text-blue-700 dark:text-blue-400 font-semibold">
              {activePoint.rsrp} dBm
            </span>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              {activePoint.sinrAvailable === false ? 'SINR N/A' : `SINR ${activePoint.sinr} dB`}
            </span>
            <span>RSRQ {activePoint.rsrq} dB</span>
          </div>
        )}
      </div>

      <div className="relative w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-1 sm:p-2">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="w-full h-auto cursor-crosshair select-none block"
          role="img"
          aria-label="Grafik real-time kekuatan sinyal RSRP dan rasio SINR"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (history.length === 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * CHART_WIDTH;
            const clamped = Math.max(PAD_LEFT, Math.min(CHART_WIDTH - PAD_RIGHT, relX));
            const ratio = (clamped - PAD_LEFT) / innerW;
            const idx = Math.round(ratio * Math.max(0, history.length - 1));
            setHoverIdx(Math.max(0, Math.min(history.length - 1, idx)));
          }}
        >
          <defs>
            <linearGradient id="rsrpFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Gridlines & Y-axis labels */}
          {rsrpTicks.map((tick, idx) => {
            const y = mapRsrpY(tick);
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                />
                <text
                  x={PAD_LEFT - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                >
                  {tick}
                </text>
                <text
                  x={CHART_WIDTH - PAD_RIGHT + 6}
                  y={y + 3.5}
                  textAnchor="start"
                  className="fill-emerald-700/80 dark:fill-emerald-400/80 font-mono text-[10px]"
                >
                  {sinrTicks[idx]}dB
                </text>
              </g>
            );
          })}

          {/* Subtle RSRP Area */}
          {rsrpAreaPath && <path d={rsrpAreaPath} fill="url(#rsrpFill)" />}

          {/* RSRP Solid Line */}
          {rsrpPath && (
            <path
              d={rsrpPath}
              fill="none"
              className="stroke-blue-600 dark:stroke-blue-400"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* SINR Dashed Line */}
          {sinrPath && (
            <path
              d={sinrPath}
              fill="none"
              className="stroke-emerald-600 dark:stroke-emerald-400"
              strokeWidth="1.75"
              strokeDasharray="4 3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Crosshair & Active Point Markers */}
          {activePoint && history.length > 0 && (
            <g>
              <line
                x1={mapX(activeIndex, history.length)}
                x2={mapX(activeIndex, history.length)}
                y1={PAD_TOP}
                y2={PAD_TOP + innerH}
                className="stroke-slate-400 dark:stroke-slate-600"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              <circle
                cx={mapX(activeIndex, history.length)}
                cy={mapRsrpY(activePoint.rsrp)}
                r="4"
                className="fill-blue-600 dark:fill-blue-400 stroke-white dark:stroke-slate-950"
                strokeWidth="1.5"
              />
              {activePoint.sinrAvailable !== false && (
                <circle
                  cx={mapX(activeIndex, history.length)}
                  cy={mapSinrY(activePoint.sinr)}
                  r="3.5"
                  className="fill-emerald-600 dark:fill-emerald-400 stroke-white dark:stroke-slate-950"
                  strokeWidth="1.5"
                />
              )}
            </g>
          )}

          {/* X-axis timestamps */}
          {history.length > 0 && (
            <g>
              <text
                x={PAD_LEFT}
                y={CHART_HEIGHT - 8}
                textAnchor="start"
                className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
              >
                {history[0].timestamp}
              </text>
              {history.length > 4 && (
                <text
                  x={PAD_LEFT + innerW / 2}
                  y={CHART_HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                >
                  {history[Math.floor(history.length / 2)].timestamp}
                </text>
              )}
              <text
                x={CHART_WIDTH - PAD_RIGHT}
                y={CHART_HEIGHT - 8}
                textAnchor="end"
                className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
              >
                {history[history.length - 1].timestamp}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
