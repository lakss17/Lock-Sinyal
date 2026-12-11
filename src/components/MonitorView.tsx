import {
  BookmarkPlus,
  Download,
  Lock,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Trash2,
} from 'lucide-react';
import type {
  AccessMode,
  CAThroughputResult,
  LockConfiguration,
  NeighborCell,
  SignalLevel,
  SignalPoint,
  TelemetryFrame,
} from '../types/rf';
import type { NativeSimInfo, ParsedNativeRadioState } from '../utils/nativeParser';
import { classifySignalMetric } from '../utils/rfEngine';
import { SignalChart } from './SignalChart';

interface MonitorViewProps {
  config: LockConfiguration;
  frame: TelemetryFrame | null;
  history: SignalPoint[];
  caStats: CAThroughputResult;
  isPolling: boolean;
  pollIntervalMs: number;
  savedLogs: SignalPoint[];
  browserNetInfo: string | null;
  isNativeApk: boolean;
  nativeGranted: boolean | null;
  nativeSims: NativeSimInfo[];
  nativeParsed: ParsedNativeRadioState | null;
  nativeError: string | null;
  onTogglePolling: () => void;
  onChangeInterval: (ms: number) => void;
  onChangeAccessMode: (mode: AccessMode) => void;
  onChangeSimSlot: (slot: 1 | 2) => void;
  onRequestNativePermissions: () => void;
  onRefreshNative: () => void;
  onOpenHiddenMenu: (target: 'radioInfo' | 'samsungBand' | 'mtkBand') => void;
  onCaptureLog: () => void;
  onClearLogs: () => void;
  onExportCsv: () => void;
  onLockNeighborPci: (neighbor: NeighborCell) => void;
  onNavigateTab: (tab: 'bands' | 'ca' | 'execute') => void;
}

function getLevelStyles(level: SignalLevel): { text: string; bar: string } {
  switch (level) {
    case 'excellent':
      return {
        text: 'text-emerald-700 dark:text-emerald-400',
        bar: 'bg-emerald-600 dark:bg-emerald-400',
      };
    case 'good':
      return {
        text: 'text-blue-700 dark:text-blue-400',
        bar: 'bg-blue-600 dark:bg-blue-400',
      };
    case 'fair':
      return {
        text: 'text-amber-700 dark:text-amber-400',
        bar: 'bg-amber-500 dark:bg-amber-400',
      };
    case 'poor':
    default:
      return {
        text: 'text-rose-700 dark:text-rose-400',
        bar: 'bg-rose-600 dark:bg-rose-400',
      };
  }
}

