import { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Gauge,
  Lock,
  Radio,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Unplug,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  WifiBandFilter,
  WifiNetworkItem,
  WifiScanSnapshot,
} from '../types/rf';
import {
  classifyWifiRssi,
  computeWifiBandStats,
  filterWifiNetworks,
  validateWifiPassword,
} from '../utils/wifiEngine';

interface WifiManagerViewProps {
  isNativeApk: boolean;
  nativeGranted: boolean | null;
  snapshot: WifiScanSnapshot | null;
  isScanning: boolean;
  isConnecting: boolean;
  bandFilter: WifiBandFilter;
  wifiError: string | null;
  onChangeBandFilter: (filter: WifiBandFilter) => void;
  onScanWifi: () => void;
  onRequestPermissions: () => void;
  onOpenWifiSettings: () => void;
  onConnectWifi: (params: {
    network: WifiNetworkItem;
    password: string;
    lockToBssid: boolean;
    mode: 'direct' | 'suggestion';
  }) => Promise<{ connected: boolean; message?: string }>;
  onDisconnectWifi: () => void;
  onOpenSpeedtest: () => void;
}

function bandAccentClass(band: WifiNetworkItem['band']): string {
  if (band === '5GHz') return 'text-blue-700 dark:text-blue-400 font-semibold';
  if (band === '6GHz') return 'text-emerald-700 dark:text-emerald-400 font-semibold';
  if (band === '2.4GHz') return 'text-amber-700 dark:text-amber-400 font-semibold';
  return 'text-slate-500 dark:text-slate-400';
}

function bandReadableLabel(band: WifiNetworkItem['band']): string {
  if (band === '5GHz') return '5 GHz';
  if (band === '2.4GHz') return '2.4 GHz';
  if (band === '6GHz') return '6 GHz';
  return 'Tidak diketahui';
}

function rssiBarTone(level: 'excellent' | 'good' | 'fair' | 'poor'): { text: string; bar: string } {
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
    default:
      return {
        text: 'text-rose-700 dark:text-rose-400',
        bar: 'bg-rose-600 dark:bg-rose-400',
      };
  }
}

function SignalBars({ rssi }: { rssi: number }) {
  const activeBars = rssi >= -55 ? 4 : rssi >= -67 ? 3 : rssi >= -79 ? 2 : 1;
  const heights = [6, 10, 14, 18];
  const colorClass =
    activeBars >= 4
      ? 'fill-emerald-600 dark:fill-emerald-400'
      : activeBars === 3
        ? 'fill-blue-600 dark:fill-blue-400'
        : activeBars === 2
          ? 'fill-amber-500 dark:fill-amber-400'
          : 'fill-rose-600 dark:fill-rose-400';

  return (
    <svg
      width="22"
      height="20"
      viewBox="0 0 22 20"
      aria-hidden="true"
      className="shrink-0"
    >
      {heights.map((h, i) => (
        <rect
          key={h}
          x={i * 5 + 1}
          y={20 - h}
          width="3.5"
          height={h}
          rx="1"
          className={
            i < activeBars
              ? colorClass
              : 'fill-slate-200 dark:fill-slate-800'
          }
        />
      ))}
    </svg>
  );
}

