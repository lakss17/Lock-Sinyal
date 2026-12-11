import { Download, Lock, Pause, Play, BookmarkPlus, Trash2, Radio } from 'lucide-react';
import type {
  AccessMode,
  CAThroughputResult,
  LockConfiguration,
  NeighborCell,
  SignalLevel,
  SignalPoint,
  TelemetryFrame,
} from '../types/rf';
import { classifySignalMetric } from '../utils/rfEngine';
import { SignalChart } from './SignalChart';

interface MonitorViewProps {
  config: LockConfiguration;
  frame: TelemetryFrame;
  history: SignalPoint[];
  caStats: CAThroughputResult;
  isPolling: boolean;
  pollIntervalMs: number;
  savedLogs: SignalPoint[];
  browserNetInfo: string | null;
  onTogglePolling: () => void;
  onChangeInterval: (ms: number) => void;
  onChangeAccessMode: (mode: AccessMode) => void;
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
  onTogglePolling,
  onChangeInterval,
  onChangeAccessMode,
  onCaptureLog,
  onClearLogs,
  onExportCsv,
  onLockNeighborPci,
  onNavigateTab,
}: MonitorViewProps) {
  const rsrpClass = classifySignalMetric('rsrp', frame.point.rsrp);
  const rsrqClass = classifySignalMetric('rsrq', frame.point.rsrq);
  const sinrClass = classifySignalMetric('sinr', frame.point.sinr);

  const rsrpStyle = getLevelStyles(rsrpClass.level);
  const rsrqStyle = getLevelStyles(rsrqClass.level);
  const sinrStyle = getLevelStyles(sinrClass.level);

  const modeLabelMap: Record<LockConfiguration['networkMode'], string> = {
    AUTO_4G_5G: 'Auto 4G/5G',
    LTE_ONLY: '4G LTE Only',
    NR_NSA: '5G NSA (EN-DC)',
    NR_SA: '5G SA Murni',
  };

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
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {frame.operatorName} ({frame.plmn})
            </span>
            <span aria-hidden="true">·</span>
            <span>SIM {config.simSlot}</span>
            <span aria-hidden="true">·</span>
            <span>{modeLabelMap[config.networkMode]}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
              {caStats.caNotation}
            </span>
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
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Catat Sinyal</span>
          </button>
        </div>
      </section>

      {/* Primary 4-Column RF Telemetry Strip */}
      <section aria-label="Metrik sinyal utama" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* RSRP */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">RSRP</span>
            <span className={`text-xs font-semibold ${rsrpStyle.text}`}>{rsrpClass.label}</span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {frame.point.rsrp}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">dBm</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${rsrpStyle.bar}`}
              style={{ width: `${rsrpClass.percent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            RSSI {frame.point.rssi} dBm · TA {frame.point.timingAdvance}
          </p>
        </div>

        {/* RSRQ */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">RSRQ</span>
            <span className={`text-xs font-semibold ${rsrqStyle.text}`}>{rsrqClass.label}</span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {frame.point.rsrq.toFixed(1)}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">dB</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${rsrqStyle.bar}`}
              style={{ width: `${rsrqClass.percent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Kualitas sel · CQI {frame.point.cqi}/15
          </p>
        </div>

        {/* SINR */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">SINR</span>
            <span className={`text-xs font-semibold ${sinrStyle.text}`}>{sinrClass.label}</span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {frame.point.sinr > 0 ? `+${frame.point.sinr.toFixed(1)}` : frame.point.sinr.toFixed(1)}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">dB</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${sinrStyle.bar}`}
              style={{ width: `${sinrClass.percent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {config.mimo} MIMO · {config.modulation}
          </p>
        </div>

        {/* CA Throughput */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Estimasi DL
            </span>
            <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
              {caStats.totalBandwidthMHz} MHz
            </span>
          </div>
          <div className="mt-2 flex items-baseline">
            <span className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
              {frame.point.estDlMbps.toFixed(0)}
            </span>
            <span className="ml-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">
              Mbps
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-blue-600 dark:bg-blue-400 transition-all duration-200"
              style={{
                width: `${Math.min(100, Math.round((frame.point.estDlMbps / Math.max(1, caStats.peakDlMbps)) * 100))}%`,
              }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            UL {frame.point.estUlMbps.toFixed(0)} Mbps · Peak {caStats.peakDlMbps} Mbps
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
                  Arahkan kursor pada grafik untuk melihat nilai presisi per detik
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                <Radio
                  className={`w-3.5 h-3.5 ${
                    isPolling ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span>{isPolling ? 'Live' : 'Dijeda'}</span>
              </span>
            </div>

            <SignalChart history={history} />
          </section>

          {/* Active Carrier Aggregation Table */}
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Carrier Aggregation (CA) Aktif
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {caStats.caNotation} · Total lebar pita {caStats.totalBandwidthMHz} MHz (4G:{' '}
                  {caStats.lteBandwidthMHz} MHz / 5G: {caStats.nrBandwidthMHz} MHz)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('ca')}
                className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Atur Kombo CA
              </button>
            </div>

            {frame.carriers.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada band carrier aktif. Buka tab Lock Band untuk memilih band 4G atau 5G.
              </div>
            ) : (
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
                    {frame.carriers.map((carrier) => (
                      <tr
                        key={`${carrier.role}-${carrier.bandId}`}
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
                          {carrier.freqMHz} MHz · {carrier.duplex}
                        </td>
                        <td className="py-3 px-3">{carrier.arfcn}</td>
                        <td className="py-3 px-3">{carrier.pci}</td>
                        <td className="py-3 px-3">{carrier.bandwidthMHz} MHz</td>
                        <td className="py-3 px-3">{carrier.rsrp} dBm</td>
                        <td className="py-3 pl-3 text-right">
                          {carrier.sinr > 0 ? `+${carrier.sinr}` : carrier.sinr} dB
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
                <dt className="text-slate-500 dark:text-slate-400">Mode Akses</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">
                  {config.accessMode === 'root' ? 'Root (Modem AT/NV)' : 'Non-Root (Shizuku/Dialer)'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Chipset Target</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100 capitalize">
                  {config.chipset}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Serving Cell ID</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {frame.servingCellId}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">eNB / gNB ID · TAC</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {frame.enodebId} · {frame.tac}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Kunci PCI Tower</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {config.accessMode === 'root' && config.pciLock.enabled
                    ? `Aktif (PCI ${config.pciLock.pci})`
                    : 'Tidak Aktif'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Band Terkunci</dt>
                <dd className="font-mono text-right text-slate-900 dark:text-slate-100">
                  {[...config.locked4GBands, ...config.locked5GBands].join(', ') || 'Belum dipilih'}
                </dd>
              </div>
              {browserNetInfo && (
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
                Ubah Lock Band
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('execute')}
                className="min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
              >
                Buka Perintah Android
              </button>
            </div>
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

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {frame.neighbors.map((neighbor) => {
                const isLocked =
                  config.accessMode === 'root' &&
                  config.pciLock.enabled &&
                  config.pciLock.pci === neighbor.pci;
                return (
                  <div
                    key={`${neighbor.bandId}-${neighbor.pci}`}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                        {neighbor.bandId} · PCI {neighbor.pci}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        ARFCN {neighbor.arfcn} · {neighbor.rsrp} dBm · ~{neighbor.distanceMeters}m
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
                  <tr key={`${log.epochMs}-${log.timestamp}`} className="text-slate-800 dark:text-slate-200">
                    <td className="py-2.5 pr-3">{log.timestamp}</td>
                    <td className="py-2.5 px-3 font-semibold text-blue-700 dark:text-blue-400">
                      {log.caLabel}
                    </td>
                    <td className="py-2.5 px-3">{log.rsrp} dBm</td>
                    <td className="py-2.5 px-3">{log.rsrq} dB</td>
                    <td className="py-2.5 px-3">{log.sinr > 0 ? `+${log.sinr}` : log.sinr} dB</td>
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