export function MonitorView({
  config,
  frame,
  history,
  caStats,
  isPolling,
  pollIntervalMs,
  savedLogs,
  browserNetInfo,
  isNativeApk,
  nativeGranted,
  nativeSims,
  nativeParsed,
  nativeError,
  onTogglePolling,
  onChangeInterval,
  onChangeAccessMode,
  onChangeSimSlot,
  onRequestNativePermissions,
  onRefreshNative,
  onOpenHiddenMenu,
  onCaptureLog,
  onClearLogs,
  onExportCsv,
  onLockNeighborPci,
  onNavigateTab,
}: MonitorViewProps) {
  const hasRealReading = Boolean(frame && (!isNativeApk || nativeGranted));
  const isSinrAvailable = Boolean(
    hasRealReading && frame && frame.point.sinrAvailable !== false
  );

  const rsrpClass = frame ? classifySignalMetric('rsrp', frame.point.rsrp) : null;
  const rsrqClass = frame ? classifySignalMetric('rsrq', frame.point.rsrq) : null;
  const sinrClass = frame && isSinrAvailable ? classifySignalMetric('sinr', frame.point.sinr) : null;

  const rsrpStyle = rsrpClass ? getLevelStyles(rsrpClass.level) : null;
  const rsrqStyle = rsrqClass ? getLevelStyles(rsrqClass.level) : null;
  const sinrStyle = sinrClass ? getLevelStyles(sinrClass.level) : null;

  const modeLabelMap: Record<LockConfiguration['networkMode'], string> = {
    AUTO_4G_5G: 'Auto 4G/5G',
    LTE_ONLY: '4G LTE Only',
    NR_NSA: '5G NSA (EN-DC)',
    NR_SA: '5G SA Murni',
  };

  // Active live readout (strictly native hardware values on APK; simulated preview on web)
  const displayOperator =
    isNativeApk && nativeParsed
      ? `${nativeParsed.operatorName} (${nativeParsed.plmn})`
      : isNativeApk
        ? 'Menunggu izin sensor modem'
        : `${frame?.operatorName ?? '-'} (${frame?.plmn ?? '-'})`;

  const displayNetworkBadge =
    isNativeApk && nativeParsed
      ? nativeParsed.networkBadge
      : isNativeApk
        ? 'Menunggu data'
        : modeLabelMap[config.networkMode];

  const displayCaSummary =
    isNativeApk && nativeParsed
      ? nativeParsed.caSummary
      : isNativeApk
        ? 'Belum terbaca'
        : caStats.caNotation;

  const displayTotalBw =
    isNativeApk && nativeParsed
      ? nativeParsed.totalBandwidthMHz
      : isNativeApk
        ? 0
        : caStats.totalBandwidthMHz;

  const hasInferredScc = Boolean(
    isNativeApk && frame?.carriers.some((c) => c.bandId.endsWith('*'))
  );

  return (
    <div className="space-y-6">
      {/* Workspace Control Bar */}
      <section
        aria-label="Kontrol monitoring dan mode akses"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800"
      >
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Monitor Sinyal RF
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {displayOperator}
            </span>
            <span aria-hidden="true">·</span>
            <span>SIM {config.simSlot}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {displayNetworkBadge}
            </span>
            {displayCaSummary && !displayCaSummary.startsWith(displayNetworkBadge) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                  {displayCaSummary}
                </span>
              </>
            )}
            {displayCaSummary && displayCaSummary.startsWith(displayNetworkBadge) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                  {displayCaSummary.slice(displayNetworkBadge.length).replace(/^\s*·\s*/, '')}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Root / Non-Root Mode Switcher */}
          <div
            role="group"
            aria-label="Pilih mode akses Android"
            className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => onChangeAccessMode('root')}
              aria-pressed={config.accessMode === 'root'}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                config.accessMode === 'root'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Mode Root
            </button>
            <button
              type="button"
              onClick={() => onChangeAccessMode('non-root')}
              aria-pressed={config.accessMode === 'non-root'}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                config.accessMode === 'non-root'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Mode Non-Root
            </button>
          </div>

          {/* Polling Interval */}
          <div
            role="group"
            aria-label="Interval sampling sinyal"
            className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            {[1000, 2000, 5000].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => onChangeInterval(ms)}
                aria-pressed={pollIntervalMs === ms}
                className={`min-h-[36px] px-2.5 py-1.5 text-xs font-mono font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  pollIntervalMs === ms
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {ms / 1000}d
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onTogglePolling}
            aria-label={isPolling ? 'Jeda monitoring sinyal' : 'Lanjutkan monitoring sinyal'}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPolling ? 'Jeda' : 'Lanjut'}</span>
          </button>

          <button
            type="button"
            onClick={onCaptureLog}
            disabled={!hasRealReading}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Catat Sinyal</span>
          </button>
        </div>
      </section>

      {/* Native NetMonster Sensor Strip OR Permission Request OR Honest Web Preview Banner */}
      {isNativeApk && nativeGranted === false && (
        <section
          aria-label="Permintaan izin sensor modem Android"
          className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                Izin Lokasi &amp; Telepon Diperlukan untuk Membaca Modem Asli
              </h2>
              <p className="mt-1 text-xs text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
                Sama seperti NetMonster, Android mewajibkan izin <strong>Lokasi Akurat</strong> dan{' '}
                <strong>Telepon</strong> agar aplikasi dapat membaca operator SIM aktif (XL, Telkomsel,
                Indosat, Smartfren), band 4G/5G asli, EARFCN, PCI, dan kombinasi CA dari modem HP Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestNativePermissions}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
          >
            Izinkan Sensor Modem
          </button>
        </section>
      )}

      {isNativeApk && nativeGranted === true && (
        <section
          aria-label="Ringkasan sensor modem langsung"
          className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Sensor Modem Asli Aktif
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {nativeParsed?.operatorName ?? 'Membaca SIM...'} ({nativeParsed?.plmn ?? '-'})
                </span>
              </div>
              <div className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {nativeParsed?.caSummary ?? 'Membaca informasi sel dari modem Android...'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRefreshNative}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenHiddenMenu('radioInfo')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Menu *#*#4636#*#*</span>
              </button>
            </div>
          </div>

          {/* Real SIM Card Switcher */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              Pilih Kartu SIM:
            </span>
            {(nativeSims.length > 0
              ? nativeSims
              : [
                  { subscriptionId: 1, simSlotIndex: 0, carrierName: 'SIM 1', displayName: 'SIM 1', mcc: '', mnc: '' },
                  { subscriptionId: 2, simSlotIndex: 1, carrierName: 'SIM 2', displayName: 'SIM 2', mcc: '', mnc: '' },
                ]
            ).map((sim) => {
              const slotNum = (sim.simSlotIndex + 1 === 2 ? 2 : 1) as 1 | 2;
              const active = config.simSlot === slotNum;
              const simLabel = sim.carrierName || sim.displayName || `SIM ${slotNum}`;
              return (
                <button
                  key={`${sim.subscriptionId}-${slotNum}`}
                  type="button"
                  onClick={() => onChangeSimSlot(slotNum)}
                  aria-pressed={active}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-blue-600/10 dark:bg-blue-500/20 border-blue-600 dark:border-blue-400 text-blue-700 dark:text-blue-300'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  SIM {slotNum} · {simLabel}
                </button>
              );
            })}
          </div>

          {nativeError && (
            <p className="text-xs text-rose-700 dark:text-rose-400">
              Catatan sensor: {nativeError}
            </p>
          )}
        </section>
      )}

      {!isNativeApk && (
        <section
          aria-label="Informasi pratinjau browser"
          className="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
        >
          <span>
            <strong className="text-slate-900 dark:text-slate-100">Mode Pratinjau Browser (Simulasi):</strong>{' '}
            Browser web dibatasi sistem dari membaca modem seluler. Data operator asli (XL/Telkomsel/Indosat),
            band aktif, dan kombo CA seperti NetMonster aktif otomatis saat dibuka dari{' '}
            <strong>APK SinyalLock</strong> di HP Android.
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab('execute')}
            className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
          >
            Menu Eksekusi Android
          </button>
        </section>
      )}

      {/* Primary 4-Column RF Telemetry Strip */}
      <section aria-label="Metrik sinyal utama" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* RSRP */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">RSRP</span>
            <span className={`text-xs font-semibold ${rsrpStyle?.text ?? 'text-slate-400'}`}>
              {hasRealReading && rsrpClass ? rsrpClass.label : '-'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {hasRealReading && frame ? frame.point.rsrp : '--'}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">dBm</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${rsrpStyle?.bar ?? 'bg-slate-300'}`}
              style={{ width: `${hasRealReading && rsrpClass ? rsrpClass.percent : 0}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {hasRealReading && frame
              ? `RSSI ${frame.point.rssi} dBm · TA ${frame.point.timingAdvance}`
              : 'Menunggu bacaan RSRP'}
          </p>
        </div>

        {/* RSRQ */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">RSRQ</span>
            <span className={`text-xs font-semibold ${rsrqStyle?.text ?? 'text-slate-400'}`}>
              {hasRealReading && rsrqClass ? rsrqClass.label : '-'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {hasRealReading && frame ? frame.point.rsrq.toFixed(1) : '--'}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">dB</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${rsrqStyle?.bar ?? 'bg-slate-300'}`}
              style={{ width: `${hasRealReading && rsrqClass ? rsrqClass.percent : 0}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {hasRealReading && frame
              ? `Kualitas sel · CQI ${frame.point.cqi}/15`
              : 'Menunggu bacaan RSRQ'}
          </p>
        </div>

        {/* SINR */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">SINR</span>
            <span className={`text-xs font-semibold ${sinrStyle?.text ?? 'text-slate-400'}`}>
              {isSinrAvailable && sinrClass ? sinrClass.label : hasRealReading ? 'N/A' : '-'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {isSinrAvailable && frame
                ? frame.point.sinr > 0
                  ? `+${frame.point.sinr.toFixed(1)}`
                  : frame.point.sinr.toFixed(1)
                : hasRealReading
                  ? 'N/A'
                  : '--'}
            </span>
            {isSinrAvailable && (
              <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">dB</span>
            )}
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${sinrStyle?.bar ?? 'bg-slate-300'}`}
              style={{ width: `${isSinrAvailable && sinrClass ? sinrClass.percent : 0}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {isNativeApk
              ? isSinrAvailable
                ? `Status: ${displayNetworkBadge}`
                : 'Belum dikirim modem (SIM standby)'
              : `${config.mimo} MIMO · ${config.modulation}`}
          </p>
        </div>

        {/* Bandwidth & Throughput */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Estimasi DL
            </span>
            <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums whitespace-nowrap">
              {displayTotalBw > 0 ? `${displayTotalBw} MHz` : '-'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {hasRealReading && frame ? frame.point.estDlMbps.toFixed(0) : '--'}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">
              Mbps
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-blue-600 dark:bg-blue-400 transition-all duration-200"
              style={{
                width: `${
                  hasRealReading && frame
                    ? Math.min(
                        100,
                        Math.round(
                          (frame.point.estDlMbps /
                            Math.max(1, isNativeApk ? Math.max(150, displayTotalBw * 10) : caStats.peakDlMbps)) *
                            100
                        )
                      )
                    : 0
                }%`,
              }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {hasRealReading && frame
              ? isNativeApk
                ? `UL ${frame.point.estUlMbps.toFixed(0)} Mbps · ${frame.carriers.length} Carrier`
                : `UL ${frame.point.estUlMbps.toFixed(0)} Mbps · Peak ${caStats.peakDlMbps} Mbps`
              : 'Menunggu lebar pita'}
          </p>
        </div>
      </section>

      {/* Main Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Chart + Active CA Carriers */}
        <div className="lg:col-span-8 space-y-6">
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Grafik Sinyal Real-Time
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Arahkan kursor atau sentuh grafik untuk melihat nilai presisi per detik
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                <Radio
                  className={`w-3.5 h-3.5 ${
                    isPolling && hasRealReading
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                  }`}
                />
                <span>{isPolling && hasRealReading ? 'Live' : 'Menunggu'}</span>
              </span>
            </div>

            <SignalChart history={history} />
          </section>

          {/* Active Carrier Aggregation Table */}
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  {isNativeApk
                    ? 'Kombinasi Band & CA Sedang Berjalan (Live)'
                    : 'Simulasi Carrier Aggregation (CA)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isNativeApk
                    ? `${displayCaSummary}${displayTotalBw > 0 ? ` · Total ${displayTotalBw} MHz` : ''}`
                    : `${caStats.caNotation} · Total lebar pita ${caStats.totalBandwidthMHz} MHz (4G: ${caStats.lteBandwidthMHz} MHz / 5G: ${caStats.nrBandwidthMHz} MHz)`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('ca')}
                className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Atur Target CA
              </button>
            </div>

            {!hasRealReading || !frame || frame.carriers.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {isNativeApk
                  ? nativeGranted === false
                    ? 'Berikan izin Lokasi & Telepon di atas untuk menampilkan band & CA yang sedang berjalan di modem HP Anda.'
                    : 'Belum ada carrier seluler terdaftar pada SIM ini. Pastikan data seluler aktif atau pindah ke SIM lain.'
                  : 'Belum ada band carrier aktif. Buka tab Lock Band untuk memilih band 4G atau 5G.'}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-3 font-medium">Peran</th>
                        <th className="py-2.5 px-3 font-medium">Band</th>
                        <th className="py-2.5 px-3 font-medium">Frekuensi</th>
                        <th className="py-2.5 px-3 font-medium">ARFCN</th>
                        <th className="py-2.5 px-3 font-medium">PCI</th>
                        <th className="py-2.5 px-3 font-medium">BW</th>
                        <th className="py-2.5 px-3 font-medium">RSRP</th>
                        <th className="py-2.5 pl-3 font-medium text-right">SINR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                      {frame.carriers.map((carrier, idx) => (
                        <tr
                          key={`${carrier.role}-${carrier.bandId}-${idx}`}
                          className="text-slate-800 dark:text-slate-200 whitespace-nowrap"
                        >
                          <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                            {carrier.role}
                          </td>
                          <td className="py-3 px-3 font-semibold text-blue-700 dark:text-blue-400">
                            {carrier.bandId}{' '}
                            <span className="font-sans font-normal text-slate-500 dark:text-slate-400">
                              {carrier.generation}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            {carrier.freqMHz > 0
                              ? `${carrier.freqMHz} MHz · ${carrier.duplex}`
                              : '-'}
                          </td>
                          <td className="py-3 px-3">{carrier.arfcn > 0 ? carrier.arfcn : '-'}</td>
                          <td className="py-3 px-3">{carrier.pci > 0 ? carrier.pci : '-'}</td>
                          <td className="py-3 px-3">
                            {carrier.bandwidthMHz > 0 ? `${carrier.bandwidthMHz} MHz` : '-'}
                          </td>
                          <td className="py-3 px-3">
                            {carrier.bandId === 'SCC' && carrier.arfcn === 0
                              ? '-'
                              : `${carrier.rsrp} dBm`}
                          </td>
                          <td className="py-3 pl-3 text-right">
                            {carrier.sinrAvailable === false ||
                            (carrier.bandId === 'SCC' && carrier.arfcn === 0)
                              ? '-'
                              : `${carrier.sinr > 0 ? `+${carrier.sinr}` : carrier.sinr} dB`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {hasInferredScc && (
                  <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    * Band SCC bertanda bintang dicocokkan dari sel tetangga aktif karena Android
                    Non-Root hanya melaporkan lebar pita SCC (MHz). Aktifkan <strong>Mode Root</strong>{' '}
                    untuk membaca tabel <code>PhysicalChannelConfig</code> eksak.
                  </p>
                )}
              </>
            )}
          </section>
        </div>

        {/* Right Column: Serving Cell Info + Neighbor Cells */}
        <div className="lg:col-span-4 space-y-6">
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50 mb-4">
              Identitas Sel &amp; Modem
            </h2>
            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Sumber Data</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">
                  {isNativeApk ? 'Modem Android (Asli)' : 'Simulasi Browser'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Jaringan Aktif</dt>
                <dd className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {displayNetworkBadge}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Mode Akses</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">
                  {config.accessMode === 'root' ? 'Root (Modem AT/NV)' : 'Non-Root (Shizuku/Dialer)'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Serving Cell ID</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {hasRealReading && frame ? frame.servingCellId : '-'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">eNB / gNB ID · TAC</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {hasRealReading && frame ? `${frame.enodebId} · ${frame.tac}` : '-'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Kunci PCI Tower</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {config.accessMode === 'root' && config.pciLock.enabled
                    ? `Target PCI ${config.pciLock.pci}`
                    : 'Tidak Aktif'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Target Lock Band</dt>
                <dd className="font-mono text-right text-slate-900 dark:text-slate-100">
                  {[...config.locked4GBands, ...config.locked5GBands].join(', ') || 'Belum dipilih'}
                </dd>
              </div>
              {browserNetInfo && !isNativeApk && (
                <div className="py-2.5 flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Sensor Browser</dt>
                  <dd className="font-mono text-slate-700 dark:text-slate-300">{browserNetInfo}</dd>
                </div>
              )}
            </dl>
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('bands')}
                className="min-h-[40px] text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Ubah Target Band
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('execute')}
                className="min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
              >
                Buka Eksekusi Lock
              </button>
            </div>
            {isNativeApk && nativeParsed && (
              <details className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <summary className="cursor-pointer font-medium text-slate-600 dark:text-slate-300 select-none">
                  Diagnostik Sensor Modem (v{nativeParsed.pluginVersion})
                </summary>
                <div className="mt-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[10px] space-y-1 break-all">
                  <div>
                    <span className="text-slate-400">SINR source:</span> {nativeParsed.sinrSource}
                  </div>
                  <div>
                    <span className="text-slate-400">Raw SignalStrength:</span>{' '}
                    {nativeParsed.rawSignalStrength || '(kosong)'}
                  </div>
                </div>
              </details>
            )}
          </section>

          {/* Neighbor Cells */}
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Sel Tetangga (BTS)
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {config.accessMode === 'root' ? 'Ketuk untuk PCI Lock' : 'Baca saja (Non-Root)'}
              </span>
            </div>

            {!hasRealReading || !frame || frame.neighbors.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {isNativeApk
                  ? 'Belum ada sel tetangga yang dilaporkan modem pada siklus bacaan ini.'
                  : 'Tidak ada sel tetangga.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {frame.neighbors.map((neighbor, idx) => {
                  const isLocked =
                    config.accessMode === 'root' &&
                    config.pciLock.enabled &&
                    config.pciLock.pci === neighbor.pci;
                  return (
                    <div
                      key={`${neighbor.bandId}-${neighbor.pci}-${idx}`}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          {neighbor.bandId} · PCI {neighbor.pci > 0 ? neighbor.pci : '-'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          ARFCN {neighbor.arfcn > 0 ? neighbor.arfcn : '-'} · {neighbor.rsrp} dBm
                          {neighbor.distanceMeters > 0
                            ? ` · ~${neighbor.distanceMeters}m`
                            : ` · RSRQ ${neighbor.rsrq} dB`}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onLockNeighborPci(neighbor)}
                        aria-label={`Kunci PCI ${neighbor.pci} pada ${neighbor.bandId}`}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isLocked
                            ? 'bg-blue-600 text-white'
                            : config.accessMode === 'root'
                              ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                              : 'border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:text-slate-600'
                        }`}
                      >
                        <Lock className="w-3 h-3" />
                        <span>{isLocked ? 'Terkunci' : 'Kunci'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Recorded Signal Log Table */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Riwayat Log Sinyal ({savedLogs.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Catat sampel RSRP, RSRQ, dan SINR untuk membandingkan performa antar band
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportCsv}
              disabled={savedLogs.length === 0}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
            {savedLogs.length > 0 && (
              <button
                type="button"
                onClick={onClearLogs}
                aria-label="Hapus semua log sinyal"
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus</span>
              </button>
            )}
          </div>
        </div>

        {savedLogs.length === 0 ? (
          <div className="py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Belum ada catatan sinyal tersimpan.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-500 mt-1">
              Tekan tombol <span className="font-semibold">Catat Sinyal</span> di atas untuk
              menyimpan snapshot telemetri saat ini.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Waktu</th>
                  <th className="py-2 px-3 font-medium">Kombo CA</th>
                  <th className="py-2 px-3 font-medium">RSRP</th>
                  <th className="py-2 px-3 font-medium">RSRQ</th>
                  <th className="py-2 px-3 font-medium">SINR</th>
                  <th className="py-2 pl-3 font-medium text-right">Est. DL / UL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                {savedLogs.map((log) => (
                  <tr
                    key={`${log.epochMs}-${log.timestamp}`}
                    className="text-slate-800 dark:text-slate-200 whitespace-nowrap"
                  >
                    <td className="py-2.5 pr-3">{log.timestamp}</td>
                    <td className="py-2.5 px-3 font-semibold text-blue-700 dark:text-blue-400">
                      {log.caLabel}
                    </td>
                    <td className="py-2.5 px-3">{log.rsrp} dBm</td>
                    <td className="py-2.5 px-3">{log.rsrq} dB</td>
                    <td className="py-2.5 px-3">
                      {log.sinrAvailable === false
                        ? 'N/A'
                        : `${log.sinr > 0 ? `+${log.sinr}` : log.sinr} dB`}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {log.estDlMbps} / {log.estUlMbps} Mbps
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