export function WifiManagerView({
  isNativeApk,
  nativeGranted,
  snapshot,
  isScanning,
  isConnecting,
  bandFilter,
  wifiError,
  onChangeBandFilter,
  onScanWifi,
  onRequestPermissions,
  onOpenWifiSettings,
  onConnectWifi,
  onDisconnectWifi,
  onOpenSpeedtest,
}: WifiManagerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNetwork, setSelectedNetwork] = useState<WifiNetworkItem | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [lockToBssid, setLockToBssid] = useState(true);
  const [connectMode, setConnectMode] = useState<'direct' | 'suggestion'>('direct');
  const [formError, setFormError] = useState<string | null>(null);

  const networks = snapshot?.networks ?? [];
  const connection = snapshot?.connection ?? null;
  const wifiEnabled = snapshot ? snapshot.wifiEnabled : true;
  const supports5G = snapshot ? snapshot.is5GHzSupported : true;

  const stats = useMemo(() => computeWifiBandStats(networks), [networks]);
  const filteredNetworks = useMemo(
    () => filterWifiNetworks(networks, bandFilter, searchQuery),
    [networks, bandFilter, searchQuery]
  );

  // Close modal cleanly with Escape key
  useEffect(() => {
    if (!selectedNetwork) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isConnecting) {
        setSelectedNetwork(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedNetwork, isConnecting]);

  const openConnectDialog = (ap: WifiNetworkItem) => {
    setSelectedNetwork(ap);
    setPassword('');
    setShowPassword(false);
    setLockToBssid(true);
    setConnectMode('direct');
    setFormError(null);
  };

  const handleSubmitConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNetwork) return;

    const validationErr = validateWifiPassword(selectedNetwork.security, password);
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    setFormError(null);
    const res = await onConnectWifi({
      network: selectedNetwork,
      password,
      lockToBssid,
      mode: connectMode,
    });

    if (res.connected) {
      setSelectedNetwork(null);
      setPassword('');
    } else {
      setFormError(res.message || 'Gagal terhubung ke jaringan Wi-Fi ini.');
    }
  };

  const lastScanTime = snapshot
    ? new Date(snapshot.timestampMs).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : '--:--:--';

  const connQuality = connection ? classifyWifiRssi(connection.rssi) : null;
  const connTone = connQuality ? rssiBarTone(connQuality.level) : null;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Wi-Fi 2.4 / 5 GHz
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {connection ? (
              <>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  Terhubung: {connection.ssid}
                </span>
                <span aria-hidden="true">·</span>
                <span className={bandAccentClass(connection.band)}>
                  {bandReadableLabel(connection.band)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-xs tabular-nums">
                  Ch {connection.channel} ({connection.frequencyMHz} MHz)
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-xs tabular-nums">{connection.rssi} dBm</span>
              </>
            ) : (
              <span>
                {wifiEnabled
                  ? 'Pilih pita 2.4 GHz atau 5 GHz lalu pindai jaringan di sekitar Anda.'
                  : 'Wi-Fi perangkat sedang nonaktif.'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenWifiSettings}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span>Panel Wi-Fi</span>
          </button>
          <button
            type="button"
            onClick={onScanWifi}
            disabled={isScanning}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? 'Memindai...' : 'Scan Wi-Fi'}</span>
          </button>
        </div>
      </div>

      {/* Browser Preview Honest Notice */}
      {!isNativeApk && (
        <section
          aria-label="Informasi pratinjau browser Wi-Fi"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300"
        >
          <strong className="font-semibold text-slate-900 dark:text-white">
            Mode Pratinjau Browser:
          </strong>{' '}
          Browser web tidak mengizinkan pemindaian hardware Wi-Fi langsung. Di{' '}
          <strong className="font-semibold text-slate-900 dark:text-white">APK SinyalLock</strong>{' '}
          pada HP Android, fitur ini memindai sinyal 2.4 GHz &amp; 5 GHz asli lewat{' '}
          <span className="font-mono text-xs">WifiManager</span> dan menghubungkan langsung terkunci ke BSSID pita pilihan Anda.
        </section>
      )}

      {/* Native APK Permission Gate */}
      {isNativeApk && nativeGranted === false && (
        <section
          aria-label="Izin pemindaian Wi-Fi Android"
          className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Izin Lokasi Diperlukan untuk Scan Wi-Fi 2.4 / 5 GHz
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Sistem Android mewajibkan izin Lokasi Presisi agar aplikasi dapat membaca daftar SSID, frekuensi 2.4/5 GHz, dan BSSID di sekitar Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestPermissions}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Izinkan Lokasi &amp; Scan
          </button>
        </section>
      )}

      {/* Native APK Wi-Fi OFF Gate */}
      {isNativeApk && nativeGranted && !wifiEnabled && (
        <section
          aria-label="Wi-Fi nonaktif"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <WifiOff className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Wi-Fi Perangkat Sedang Mati
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Aktifkan Wi-Fi dari panel sistem Android, lalu tekan Scan Wi-Fi untuk melihat jaringan 2.4 GHz dan 5 GHz.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenWifiSettings}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nyalakan Wi-Fi
          </button>
        </section>
      )}

      {wifiError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200"
        >
          {wifiError}
        </div>
      )}

      {/* Band Filter & Search Toolbar */}
      <section
        aria-label="Filter pita frekuensi Wi-Fi"
        className="flex flex-col md:flex-row md:items-center justify-between gap-3"
      >
        <div
          role="group"
          aria-label="Pilih pita Wi-Fi 2.4 GHz atau 5 GHz"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start"
        >
          {(
            [
              { id: 'all', label: `Semua (${stats.totalCount})` },
              { id: '2.4GHz', label: `2.4 GHz (${stats.count24})` },
              { id: '5GHz', label: `5 GHz (${stats.count5})` },
            ] as Array<{ id: WifiBandFilter; label: string }>
          ).map((item) => {
            const active = bandFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeBandFilter(item.id)}
                aria-pressed={active}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

        <div className="relative w-full md:w-72">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="wifi-search-input" className="sr-only">
            Cari nama Wi-Fi, BSSID, atau channel
          </label>
          <input
            id="wifi-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari SSID, BSSID, atau channel..."
            className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column on Desktop (Below Scan List on Mobile): Active Connection + Band Diagnostics */}
        <div className="lg:col-span-4 space-y-5 order-2 lg:order-1">
          {/* Active Wi-Fi Telemetry Card */}
          <section
            aria-label="Status koneksi Wi-Fi aktif"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5"
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Koneksi Aktif
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {supports5G ? 'Dukung 2.4 & 5 GHz' : 'Hanya 2.4 GHz'}
              </span>
            </div>

            {connection && connQuality && connTone ? (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      data-testid="wifi-connected-ssid"
                      className="text-base font-bold text-slate-900 dark:text-white truncate"
                    >
                      {connection.ssid}
                    </span>
                    <span
                      data-testid="wifi-connected-band"
                      className={`text-xs whitespace-nowrap shrink-0 ${bandAccentClass(connection.band)}`}
                    >
                      {bandReadableLabel(connection.band)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <div>
                      <span className="text-2xl font-bold text-slate-900 dark:text-white">
                        {connection.rssi}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">dBm</span>
                    </div>
                    <span className={`text-xs font-semibold ${connTone.text}`}>
                      {connQuality.label} ({connQuality.percent}%)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${connTone.bar}`}
                      style={{ width: `${connQuality.percent}%` }}
                    />
                  </div>
                </div>

                <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-2 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Frekuensi &amp; Channel</dt>
                    <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {connection.frequencyMHz} MHz · Ch {connection.channel}
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Link Speed</dt>
                    <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {connection.linkSpeedMbps > 0 ? `${connection.linkSpeedMbps} Mbps` : 'N/A'}
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Standar</dt>
                    <dd className="font-mono text-slate-800 dark:text-slate-200">
                      {connection.wifiStandard || 'Wi-Fi'}
                    </dd>
                  </div>
                  {connection.ipAddress && (
                    <div className="py-2 flex items-center justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Alamat IP</dt>
                      <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {connection.ipAddress}
                      </dd>
                    </div>
                  )}
                  <div className="py-2 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">BSSID Radio</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      {connection.bssid || 'N/A'}
                    </dd>
                  </div>
                </dl>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onOpenSpeedtest}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Gauge className="w-3.5 h-3.5" />
                    <span>Uji Speedtest</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDisconnectWifi}
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    <span>Putuskan</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-6 text-center">
                <Wifi className="w-6 h-6 text-slate-400 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                  Belum terhubung ke Wi-Fi
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Pilih jaringan 2.4 GHz atau 5 GHz pada daftar di samping lalu tekan Hubungkan.
                </p>
              </div>
            )}
          </section>

          {/* 2.4 GHz vs 5 GHz Band Comparison Card */}
          <section
            aria-label="Ringkasan pita 2.4 GHz dan 5 GHz"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Analisis Pita 2.4 vs 5 GHz
              </h2>
              <Radio className="w-4 h-4 text-slate-400" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 font-mono tabular-nums">
              <div>
                <div className="text-xs font-sans text-amber-700 dark:text-amber-400 font-semibold">
                  Pita 2.4 GHz
                </div>
                <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {stats.count24} <span className="text-xs font-normal text-slate-500">AP</span>
                </div>
                <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400 mt-0.5">
                  Jangkauan jauh, tembus tembok
                </div>
              </div>
              <div>
                <div className="text-xs font-sans text-blue-700 dark:text-blue-400 font-semibold">
                  Pita 5 GHz
                </div>
                <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {stats.count5} <span className="text-xs font-normal text-slate-500">AP</span>
                </div>
                <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400 mt-0.5">
                  Kecepatan tinggi, minim gangguan
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
              <p>{stats.recommendation}</p>
              <p className="text-slate-500 dark:text-slate-400">
                Router Dual-Band terdeteksi:{' '}
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {stats.dualBandSsidCount} SSID
                </span>{' '}
                · Channel 2.4 GHz terbaik:{' '}
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  Ch {stats.leastCongested24Channel}
                </span>
              </p>
            </div>
          </section>
        </div>

        {/* Right Column on Desktop (First on Mobile): Scanned Networks List */}
        <section
          aria-label="Daftar jaringan Wi-Fi terdeteksi"
          className="lg:col-span-8 order-1 lg:order-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                Jaringan Terdeteksi ({filteredNetworks.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pemindaian terakhir: <span className="font-mono tabular-nums">{lastScanTime}</span>
                {snapshot?.throttled && (
                  <span> · Menampilkan cache scan terbaru (batas throttle Android)</span>
                )}
              </p>
            </div>
            {bandFilter !== 'all' && (
              <span className={`text-xs ${bandAccentClass(bandFilter)}`}>
                Filter: Pita {bandReadableLabel(bandFilter)}
              </span>
            )}
          </div>

          {filteredNetworks.length === 0 ? (
            <div className="py-12 text-center px-4">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Tidak ada jaringan Wi-Fi cocok dengan filter saat ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {bandFilter === '5GHz'
                  ? 'Tidak ada router 5 GHz dalam jangkauan atau ubah filter ke Semua / 2.4 GHz.'
                  : 'Tekan Scan Wi-Fi untuk memindai ulang atau hapus kata kunci pencarian.'}
              </p>
              {(bandFilter !== 'all' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeBandFilter('all');
                    setSearchQuery('');
                  }}
                  className="mt-4 min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Tampilkan Semua Pita
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="wifi-network-list">
              {filteredNetworks.map((ap) => {
                const sig = classifyWifiRssi(ap.rssi);
                const tone = rssiBarTone(sig.level);
                return (
                  <li
                    key={ap.bssid}
                    className="py-3.5 first:pt-3 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="pt-0.5 flex flex-col items-center gap-0.5 shrink-0 w-14">
                        <SignalBars rssi={ap.rssi} />
                        <span className={`font-mono text-[11px] tabular-nums font-semibold whitespace-nowrap ${tone.text}`}>
                          {ap.rssi} dBm
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {ap.ssid}
                          </span>
                          {ap.security !== 'OPEN' && (
                            <Lock
                              className="w-3.5 h-3.5 text-slate-400 shrink-0"
                              aria-label={`Terenkripsi ${ap.security}`}
                            />
                          )}
                          {ap.isConnected && (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              · Terhubung
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                          <span className={bandAccentClass(ap.band)}>
                            {bandReadableLabel(ap.band)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] tabular-nums">
                            Ch {ap.channel} ({ap.frequencyMHz} MHz)
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">{ap.channelWidthMHz} MHz</span>
                          <span aria-hidden="true">·</span>
                          <span>{ap.wifiStandard}</span>
                          <span aria-hidden="true">·</span>
                          <span>{ap.security}</span>
                          {ap.isDualBandPeer && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700 dark:text-slate-300 font-medium">
                                Dual-Band
                              </span>
                            </>
                          )}
                        </div>

                        <div className="mt-0.5 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                          BSSID {ap.bssid}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end shrink-0 pl-15 sm:pl-0">
                      {ap.isConnected ? (
                        <button
                          type="button"
                          onClick={onDisconnectWifi}
                          aria-label={`Putuskan ${ap.ssid} ${bandReadableLabel(ap.band)}`}
                          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                        >
                          Putuskan
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openConnectDialog(ap)}
                          aria-label={`Hubungkan ke ${ap.ssid} ${bandReadableLabel(ap.band)}`}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                        >
                          Hubungkan
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Accessible Connect Wi-Fi Modal */}
      {selectedNetwork && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isConnecting) {
              setSelectedNetwork(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wifi-connect-title"
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="wifi-connect-title"
                  className="text-base font-bold text-slate-900 dark:text-white truncate"
                >
                  Hubungkan ke {selectedNetwork.ssid}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <span className={bandAccentClass(selectedNetwork.band)}>
                    {bandReadableLabel(selectedNetwork.band)}
                  </span>{' '}
                  · Ch {selectedNetwork.channel} ({selectedNetwork.frequencyMHz} MHz) ·{' '}
                  {selectedNetwork.security}
                </p>
              </div>
              <button
                type="button"
                disabled={isConnecting}
                onClick={() => setSelectedNetwork(null)}
                aria-label="Tutup dialog koneksi Wi-Fi"
                className="min-h-[40px] min-w-[40px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitConnect(e)} className="space-y-4">
              {selectedNetwork.security !== 'OPEN' ? (
                <div>
                  <label
                    htmlFor="wifi-password-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Kata Sandi Wi-Fi ({selectedNetwork.security})
                  </label>
                  <div className="relative">
                    <input
                      id="wifi-password-input"
                      type={showPassword ? 'text' : 'password'}
                      autoFocus
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="Masukkan kata sandi minimal 8 karakter"
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Jaringan terbuka (tanpa kata sandi). Tekan Hubungkan untuk menyambungkan langsung.
                </p>
              )}

              {/* BSSID Band-Lock Option */}
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lockToBssid}
                  onChange={(e) => setLockToBssid(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    Kunci ke pita {bandReadableLabel(selectedNetwork.band)} (BSSID)
                  </strong>
                  <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedNetwork.bssid} · Mencegah Android pindah otomatis ke pita lain pada router dual-band.
                  </span>
                </span>
              </label>

              {/* Android 10+ Connect Mode */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Metode Koneksi Android
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setConnectMode('direct')}
                    aria-pressed={connectMode === 'direct'}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      connectMode === 'direct'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Langsung di App
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectMode('suggestion')}
                    aria-pressed={connectMode === 'suggestion'}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      connectMode === 'suggestion'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Simpan ke Sistem
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {connectMode === 'direct'
                    ? 'Menghubungkan langsung lewat dialog Android dan mengarahkan Speedtest ke pita Wi-Fi ini.'
                    : 'Menambahkan profil Wi-Fi ke saran otomatis sistem Android (Internet penuh untuk semua aplikasi).'}
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isConnecting}
                  onClick={() => setSelectedNetwork(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isConnecting}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {isConnecting ? 'Menghubungkan...' : 'Hubungkan Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
