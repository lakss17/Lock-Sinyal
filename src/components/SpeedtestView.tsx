import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Gauge,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  LockConfiguration,
  SpeedtestPhase,
  SpeedtestProfile,
  SpeedtestResult,
  SpeedtestSample,
  TelemetryFrame,
} from '../types/rf';
import {
  SPEEDTEST_PROFILES,
  classifySpeedQuality,
  formatSpeedtestCsv,
  mapMbpsToGaugeRatio,
  runRealSpeedtest,
} from '../utils/speedtestEngine';

interface SpeedtestViewProps {
  config: LockConfiguration;
  frame: TelemetryFrame | null;
  isNativeApk: boolean;
  results: SpeedtestResult[];
  onSaveResult: (result: SpeedtestResult) => void;
  onDeleteResult: (id: string) => void;
  onClearResults: () => void;
  onNotify: (message: string) => void;
}

const GAUGE_TICKS: Array<{ label: string; value: number }> = [
  { label: '0', value: 0 },
  { label: '10', value: 10 },
  { label: '25', value: 25 },
  { label: '50', value: 50 },
  { label: '100', value: 100 },
  { label: '250', value: 250 },
  { label: '500', value: 500 },
];

// 240-degree calibrated speedometer arc (150deg -> 390deg)
const ARC_START_DEG = 150;
const ARC_SWEEP_DEG = 240;
const CX = 150;
const CY = 136;
const R = 108;

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, radius, startAngle);
  const end = polarToCartesian(cx, cy, radius, endAngle);
  const sweep = endAngle - startAngle;
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function phaseLabel(phase: SpeedtestPhase): string {
  switch (phase) {
    case 'ping':
      return 'Mengukur Ping & Jitter...';
    case 'download':
      return 'Menguji Kecepatan Unduh...';
    case 'upload':
      return 'Menguji Kecepatan Unggah...';
    case 'done':
      return 'Pengujian Selesai';
    case 'cancelled':
      return 'Pengujian Dibatalkan';
    case 'error':
      return 'Pengujian Gagal';
    default:
      return 'Siap Menguji Koneksi';
  }
}

function qualityTone(level: 'excellent' | 'good' | 'fair' | 'poor'): string {
  switch (level) {
    case 'excellent':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'good':
      return 'text-blue-700 dark:text-blue-400';
    case 'fair':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-rose-700 dark:text-rose-400';
  }
}

