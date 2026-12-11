import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Gauge, Lock, Moon, Sun, Terminal, Wifi } from 'lucide-react';
import { BAND_MAP, BUILTIN_PRESETS, LTE_BANDS, NR_BANDS } from './data/bands';
import type {
  AccessMode,
  AppTab,
  ChipsetVendor,
  LockConfiguration,
  MimoMode,
  ModulationScheme,
  NeighborCell,
  NetworkMode,
  SavedPreset,
  SignalPoint,
  SpeedtestResult,
  WifiBandFilter,
  WifiNetworkItem,
  WifiScanSnapshot,
} from './types/rf';
import {
  buildExecutableRootScript,
  calculateCAThroughput,
  formatLogsAsCsv,
  generateTelemetryFrame,
} from './utils/rfEngine';
import {
  parseNativeRadioSnapshot,
  type NativeSimInfo,
  type ParsedNativeRadioState,
} from './utils/nativeParser';
import { getNativeRadioPlugin } from './utils/nativeRadio';
import { generatePreviewWifiSnapshot, parseNativeWifiScan } from './utils/wifiEngine';
import { MonitorView } from './components/MonitorView';
import { BandLockView } from './components/BandLockView';
import { CABuilderView } from './components/CABuilderView';
import { WifiManagerView } from './components/WifiManagerView';
import { SpeedtestView } from './components/SpeedtestView';
import { ExecutionView } from './components/ExecutionView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

const STORAGE_CONFIG_KEY = 'sinyallock_config_v1';
const STORAGE_PRESETS_KEY = 'sinyallock_custom_presets_v1';
const STORAGE_LOGS_KEY = 'sinyallock_logs_v1';
const STORAGE_SPEEDTESTS_KEY = 'sinyallock_speedtests_v1';
const STORAGE_WIFI_BAND_KEY = 'sinyallock_wifi_band_v1';
const STORAGE_THEME_KEY = 'sinyallock_theme_v1';

const DEFAULT_CONFIG: LockConfiguration = {
  accessMode: 'non-root',
  networkMode: 'NR_NSA',
  chipset: 'qualcomm',
  simSlot: 1,
  locked4GBands: ['B1', 'B3', 'B40'],
  locked5GBands: ['n40'],
  pccBandId: 'B3',
  pccBandwidthMHz: 20,
  sccSlots: [
    { bandId: 'B1', bandwidthMHz: 15 },
    { bandId: 'B40', bandwidthMHz: 20 },
    { bandId: 'n40', bandwidthMHz: 40 },
  ],
  mimo: '4x4',
  modulation: '256QAM',
  pciLock: {
    enabled: false,
    pci: 184,
    arfcn: 1850,
    bandId: 'B3',
  },
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Activity }> = [
  { id: 'monitor', label: 'Monitor', icon: Activity },
  { id: 'bands', label: 'Band & CA', icon: Lock },
  { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
  { id: 'speedtest', label: 'Speedtest', icon: Gauge },
  { id: 'execute', label: 'Eksekusi', icon: Terminal },
];

export default function App() {
  const nativePlugin = useMemo(() => getNativeRadioPlugin(), []);
  const isNativeApk = nativePlugin !== null;

  const [activeTab, setActiveTab] = useState<AppTab>('monitor');
  const [config, setConfig] = useState<LockConfiguration>(() =>
    loadJson(STORAGE_CONFIG_KEY, DEFAULT_CONFIG)
  );
  const [customPresets, setCustomPresets] = useState<SavedPreset[]>(() =>
    loadJson(STORAGE_PRESETS_KEY, [])
  );
  const [savedLogs, setSavedLogs] = useState<SignalPoint[]>(() =>
    loadJson(STORAGE_LOGS_KEY, [])
  );
  const [speedtestResults, setSpeedtestResults] = useState<SpeedtestResult[]>(() =>
    loadJson(STORAGE_SPEEDTESTS_KEY, [])
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    const stored = localStorage.getItem(STORAGE_THEME_KEY);
    return stored === 'dark';
  });

  const [isPolling, setIsPolling] = useState<boolean>(true);
  const [pollIntervalMs, setPollIntervalMs] = useState<number>(2000);
  const [tick, setTick] = useState<number>(20);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [browserNetInfo, setBrowserNetInfo] = useState<string | null>(null);

  // Native Android RadioMonitor state (100% real hardware readings on APK)
  const [nativeGranted, setNativeGranted] = useState<boolean | null>(null);
  const [nativeSims, setNativeSims] = useState<NativeSimInfo[]>([]);
  const [nativeParsed, setNativeParsed] = useState<ParsedNativeRadioState | null>(null);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [nativeHasRoot, setNativeHasRoot] = useState<boolean | null>(null);
  const [isRunningRootCmd, setIsRunningRootCmd] = useState<boolean>(false);
  const [rootExecOutput, setRootExecOutput] = useState<string | null>(null);

  // Wi-Fi 2.4 GHz / 5 GHz state
  const [wifiBandFilter, setWifiBandFilter] = useState<WifiBandFilter>(() => {
    const stored = localStorage.getItem(STORAGE_WIFI_BAND_KEY);
    if (stored === '2.4GHz' || stored === '5GHz' || stored === 'all') return stored;
    return 'all';
  });
  const [previewWifiBssid, setPreviewWifiBssid] = useState<string | null>('a4:2b:8c:11:40:5a');
  const [previewWifiScanCount, setPreviewWifiScanCount] = useState<number>(1);
  const [wifiSnapshot, setWifiSnapshot] = useState<WifiScanSnapshot | null>(() =>
    isNativeApk ? null : generatePreviewWifiSnapshot('a4:2b:8c:11:40:5a', 1)
  );
  const [isWifiScanning, setIsWifiScanning] = useState<boolean>(false);
  const [isWifiConnecting, setIsWifiConnecting] = useState<boolean>(false);
  const [wifiError, setWifiError] = useState<string | null>(null);

  const showNotice = useCallback((message: string) => {
    setFeedbackBanner(message);
    window.setTimeout(() => {
      setFeedbackBanner((curr) => (curr === message ? null : curr));
    }, 4200);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem(STORAGE_THEME_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem(STORAGE_THEME_KEY, 'light');
    }
  }, [isDark]);

  // Persist config, presets, and logs
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // Ignore storage quota errors
    }
  }, [customPresets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOGS_KEY, JSON.stringify(savedLogs));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedLogs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SPEEDTESTS_KEY, JSON.stringify(speedtestResults));
    } catch {
      // Ignore storage quota errors
    }
  }, [speedtestResults]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WIFI_BAND_KEY, wifiBandFilter);
    } catch {
      // Ignore storage quota errors
    }
  }, [wifiBandFilter]);

  // Read Android Chrome Network Information API when running in browser preview
  useEffect(() => {
    if (isNativeApk) return;
    const nav = navigator as Navigator & {
      connection?: {
        effectiveType?: string;
        downlink?: number;
        rtt?: number;
        addEventListener?: (evt: string, cb: () => void) => void;
        removeEventListener?: (evt: string, cb: () => void) => void;
      };
    };
    const conn = nav.connection;
    if (!conn) return;

    const updateConn = () => {
      const parts: string[] = [];
      if (conn.effectiveType) parts.push(conn.effectiveType.toUpperCase());
      if (typeof conn.downlink === 'number') parts.push(`${conn.downlink} Mbps`);
      if (typeof conn.rtt === 'number') parts.push(`${conn.rtt} ms`);
      setBrowserNetInfo(parts.length > 0 ? parts.join(' · ') : null);
    };
    updateConn();
    conn.addEventListener?.('change', updateConn);
    return () => conn.removeEventListener?.('change', updateConn);
  }, [isNativeApk]);

  // Scroll to top cleanly when switching tabs
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  // Initialize telemetry history: empty on Native APK (never seed fake Telkomsel data!),
  // 18 deterministic preview points only in Browser Preview mode.
  const [history, setHistory] = useState<SignalPoint[]>(() => {
    if (isNativeApk) return [];
    const initialCfg = loadJson(STORAGE_CONFIG_KEY, DEFAULT_CONFIG);
    const now = Date.now();
    const initial: SignalPoint[] = [];
    for (let i = 1; i <= 18; i++) {
      initial.push(generateTelemetryFrame(initialCfg, i, now - (18 - i) * 2000).point);
    }
    return initial;
  });

  // Check native permissions & root status once on APK mount
  useEffect(() => {
    if (!nativePlugin) return;
    let active = true;

    (async () => {
      try {
        const perm = await nativePlugin.checkRadioPermissions();
        if (active) setNativeGranted(Boolean(perm.granted));
      } catch (err) {
        if (active) {
          setNativeGranted(false);
          setNativeError(err instanceof Error ? err.message : 'Gagal memeriksa izin radio');
        }
      }

      try {
        const root = await nativePlugin.checkRootAccess();
        if (active) setNativeHasRoot(Boolean(root.hasRoot));
      } catch {
        if (active) setNativeHasRoot(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [nativePlugin]);

  // Fetch real Android radio snapshot from TelephonyManager
  const fetchNativeSnapshot = useCallback(
    async (simSlotOverride?: 1 | 2) => {
      if (!nativePlugin) return;
      try {
        const snap = await nativePlugin.getRadioSnapshot({
          simSlot: simSlotOverride ?? config.simSlot,
          includeRootDumpsys: config.accessMode === 'root',
        });

        setNativeGranted(Boolean(snap.granted));
        if (Array.isArray(snap.sims)) {
          setNativeSims(snap.sims);
        }

        if (!snap.granted) {
          setNativeParsed(null);
          return;
        }

        const parsed = parseNativeRadioSnapshot(snap);
        setNativeParsed(parsed);
        setNativeError(null);
        setHistory((prev) => [...prev.slice(-29), parsed.frame.point]);
      } catch (err) {
        setNativeError(
          err instanceof Error ? err.message : 'Gagal membaca data seluler dari modem Android'
        );
      }
    },
    [nativePlugin, config.simSlot, config.accessMode]
  );

  // Trigger immediate real poll whenever permission granted, SIM slot changes, or mode changes
  useEffect(() => {
    if (!isNativeApk || !nativeGranted) return;
    void fetchNativeSnapshot();
  }, [isNativeApk, nativeGranted, config.simSlot, config.accessMode, fetchNativeSnapshot]);

  // Live polling loop: Native Android hardware on APK, simulated preview on Web Browser
  useEffect(() => {
    if (!isPolling) return;

    if (isNativeApk) {
      if (!nativeGranted) return;
      const timer = window.setInterval(() => {
        void fetchNativeSnapshot();
      }, pollIntervalMs);
      return () => window.clearInterval(timer);
    }

    const timer = window.setInterval(() => {
      setTick((prev) => {
        const next = prev + 1;
        const nextFrame = generateTelemetryFrame(config, next, Date.now());
        setHistory((prevHist) => [...prevHist.slice(-29), nextFrame.point]);
        return next;
      });
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [isPolling, isNativeApk, nativeGranted, pollIntervalMs, config, fetchNativeSnapshot]);

  const simulatedFrame = useMemo(
    () => (isNativeApk ? null : generateTelemetryFrame(config, tick, Date.now())),
    [isNativeApk, config, tick]
  );

  const activeFrame = isNativeApk ? (nativeParsed?.frame ?? null) : simulatedFrame;
  const caStats = useMemo(() => calculateCAThroughput(config), [config]);

  const handleRequestNativePermissions = async () => {
    if (!nativePlugin) return;
    try {
      const res = await nativePlugin.requestRadioPermissions();
      setNativeGranted(Boolean(res.granted));
      if (res.granted) {
        showNotice('Izin sensor radio & lokasi diberikan. Membaca modem Android...');
        await fetchNativeSnapshot();
        if (activeTab === 'wifi') {
          void handleScanWifi();
        }
      } else {
        showNotice('Izin Lokasi/Telepon ditolak. Aktifkan di Pengaturan Aplikasi Android.');
      }
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Gagal meminta izin Lokasi & Telepon Android.'
      );
    }
  };

  const handleScanWifi = useCallback(async () => {
    setIsWifiScanning(true);
    setWifiError(null);

    if (nativePlugin?.scanWifiNetworks) {
      try {
        const raw = await nativePlugin.scanWifiNetworks({ activeScan: true });
        setNativeGranted(Boolean(raw.granted));
        const parsed = parseNativeWifiScan(raw);
        setWifiSnapshot(parsed);
        if (!parsed.granted) {
          showNotice('Izin Lokasi diperlukan untuk memindai jaringan Wi-Fi 2.4/5 GHz.');
        } else if (!parsed.wifiEnabled) {
          showNotice('Wi-Fi perangkat sedang mati. Nyalakan lewat Panel Wi-Fi Android.');
        } else {
          showNotice(`Pemindaian selesai: ${parsed.networks.length} jaringan Wi-Fi ditemukan.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memindai jaringan Wi-Fi Android.';
        setWifiError(msg);
      } finally {
        setIsWifiScanning(false);
      }
      return;
    }

    // Browser preview mode: refresh deterministic preview AP list
    window.setTimeout(() => {
      setPreviewWifiScanCount((prev) => {
        const next = prev + 1;
        setWifiSnapshot(generatePreviewWifiSnapshot(previewWifiBssid, next));
        return next;
      });
      setIsWifiScanning(false);
    }, 320);
  }, [nativePlugin, previewWifiBssid, showNotice]);

  // Trigger Wi-Fi scan automatically when opening Wi-Fi tab on Native APK
  useEffect(() => {
    if (activeTab !== 'wifi' || !isNativeApk || !nativeGranted) return;
    void handleScanWifi();
  }, [activeTab, isNativeApk, nativeGranted, handleScanWifi]);

  const handleConnectWifi = async ({
    network,
    password,
    lockToBssid,
    mode,
  }: {
    network: WifiNetworkItem;
    password: string;
    lockToBssid: boolean;
    mode: 'direct' | 'suggestion';
  }): Promise<{ connected: boolean; message?: string }> => {
    setIsWifiConnecting(true);
    setWifiError(null);

    if (nativePlugin?.connectWifiNetwork) {
      try {
        const res = await nativePlugin.connectWifiNetwork({
          ssid: network.ssid,
          bssid: network.bssid,
          password,
          security: network.security,
          lockToBssid,
          mode,
        });
        if (res.connected) {
          showNotice(
            res.message ||
              `Terhubung ke ${network.ssid} (${network.band === '5GHz' ? '5 GHz' : '2.4 GHz'}).`
          );
          window.setTimeout(() => {
            void handleScanWifi();
          }, 1200);
        }
        return { connected: Boolean(res.connected), message: res.message };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menghubungkan ke Wi-Fi.';
        return { connected: false, message: msg };
      } finally {
        setIsWifiConnecting(false);
      }
    }

    // Browser preview simulation
    await new Promise((r) => window.setTimeout(r, 380));
    setPreviewWifiBssid(network.bssid);
    setWifiSnapshot(generatePreviewWifiSnapshot(network.bssid, previewWifiScanCount));
    setIsWifiConnecting(false);
    const bandTxt = network.band === '5GHz' ? '5 GHz' : '2.4 GHz';
    showNotice(
      `Terhubung ke ${network.ssid} (${bandTxt} · Ch ${network.channel}${lockToBssid ? ' · BSSID terkunci' : ''}).`
    );
    return { connected: true };
  };

  const handleDisconnectWifi = async () => {
    if (nativePlugin?.disconnectWifiNetwork) {
      try {
        await nativePlugin.disconnectWifiNetwork();
        showNotice('Koneksi Wi-Fi dalam aplikasi dilepaskan.');
        window.setTimeout(() => {
          void handleScanWifi();
        }, 800);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Gagal memutuskan koneksi Wi-Fi.');
      }
      return;
    }

    setPreviewWifiBssid(null);
    setWifiSnapshot(generatePreviewWifiSnapshot(null, previewWifiScanCount));
    showNotice('Koneksi Wi-Fi pratinjau diputuskan.');
  };

  const handleOpenWifiSettings = async () => {
    if (nativePlugin?.openWifiSettings) {
      try {
        await nativePlugin.openWifiSettings();
        return;
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Gagal membuka Panel Wi-Fi Android.');
        return;
      }
    }
    showNotice('Panel Wi-Fi cepat Android terbuka otomatis saat dijalankan dari APK SinyalLock.');
  };

  const handleOpenHiddenMenu = async (target: 'radioInfo' | 'samsungBand' | 'mtkBand') => {
    const codeMap = {
      radioInfo: '*#*#4636#*#*',
      samsungBand: '*#2263#',
      mtkBand: '*#*#3646633#*#*',
    };

    if (nativePlugin) {
      try {
        const res = await nativePlugin.openHiddenMenu({ target });
        if (res.opened === 'activity') {
          showNotice(`Menu sistem ${target} dibuka langsung.`);
        } else {
          showNotice(`Dialer dibuka dengan kode ${res.code ?? codeMap[target]}.`);
        }
        return;
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Gagal membuka menu otomatis: ${err.message}. Ketik ${codeMap[target]} di Telepon.`
            : `Ketik ${codeMap[target]} pada aplikasi Telepon Android Anda.`
        );
        return;
      }
    }

    // Browser preview fallback: try tel: link cleanly or inform user
    showNotice(
      `Kode menu rahasia Android: ${codeMap[target]} (Buka langsung secara otomatis dari APK SinyalLock).`
    );
  };

  const handleExecuteRootCommands = async () => {
    if (!nativePlugin) {
      showNotice(
        'Eksekusi langsung su hanya tersedia saat dijalankan dari APK SinyalLock di HP Android Root.'
      );
      return;
    }

    const script = buildExecutableRootScript(config);
    setIsRunningRootCmd(true);
    setRootExecOutput(null);

    try {
      const res = await nativePlugin.executeRootCommand({ command: script });
      const statusLine = `[exitCode=${res.exitCode}] ${res.success ? 'BERHASIL' : 'GAGAL'}`;
      setRootExecOutput(`${statusLine}\n${res.output || '(tanpa keluaran teks)'}`);
      if (res.success) {
        showNotice('Perintah Root (su) selesai dijalankan. Memuat ulang bacaan modem...');
        window.setTimeout(() => {
          void fetchNativeSnapshot();
        }, 2500);
      } else {
        showNotice(`Eksekusi Root gagal (exitCode ${res.exitCode}). Periksa izin Magisk/KernelSU.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan perintah su';
      setRootExecOutput(`ERROR: ${msg}`);
      showNotice(msg);
    } finally {
      setIsRunningRootCmd(false);
    }
  };

  // Keep PCC, SCC, and NetworkMode aligned whenever locked bands change
  const syncCaWithLockedBands = (
    prev: LockConfiguration,
    next4G: string[],
    next5G: string[],
    explicitNetworkMode?: NetworkMode
  ): LockConfiguration => {
    let nextNetworkMode = explicitNetworkMode ?? prev.networkMode;

    // Prevent stale "5G NSA" mode when user disables all 5G bands
    if (!explicitNetworkMode) {
      if (next5G.length === 0 && (nextNetworkMode === 'NR_NSA' || nextNetworkMode === 'NR_SA')) {
        nextNetworkMode = 'LTE_ONLY';
      } else if (next4G.length === 0 && next5G.length > 0 && nextNetworkMode === 'LTE_ONLY') {
        nextNetworkMode = 'NR_SA';
      } else if (
        next4G.length > 0 &&
        next5G.length > 0 &&
        prev.locked5GBands.length === 0 &&
        nextNetworkMode === 'LTE_ONLY'
      ) {
        nextNetworkMode = 'NR_NSA';
      }
    }

    const allLocked = [...next4G, ...next5G];
    const allowedSet = new Set(allLocked);

    let nextPcc = prev.pccBandId && allowedSet.has(prev.pccBandId) ? prev.pccBandId : null;
    if (!nextPcc) {
      if (nextNetworkMode === 'NR_SA') {
        nextPcc = next5G[0] ?? null;
      } else {
        nextPcc = next4G[0] ?? next5G[0] ?? null;
      }
    }

    const nextPccBw =
      nextPcc === prev.pccBandId
        ? prev.pccBandwidthMHz
        : (nextPcc ? BAND_MAP[nextPcc]?.defaultBandwidth : 20) ?? 20;

    const nextSccs = prev.sccSlots.filter(
      (s) => allowedSet.has(s.bandId) && s.bandId !== nextPcc
    );

    // Auto-append newly locked band as SCC if room exists
    for (const id of allLocked) {
      if (
        id !== nextPcc &&
        !nextSccs.some((s) => s.bandId === id) &&
        nextSccs.length < 4 &&
        !prev.locked4GBands.includes(id) &&
        !prev.locked5GBands.includes(id)
      ) {
        const spec = BAND_MAP[id];
        if (spec) {
          nextSccs.push({ bandId: id, bandwidthMHz: spec.defaultBandwidth });
        }
      }
    }

    return {
      ...prev,
      networkMode: nextNetworkMode,
      locked4GBands: next4G,
      locked5GBands: next5G,
      pccBandId: nextPcc,
      pccBandwidthMHz: nextPccBw,
      sccSlots: nextSccs,
    };
  };

  const handleToggleBand = (generation: '4G' | '5G', bandId: string) => {
    setConfig((prev) => {
      if (generation === '4G') {
        const exists = prev.locked4GBands.includes(bandId);
        const next4G = exists
          ? prev.locked4GBands.filter((id) => id !== bandId)
          : [...prev.locked4GBands, bandId];
        return syncCaWithLockedBands(prev, next4G, prev.locked5GBands);
      } else {
        const exists = prev.locked5GBands.includes(bandId);
        const next5G = exists
          ? prev.locked5GBands.filter((id) => id !== bandId)
          : [...prev.locked5GBands, bandId];
        return syncCaWithLockedBands(prev, prev.locked4GBands, next5G);
      }
    });
  };

  const handleSelectAllGeneration = (generation: '4G' | '5G', selectAll: boolean) => {
    setConfig((prev) => {
      if (generation === '4G') {
        const next4G = selectAll ? LTE_BANDS.map((b) => b.id) : [];
        return syncCaWithLockedBands(prev, next4G, prev.locked5GBands);
      } else {
        const next5G = selectAll ? NR_BANDS.map((b) => b.id) : [];
        return syncCaWithLockedBands(prev, prev.locked4GBands, next5G);
      }
    });
  };

  const handleApplyPreset = (preset: SavedPreset) => {
    setConfig((prev) => ({
      ...prev,
      networkMode: preset.networkMode,
      locked4GBands: [...preset.locked4GBands],
      locked5GBands: [...preset.locked5GBands],
      pccBandId: preset.pccBandId,
      pccBandwidthMHz: preset.pccBandwidthMHz,
      sccSlots: preset.sccSlots.map((s) => ({ ...s })),
    }));
    setTick((t) => t + 1);
    showNotice(
      `Target preset "${preset.name}" dipilih (${[...preset.locked4GBands, ...preset.locked5GBands].join('+')}). Buka tab Eksekusi untuk menerapkan ke modem.`
    );
  };

  const handleResetAllBands = () => {
    setConfig((prev) => ({
      ...prev,
      networkMode: 'AUTO_4G_5G',
      locked4GBands: ['B1', 'B3', 'B5', 'B8', 'B40'],
      locked5GBands: ['n1', 'n3', 'n40'],
      pccBandId: 'B3',
      pccBandwidthMHz: 20,
      sccSlots: [
        { bandId: 'B1', bandwidthMHz: 15 },
        { bandId: 'B40', bandwidthMHz: 20 },
        { bandId: 'n40', bandwidthMHz: 40 },
      ],
      pciLock: { ...prev.pciLock, enabled: false },
    }));
    showNotice('Semua band umum Indonesia dikembalikan ke target default Auto 4G/5G.');
  };

  const handleChangeAccessMode = (mode: AccessMode) => {
    setConfig((prev) => ({
      ...prev,
      accessMode: mode,
      pciLock: mode === 'non-root' ? { ...prev.pciLock, enabled: false } : prev.pciLock,
    }));
    showNotice(
      mode === 'root'
        ? 'Mode Root aktif: pembacaan CA PhysicalChannelConfig & eksekusi perintah su dibuka.'
        : 'Mode Non-Root aktif: membaca sensor TelephonyManager & membuka menu rahasia Android.'
    );
  };

  const handleChangeSimSlot = (slot: 1 | 2) => {
    setConfig((prev) => ({ ...prev, simSlot: slot }));
    if (isNativeApk && nativeGranted) {
      setHistory([]);
      void fetchNativeSnapshot(slot);
      showNotice(`Beralih pemantauan ke SIM ${slot}. Membaca operator & sel aktif...`);
    }
  };

  const handleApplyLockNow = () => {
    if (isNativeApk) {
      setActiveTab('execute');
      if (config.accessMode === 'root' && nativeHasRoot) {
        void handleExecuteRootCommands();
      } else {
        showNotice(
          config.accessMode === 'root'
            ? 'Tekan "Jalankan Lock (Root su)" di bawah setelah mengizinkan akses su di Magisk/KernelSU.'
            : 'Mode Non-Root: gunakan tombol RadioInfo (*#*#4636#*#*), Samsung (*#2263#), atau MTK EngineerMode di bawah untuk menerapkan lock band.'
        );
      }
      return;
    }

    const nextFrame = generateTelemetryFrame(config, tick + 1, Date.now());
    setTick((t) => t + 1);
    setHistory((prev) => [...prev.slice(-29), nextFrame.point]);
    setActiveTab('execute');
    showNotice(
      `Target ${caStats.caNotation} siap diterapkan. Gunakan APK di HP Android untuk eksekusi langsung.`
    );
  };

  const handleLockNeighborPci = (neighbor: NeighborCell) => {
    if (config.accessMode !== 'root') {
      showNotice('Kunci PCI sektor BTS memerlukan Mode Root. Beralih ke Mode Root untuk mengaktifkan.');
      return;
    }
    setConfig((prev) => {
      const alreadyLocked = prev.pciLock.enabled && prev.pciLock.pci === neighbor.pci;
      return {
        ...prev,
        pciLock: {
          enabled: !alreadyLocked,
          pci: neighbor.pci,
          arfcn: neighbor.arfcn,
          bandId: neighbor.bandId,
        },
      };
    });
    setTick((t) => t + 1);
    showNotice(`Target PCI Lock diatur ke ${neighbor.bandId} · PCI ${neighbor.pci}. Jalankan di tab Eksekusi.`);
  };

  const handleCaptureLog = () => {
    if (!activeFrame) return;
    setSavedLogs((prev) => [activeFrame.point, ...prev].slice(0, 50));
    showNotice(`Sampel sinyal ${activeFrame.point.timestamp} (${activeFrame.point.rsrp} dBm) dicatat.`);
  };

  const handleExportCsv = () => {
    if (savedLogs.length === 0) return;
    const csv = formatLogsAsCsv(savedLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sinyallock-log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSaveCustomPreset = (name: string, operator: string) => {
    const nextPreset: SavedPreset = {
      id: `custom-${Date.now()}`,
      name,
      operator,
      description: `Profil tersimpan: ${caStats.caNotation} (${caStats.totalBandwidthMHz} MHz).`,
      isBuiltIn: false,
      networkMode: config.networkMode,
      locked4GBands: [...config.locked4GBands],
      locked5GBands: [...config.locked5GBands],
      pccBandId: config.pccBandId,
      pccBandwidthMHz: config.pccBandwidthMHz,
      sccSlots: config.sccSlots.map((s) => ({ ...s })),
    };
    setCustomPresets((prev) => [nextPreset, ...prev]);
  };

  const allPresets = useMemo(
    () => [...customPresets, ...BUILTIN_PRESETS],
    [customPresets]
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar: 3-zone desktop contract, compact 52px mobile header */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('monitor');
            }}
            className="text-base md:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            SinyalLock
          </a>

          {/* Zone 2: Desktop Primary Nav (4 single-line links) */}
          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active =
                activeTab === item.id || (item.id === 'bands' && activeTab === 'ca');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-2 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
                    active
                      ? 'text-blue-700 dark:text-blue-400 border-blue-600 dark:border-blue-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleApplyLockNow}
              className="min-h-[38px] md:min-h-[40px] px-3.5 md:px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Terapkan Lock
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main id="top" className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-24 md:pb-12">
        {feedbackBanner && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 px-4 py-3 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs sm:text-sm font-medium flex items-center justify-between gap-3"
          >
            <span>{feedbackBanner}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-xs text-slate-300 hover:text-white underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {activeTab === 'monitor' && (
          <MonitorView
            config={config}
            frame={activeFrame}
            history={history}
            caStats={caStats}
            isPolling={isPolling}
            pollIntervalMs={pollIntervalMs}
            savedLogs={savedLogs}
            browserNetInfo={browserNetInfo}
            isNativeApk={isNativeApk}
            nativeGranted={nativeGranted}
            nativeSims={nativeSims}
            nativeParsed={nativeParsed}
            nativeError={nativeError}
            onTogglePolling={() => setIsPolling((p) => !p)}
            onChangeInterval={(ms) => setPollIntervalMs(ms)}
            onChangeAccessMode={handleChangeAccessMode}
            onChangeSimSlot={handleChangeSimSlot}
            onRequestNativePermissions={handleRequestNativePermissions}
            onRefreshNative={() => void fetchNativeSnapshot()}
            onOpenHiddenMenu={handleOpenHiddenMenu}
            onCaptureLog={handleCaptureLog}
            onClearLogs={() => {
              setSavedLogs([]);
              showNotice('Semua riwayat log sinyal berhasil dihapus.');
            }}
            onExportCsv={handleExportCsv}
            onLockNeighborPci={handleLockNeighborPci}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}

        {(activeTab === 'bands' || activeTab === 'ca') && (
          <div className="mb-5 flex items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Sub-menu konfigurasi seluler"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'bands'}
                onClick={() => setActiveTab('bands')}
                className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'bands'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Lock Band 4G/5G
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ca'}
                onClick={() => setActiveTab('ca')}
                className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'ca'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Kombo CA
              </button>
            </div>
          </div>
        )}

        {activeTab === 'bands' && (
          <BandLockView
            config={config}
            presets={allPresets}
            onToggleBand={handleToggleBand}
            onSelectAllGeneration={handleSelectAllGeneration}
            onApplyPreset={handleApplyPreset}
            onDeleteCustomPreset={(id) => {
              setCustomPresets((prev) => prev.filter((p) => p.id !== id));
              showNotice('Preset kustom dihapus.');
            }}
            onResetAllBands={handleResetAllBands}
            onChangeAccessMode={handleChangeAccessMode}
            onUpdatePciLock={(patch) =>
              setConfig((prev) => ({ ...prev, pciLock: { ...prev.pciLock, ...patch } }))
            }
          />
        )}

        {activeTab === 'ca' && (
          <CABuilderView
            config={config}
            caStats={caStats}
            onChangeNetworkMode={(mode: NetworkMode) =>
              setConfig((prev) => syncCaWithLockedBands(prev, prev.locked4GBands, prev.locked5GBands, mode))
            }
            onChangeMimo={(mimo: MimoMode) => setConfig((prev) => ({ ...prev, mimo }))}
            onChangeModulation={(modulation: ModulationScheme) =>
              setConfig((prev) => ({ ...prev, modulation }))
            }
            onSetPcc={(bandId, bandwidthMHz) =>
              setConfig((prev) => ({
                ...prev,
                pccBandId: bandId,
                pccBandwidthMHz: bandwidthMHz,
                sccSlots: prev.sccSlots.filter((s) => s.bandId !== bandId),
              }))
            }
            onAddScc={(bandId, bandwidthMHz) =>
              setConfig((prev) => {
                if (prev.sccSlots.length >= 4) return prev;
                return {
                  ...prev,
                  sccSlots: [...prev.sccSlots, { bandId, bandwidthMHz }],
                };
              })
            }
            onUpdateScc={(index, bandId, bandwidthMHz) =>
              setConfig((prev) => ({
                ...prev,
                sccSlots: prev.sccSlots.map((s, i) =>
                  i === index ? { bandId, bandwidthMHz } : s
                ),
              }))
            }
            onRemoveScc={(index) =>
              setConfig((prev) => ({
                ...prev,
                sccSlots: prev.sccSlots.filter((_, i) => i !== index),
              }))
            }
            onSaveCustomPreset={handleSaveCustomPreset}
          />
        )}

        {activeTab === 'wifi' && (
          <WifiManagerView
            isNativeApk={isNativeApk}
            nativeGranted={nativeGranted}
            snapshot={wifiSnapshot}
            isScanning={isWifiScanning}
            isConnecting={isWifiConnecting}
            bandFilter={wifiBandFilter}
            wifiError={wifiError}
            onChangeBandFilter={setWifiBandFilter}
            onScanWifi={() => void handleScanWifi()}
            onRequestPermissions={() => void handleRequestNativePermissions()}
            onOpenWifiSettings={() => void handleOpenWifiSettings()}
            onConnectWifi={handleConnectWifi}
            onDisconnectWifi={() => void handleDisconnectWifi()}
            onOpenSpeedtest={() => setActiveTab('speedtest')}
          />
        )}

        {activeTab === 'speedtest' && (
          <SpeedtestView
            config={config}
            frame={activeFrame}
            isNativeApk={isNativeApk}
            results={speedtestResults}
            onSaveResult={(result) =>
              setSpeedtestResults((prev) => [result, ...prev].slice(0, 40))
            }
            onDeleteResult={(id) => {
              setSpeedtestResults((prev) => prev.filter((item) => item.id !== id));
              showNotice('Hasil speedtest dihapus dari riwayat.');
            }}
            onClearResults={() => {
              setSpeedtestResults([]);
              showNotice('Semua riwayat speedtest berhasil dihapus.');
            }}
            onNotify={showNotice}
          />
        )}

        {activeTab === 'execute' && (
          <ExecutionView
            config={config}
            isNativeApk={isNativeApk}
            nativeHasRoot={nativeHasRoot}
            isRunningRootCmd={isRunningRootCmd}
            rootExecOutput={rootExecOutput}
            onChangeAccessMode={handleChangeAccessMode}
            onChangeChipset={(chipset: ChipsetVendor) =>
              setConfig((prev) => ({ ...prev, chipset }))
            }
            onChangeSimSlot={handleChangeSimSlot}
            onOpenHiddenMenu={handleOpenHiddenMenu}
            onExecuteRootCommands={handleExecuteRootCommands}
          />
        )}
      </main>

      {/* Quiet Footer with Install & Theme Switcher */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pb-20 md:pb-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>SinyalLock · Pengatur Band 4G/5G CA &amp; Monitor RF Android</span>
          <div className="flex items-center gap-2">
            {!isNativeApk && <PWAInstallButton variant="compact" />}
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>
          </div>
        </div>
      </footer>

      <OfflineIndicator />

      {/* Mobile Fixed Bottom Thumb Navigation (60px height; total fixed 112px / 844px = 13.2% < 15%) */}
      <nav
        aria-label="Navigasi bawah seluler"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800"
      >
        <div className="grid grid-cols-5 h-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              activeTab === item.id || (item.id === 'bands' && activeTab === 'ca');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-blue-700 dark:text-blue-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-tight whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