export function SpeedtestView({
  config,
  frame,
  isNativeApk,
  results,
  onSaveResult,
  onDeleteResult,
  onClearResults,
  onNotify,
}: SpeedtestViewProps) {
  const [profile, setProfile] = useState<SpeedtestProfile>('standard');
  const [phase, setPhase] = useState<SpeedtestPhase>('idle');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [liveMbps, setLiveMbps] = useState<number>(0);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [jitterMs, setJitterMs] = useState<number | null>(null);
  const [downloadMbps, setDownloadMbps] = useState<number | null>(null);
  const [uploadMbps, setUploadMbps] = useState<number | null>(null);
  const [dataUsedMB, setDataUsedMB] = useState<number>(0);
  const [serverLabel, setServerLabel] = useState<string>('Cloudflare Edge (Otomatis)');
  const [samples, setSamples] = useState<SpeedtestSample[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  // Abort cleanly if user switches away mid-test
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const isRunning = phase === 'ping' || phase === 'download' || phase === 'upload';

  const activeOperator = frame?.operatorName ?? (isNativeApk ? 'Menunggu sensor modem' : 'Pratinjau Web');
  const activeCaLabel = frame?.point.caLabel ?? 'Band belum terbaca';
  const activeRsrp = frame ? frame.point.rsrp : null;
  const activeSinr = frame ? frame.point.sinr : null;
  const activeSinrAvail = frame ? frame.point.sinrAvailable !== false : false;

  const gaugeDisplayMbps =
    phase === 'download' || phase === 'upload'
      ? liveMbps
      : phase === 'done'
        ? (downloadMbps ?? 0)
        : 0;

  const gaugeRatio = mapMbpsToGaugeRatio(gaugeDisplayMbps);
  const activeArcEnd = ARC_START_DEG + Math.max(0.005, gaugeRatio) * ARC_SWEEP_DEG;
  const needleAngle = ARC_START_DEG + gaugeRatio * ARC_SWEEP_DEG;
  const needleTip = polarToCartesian(CX, CY, R - 46, needleAngle);
  const trackPath = describeArc(CX, CY, R, ARC_START_DEG, ARC_START_DEG + ARC_SWEEP_DEG);
  const fillPath =
    gaugeRatio > 0.001 ? describeArc(CX, CY, R, ARC_START_DEG, activeArcEnd) : '';

  const isUploadActive = phase === 'upload';

  const quality = useMemo(() => {
    if (phase !== 'done' || downloadMbps === null || uploadMbps === null || pingMs === null) {
      return null;
    }
    return classifySpeedQuality(downloadMbps, uploadMbps, pingMs);
  }, [phase, downloadMbps, uploadMbps, pingMs]);

  const handleStartTest = async () => {
    if (isRunning) return;

    const ac = new AbortController();
    abortRef.current = ac;

    setPhase('ping');
    setProgressPercent(3);
    setLiveMbps(0);
    setPingMs(null);
    setJitterMs(null);
    setDownloadMbps(null);
    setUploadMbps(null);
    setDataUsedMB(0);
    setSamples([]);
    setErrorMessage(null);
    setServerLabel('Cloudflare Edge (Otomatis)');

    try {
      const outcome = await runRealSpeedtest({
        profile,
        signal: ac.signal,
        onProgress: (p) => {
          setPhase(p.phase);
          setProgressPercent(p.progressPercent);
          setLiveMbps(p.currentMbps);
          if (p.pingMs !== null) setPingMs(p.pingMs);
          if (p.jitterMs !== null) setJitterMs(p.jitterMs);
          if (p.downloadMbps !== null) setDownloadMbps(p.downloadMbps);
          if (p.uploadMbps !== null) setUploadMbps(p.uploadMbps);
          setDataUsedMB(Math.round((p.dataUsedBytes / (1024 * 1024)) * 100) / 100);
          setServerLabel(p.serverLabel);
          setSamples(p.samples);
        },
      });

      setPhase('done');
      setProgressPercent(100);
      setLiveMbps(outcome.downloadMbps);
      setPingMs(outcome.pingMs);
      setJitterMs(outcome.jitterMs);
      setDownloadMbps(outcome.downloadMbps);
      setUploadMbps(outcome.uploadMbps);
      setDataUsedMB(outcome.dataUsedMB);
      setServerLabel(outcome.serverLabel);
      setSamples(outcome.samples);

      const now = new Date();
      const timestamp = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });

      const entry: SpeedtestResult = {
        id: `st-${now.getTime()}`,
        timestamp,
        epochMs: now.getTime(),
        pingMs: outcome.pingMs,
        jitterMs: outcome.jitterMs,
        downloadMbps: outcome.downloadMbps,
        uploadMbps: outcome.uploadMbps,
        dataUsedMB: outcome.dataUsedMB,
        serverLabel: outcome.serverLabel,
        profile,
        operatorName: activeOperator,
        caLabel: activeCaLabel,
        pccBand: frame?.point.pccBand ?? config.pccBandId ?? '-',
        rsrp: activeRsrp,
        sinr: activeSinr,
        sinrAvailable: activeSinrAvail,
        simSlot: config.simSlot,
      };

      onSaveResult(entry);
      onNotify(
        `Speedtest selesai: Unduh ${outcome.downloadMbps.toFixed(1)} Mbps · Unggah ${outcome.uploadMbps.toFixed(1)} Mbps · Ping ${outcome.pingMs.toFixed(0)} ms.`
      );
    } catch (err) {
      if (ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        setPhase('cancelled');
        setProgressPercent(0);
        setLiveMbps(0);
        onNotify('Pengujian kecepatan dibatalkan.');
      } else {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Gagal terhubung ke server uji. Periksa koneksi internet seluler Anda.';
        setPhase('error');
        setErrorMessage(msg);
      }
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
      }
    }
  };

  const handleCancelTest = () => {
    abortRef.current?.abort();
  };

  const handleExportCsv = () => {
    if (results.length === 0) return;
    const csv = formatSpeedtestCsv(results);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sinyallock-speedtest-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('Riwayat speedtest diekspor ke file CSV.');
  };

  // Throughput live curve geometry
  const dlSamples = useMemo(() => samples.filter((s) => s.phase === 'download'), [samples]);
  const ulSamples = useMemo(() => samples.filter((s) => s.phase === 'upload'), [samples]);

  const curveMaxY = useMemo(() => {
    const peak = samples.reduce((acc, s) => Math.max(acc, s.mbps), 0);
    if (peak <= 20) return 25;
    if (peak <= 45) return 50;
    if (peak <= 90) return 100;
    if (peak <= 180) return 200;
    return Math.ceil((peak * 1.2) / 50) * 50;
  }, [samples]);

  const buildCurvePath = (pts: SpeedtestSample[], width: number, height: number, padL: number, padR: number, padT: number, padB: number) => {
    if (pts.length === 0) return { line: '', area: '' };
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const mapX = (i: number) =>
      pts.length <= 1 ? padL + innerW : padL + (i / (pts.length - 1)) * innerW;
    const mapY = (v: number) => {
      const clamped = Math.max(0, Math.min(curveMaxY, v));
      return padT + innerH - (clamped / curveMaxY) * innerH;
    };

    const line = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(i).toFixed(1)} ${mapY(p.mbps).toFixed(1)}`)
      .join(' ');
    const area =
      pts.length > 1
        ? `${line} L ${mapX(pts.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${mapX(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
        : '';
    return { line, area };
  };

  const dlCurve = buildCurvePath(dlSamples, 560, 160, 42, 16, 14, 24);
  const ulCurve = buildCurvePath(ulSamples, 560, 160, 42, 16, 14, 24);
  const yTicks = [curveMaxY, Math.round(curveMaxY * 0.66), Math.round(curveMaxY * 0.33), 0];

  const bestResultId = useMemo(() => {
    if (results.length < 2) return null;
    let best = results[0];
    for (const r of results) {
      if (r.downloadMbps > best.downloadMbps) best = r;
    }
    return best.id;
  }, [results]);

  return (
    <div className="space-y-6">
      {/* Header & Active RF Context Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Speedtest Jaringan
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">{activeOperator}</span>
            <span aria-hidden="true">·</span>
            <span>SIM {config.simSlot}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs">{activeCaLabel}</span>
            {activeRsrp !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-xs">RSRP {activeRsrp} dBm</span>
              </>
            )}
            {activeSinr !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-xs">
                  SINR {activeSinrAvail ? `${activeSinr} dB` : 'N/A'}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Profile Selector (Functional Segmented Control) */}
        <div className="flex flex-col sm:items-end gap-1">
          <div
            role="group"
            aria-label="Pilih intensitas pengujian"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start sm:self-auto"
          >
            {(['quick', 'standard', 'intensive'] as SpeedtestProfile[]).map((id) => {
              const item = SPEEDTEST_PROFILES[id];
              const active = profile === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setProfile(id)}
                  aria-pressed={active}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Estimasi kuota uji: {SPEEDTEST_PROFILES[profile].quotaHint}
          </span>
        </div>
      </div>

      {/* Main Split Stage: Precision Gauge + Telemetry Readouts & Live Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Focal Anchor Speedometer Gauge */}
        <section
          aria-label="Meteran kecepatan langsung"
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {phaseLabel(phase)}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {isRunning || phase === 'done' ? `${progressPercent}%` : SPEEDTEST_PROFILES[profile].label}
            </span>
          </div>

          {/* Semicircular Calibrated SVG Gauge */}
          <div className="relative my-3 flex flex-col items-center justify-center" data-testid="speedtest-gauge">
            <svg
              viewBox="0 0 300 228"
              className="w-full max-w-[300px] h-auto select-none block"
              role="img"
              aria-label={`Kecepatan saat ini ${gaugeDisplayMbps.toFixed(2)} Mbps`}
            >
              {/* Base Track Arc */}
              <path
                d={trackPath}
                fill="none"
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="14"
                strokeLinecap="round"
              />

              {/* Active Speed Arc */}
              {fillPath && (
                <path
                  d={fillPath}
                  fill="none"
                  className={
                    isUploadActive
                      ? 'stroke-emerald-600 dark:stroke-emerald-400 transition-all duration-150'
                      : 'stroke-blue-600 dark:stroke-blue-400 transition-all duration-150'
                  }
                  strokeWidth="14"
                  strokeLinecap="round"
                />
              )}

              {/* Calibrated Scale Ticks & Labels */}
              {GAUGE_TICKS.map((tick) => {
                const ratio = mapMbpsToGaugeRatio(tick.value);
                const deg = ARC_START_DEG + ratio * ARC_SWEEP_DEG;
                const outer = polarToCartesian(CX, CY, R - 11, deg);
                const inner = polarToCartesian(CX, CY, R - 18, deg);
                const labelPos = polarToCartesian(CX, CY, R - 30, deg);
                return (
                  <g key={tick.label}>
                    <line
                      x1={outer.x}
                      y1={outer.y}
                      x2={inner.x}
                      y2={inner.y}
                      className="stroke-slate-400 dark:stroke-slate-600"
                      strokeWidth="1.5"
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y + 3.5}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                    >
                      {tick.label}
                    </text>
                  </g>
                );
              })}

              {/* Precision Needle */}
              <line
                x1={CX}
                y1={CY}
                x2={needleTip.x}
                y2={needleTip.y}
                className={
                  isUploadActive
                    ? 'stroke-emerald-600 dark:stroke-emerald-400'
                    : 'stroke-slate-900 dark:stroke-white'
                }
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle
                cx={CX}
                cy={CY}
                r="6"
                className="fill-slate-900 dark:fill-white stroke-white dark:stroke-slate-900"
                strokeWidth="2"
              />

              {/* Central Readout */}
              <text
                x={CX}
                y={CY + 62}
                textAnchor="middle"
                className="fill-slate-900 dark:fill-white font-mono text-[32px] font-bold tabular-nums"
              >
                {gaugeDisplayMbps.toFixed(gaugeDisplayMbps >= 100 ? 1 : 2)}
              </text>
              <text
                x={CX}
                y={CY + 82}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 font-mono text-[12px] font-medium"
              >
                {isUploadActive ? 'Mbps · Unggah' : phase === 'download' ? 'Mbps · Unduh' : 'Mbps'}
              </text>
            </svg>

            {/* Thin Linear Progress Indicator */}
            <div className="w-full max-w-[260px] h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mt-1">
              <div
                className={`h-full transition-all duration-200 ${
                  isUploadActive
                    ? 'bg-emerald-600 dark:bg-emerald-400'
                    : 'bg-blue-600 dark:bg-blue-400'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Primary Action CTA */}
          <div className="mt-4">
            {isRunning ? (
              <button
                type="button"
                onClick={handleCancelTest}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Batalkan Uji</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartTest()}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {phase === 'done' || phase === 'error' || phase === 'cancelled' ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>Uji Ulang Speedtest</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Mulai Speedtest</span>
                  </>
                )}
              </button>
            )}
          </div>
        </section>

        {/* Right: Metric Readouts, Live Curve, Server Meta & Grade */}
        <section
          aria-label="Hasil pengukuran dan grafik throughput"
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5"
        >
          {/* 4-Column Tabular KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <ArrowDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Unduh</span>
              </div>
              <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
                <span
                  data-testid="speedtest-dl-value"
                  className="text-2xl font-bold text-slate-900 dark:text-white"
                >
                  {downloadMbps !== null ? downloadMbps.toFixed(downloadMbps >= 100 ? 1 : 2) : '--'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Mbps</span>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <ArrowUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Unggah</span>
              </div>
              <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
                <span
                  data-testid="speedtest-ul-value"
                  className="text-2xl font-bold text-slate-900 dark:text-white"
                >
                  {uploadMbps !== null ? uploadMbps.toFixed(uploadMbps >= 100 ? 1 : 2) : '--'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Mbps</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Ping</div>
              <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
                <span
                  data-testid="speedtest-ping-value"
                  className="text-2xl font-bold text-slate-900 dark:text-white"
                >
                  {pingMs !== null ? pingMs.toFixed(1) : '--'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">ms</span>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Jitter</div>
              <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
                <span
                  data-testid="speedtest-jitter-value"
                  className="text-2xl font-bold text-slate-900 dark:text-white"
                >
                  {jitterMs !== null ? jitterMs.toFixed(1) : '--'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">ms</span>
              </div>
            </div>
          </div>

          {/* Live Dual-Phase Throughput Curve */}
          <div data-testid="speedtest-curve">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                  <span className="inline-block w-3 h-0.5 bg-blue-600 dark:bg-blue-400" aria-hidden="true" />
                  Kurva Unduh
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                  <span className="inline-block w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
                  Kurva Unggah
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {serverLabel} · {dataUsedMB.toFixed(2)} MB
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2">
              {samples.length === 0 ? (
                <div className="h-[150px] flex flex-col items-center justify-center text-center px-4">
                  <Gauge className="w-6 h-6 text-slate-400 dark:text-slate-600 mb-2" />
                  <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                    Grafik kestabilan kecepatan real-time
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-md">
                    Tekan Mulai Speedtest untuk mengukur kecepatan unduh, unggah, ping, dan jitter pada kombinasi band aktif Anda.
                  </p>
                </div>
              ) : (
                <svg
                  viewBox="0 0 560 160"
                  className="w-full h-auto block select-none"
                  role="img"
                  aria-label="Grafik kecepatan unduh dan unggah real-time"
                >
                  <defs>
                    <linearGradient id="stDlFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2563eb" stopOpacity="0.2" />
                      <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
                    </linearGradient>
                    <linearGradient id="stUlFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#059669" stopOpacity="0.18" />
                      <stop offset="100%" stopColor="#059669" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {yTicks.map((tick) => {
                    const y = 14 + (160 - 14 - 24) - (tick / curveMaxY) * (160 - 14 - 24);
                    return (
                      <g key={tick}>
                        <line
                          x1={42}
                          x2={544}
                          y1={y}
                          y2={y}
                          className="stroke-slate-200 dark:stroke-slate-800"
                          strokeWidth="1"
                        />
                        <text
                          x={36}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                        >
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                  {dlCurve.area && <path d={dlCurve.area} fill="url(#stDlFill)" />}
                  {dlCurve.line && (
                    <path
                      d={dlCurve.line}
                      fill="none"
                      className="stroke-blue-600 dark:stroke-blue-400"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}

                  {ulCurve.area && <path d={ulCurve.area} fill="url(#stUlFill)" />}
                  {ulCurve.line && (
                    <path
                      d={ulCurve.line}
                      fill="none"
                      className="stroke-emerald-600 dark:stroke-emerald-400"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}

                  <text
                    x={42}
                    y={152}
                    textAnchor="start"
                    className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                  >
                    Awal Uji
                  </text>
                  <text
                    x={544}
                    y={152}
                    textAnchor="end"
                    className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
                  >
                    Mbps (Skala maks {curveMaxY})
                  </text>
                </svg>
              )}
            </div>
          </div>

          {/* Contextual Error or Quality Assessment Footer */}
          {phase === 'error' && errorMessage ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="text-xs sm:text-sm text-rose-800 dark:text-rose-200">
                <span className="font-semibold">Uji gagal: </span>
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleStartTest()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : quality ? (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm">
                <span className={`font-semibold ${qualityTone(quality.level)}`}>
                  Kualitas: {quality.label}
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-600 dark:text-slate-300">{quality.summary}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>{quality.streaming}</span>
                <span aria-hidden="true">·</span>
                <span>{quality.gaming}</span>
                <span aria-hidden="true">·</span>
                <span>{quality.videoCall}</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
              Pengujian mengirim paket data langsung ke node terdekat Cloudflare Edge sehingga hasilnya merekam throughput asli jaringan seluler atau Wi-Fi Anda.
            </p>
          )}
        </section>
      </div>

      {/* Bottom Section: Saved Speedtest History & Band Comparison */}
      <section
        aria-label="Riwayat uji kecepatan dan perbandingan band"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Riwayat Uji &amp; Perbandingan Band ({results.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Setiap hasil otomatis ditandai operator, kombinasi band CA, RSRP, dan SINR saat pengujian dilakukan.
            </p>
          </div>

          {results.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={onClearResults}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Semua</span>
              </button>
            </div>
          )}
        </div>

        {results.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl px-4">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Belum ada riwayat speedtest tersimpan
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Jalankan pengujian pertama untuk membandingkan performa tiap band (misal B3 vs B40 atau 4G+ 3CA).
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Data Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Waktu</th>
                    <th className="py-2.5 pr-4 font-medium">Operator &amp; Band CA</th>
                    <th className="py-2.5 pr-4 font-medium">Sinyal RF</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Unduh</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Unggah</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Ping / Jitter</th>
                    <th className="py-2.5 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {results.map((item) => {
                    const isBest = item.id === bestResultId;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {item.timestamp}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
                            <span>{item.operatorName}</span>
                            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                              SIM {item.simSlot}
                            </span>
                            {isBest && (
                              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                · Tercepat
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.caLabel} · {item.serverLabel}
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {item.rsrp !== null ? `${item.rsrp} dBm` : 'N/A'}
                          <span className="text-slate-400"> / </span>
                          {item.sinrAvailable && item.sinr !== null ? `${item.sinr} dB` : 'N/A'}
                        </td>
                        <td className="py-3 pr-4 font-mono text-sm font-semibold tabular-nums text-blue-700 dark:text-blue-400 text-right whitespace-nowrap">
                          {item.downloadMbps.toFixed(item.downloadMbps >= 100 ? 1 : 2)} Mbps
                        </td>
                        <td className="py-3 pr-4 font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 text-right whitespace-nowrap">
                          {item.uploadMbps.toFixed(item.uploadMbps >= 100 ? 1 : 2)} Mbps
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 text-right whitespace-nowrap">
                          {item.pingMs.toFixed(1)} ms / {item.jitterMs.toFixed(1)} ms
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteResult(item.id)}
                            aria-label={`Hapus hasil uji ${item.timestamp} ${item.operatorName}`}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Structured List */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((item) => {
                const isBest = item.id === bestResultId;
                return (
                  <div key={item.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {item.operatorName} · SIM {item.simSlot}
                          {isBest && (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 ml-1.5">
                              · Tercepat
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {item.timestamp} · {item.caLabel}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteResult(item.id)}
                        aria-label={`Hapus hasil uji ${item.timestamp} ${item.operatorName}`}
                        className="min-h-[40px] min-w-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Unduh</span>
                        <span className="font-bold text-blue-700 dark:text-blue-400">
                          {item.downloadMbps.toFixed(1)} Mbps
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Unggah</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {item.uploadMbps.toFixed(1)} Mbps
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px]">Ping / Jitter</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {item.pingMs.toFixed(0)} / {item.jitterMs.toFixed(0)} ms
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      RSRP {item.rsrp !== null ? `${item.rsrp} dBm` : 'N/A'} · SINR{' '}
                      {item.sinrAvailable && item.sinr !== null ? `${item.sinr} dB` : 'N/A'} · {item.serverLabel}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
