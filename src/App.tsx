import { useEffect, useMemo, useState } from 'react';
import { Activity, Layers, Lock, Moon, Sun, Terminal } from 'lucide-react';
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
} from './types/rf';
import {
  calculateCAThroughput,
  formatLogsAsCsv,
  generateTelemetryFrame,
} from './utils/rfEngine';
import { MonitorView } from './components/MonitorView';
import { BandLockView } from './components/BandLockView';
import { CABuilderView } from './components/CABuilderView';
import { ExecutionView } from './components/ExecutionView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

const STORAGE_CONFIG_KEY = 'sinyallock_config_v1';
const STORAGE_PRESETS_KEY = 'sinyallock_custom_presets_v1';
const STORAGE_LOGS_KEY = 'sinyallock_logs_v1';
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
  { id: 'bands', label: 'Lock Band', icon: Lock },
  { id: 'ca', label: 'Kombo CA', icon: Layers },
  { id: 'execute', label: 'Eksekusi', icon: Terminal },
];

export default function App() {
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
  const [isDark, setIsDark] = useState<boolean>(() => {
    const stored = localStorage.getItem(STORAGE_THEME_KEY);
    return stored === 'dark';
  });

  const [isPolling, setIsPolling] = useState<boolean>(true);
  const [pollIntervalMs, setPollIntervalMs] = useState<number>(2000);
  const [tick, setTick] = useState<number>(20);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [browserNetInfo, setBrowserNetInfo] = useState<string | null>(null);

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

  // Read real Android Chrome Network Information API when available
  useEffect(() => {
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
  }, []);

  // Scroll to top cleanly when switching tabs
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  // Initialize telemetry history with 18 deterministic points matching active config
  const [history, setHistory] = useState<SignalPoint[]>(() => {
    const initialCfg = loadJson(STORAGE_CONFIG_KEY, DEFAULT_CONFIG);
    const now = Date.now();
    const initial: SignalPoint[] = [];
    for (let i = 1; i <= 18; i++) {
      initial.push(generateTelemetryFrame(initialCfg, i, now - (18 - i) * 2000).point);
    }
    return initial;
  });

  // Live telemetry frame
  const currentFrame = useMemo(() => generateTelemetryFrame(config, tick, Date.now()), [config, tick]);
  const caStats = useMemo(() => calculateCAThroughput(config), [config]);

  // Live polling loop
  useEffect(() => {
    if (!isPolling) return;
    const timer = window.setInterval(() => {
      setTick((prev) => {
        const next = prev + 1;
        const nextFrame = generateTelemetryFrame(config, next, Date.now());
        setHistory((prevHist) => [...prevHist.slice(-29), nextFrame.point]);
        return next;
      });
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [isPolling, pollIntervalMs, config]);

  const showNotice = (message: string) => {
    setFeedbackBanner(message);
    window.setTimeout(() => {
      setFeedbackBanner((curr) => (curr === message ? null : curr));
    }, 3600);
  };

  // Keep PCC & SCC aligned whenever locked bands change
  const syncCaWithLockedBands = (
    prev: LockConfiguration,
    next4G: string[],
    next5G: string[],
    nextNetworkMode: NetworkMode = prev.networkMode
  ): LockConfiguration => {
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

    // Auto-append newly locked band as SCC if room exists and it wasn't already present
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
    showNotice(`Preset "${preset.name}" diterapkan (${[...preset.locked4GBands, ...preset.locked5GBands].join('+')}).`);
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
    showNotice('Semua band umum Indonesia dikembalikan ke pengaturan default Auto 4G/5G.');
  };

  const handleChangeAccessMode = (mode: AccessMode) => {
    setConfig((prev) => ({
      ...prev,
      accessMode: mode,
      pciLock: mode === 'non-root' ? { ...prev.pciLock, enabled: false } : prev.pciLock,
    }));
    showNotice(
      mode === 'root'
        ? 'Beralih ke Mode Root: kontrol bitmask NV, AT Command, dan PCI Lock dibuka.'
        : 'Beralih ke Mode Non-Root: menggunakan jalur Shizuku, ADB Wireless, dan Dialer.'
    );
  };

  const handleApplyLockNow = () => {
    const nextFrame = generateTelemetryFrame(config, tick + 1, Date.now());
    setTick((t) => t + 1);
    setHistory((prev) => [...prev.slice(-29), nextFrame.point]);
    setActiveTab('monitor');
    showNotice(
      `Konfigurasi ${caStats.caNotation} (${config.accessMode === 'root' ? 'Mode Root' : 'Mode Non-Root'}) aktif di Monitor Sinyal.`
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
    showNotice(`PCI Lock diperbarui ke sektor ${neighbor.bandId} · PCI ${neighbor.pci}.`);
  };

  const handleCaptureLog = () => {
    setSavedLogs((prev) => [currentFrame.point, ...prev].slice(0, 50));
    showNotice(`Sampel sinyal ${currentFrame.point.timestamp} (${currentFrame.point.rsrp} dBm) dicatat.`);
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
              const active = activeTab === item.id;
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
            frame={currentFrame}
            history={history}
            caStats={caStats}
            isPolling={isPolling}
            pollIntervalMs={pollIntervalMs}
            savedLogs={savedLogs}
            browserNetInfo={browserNetInfo}
            onTogglePolling={() => setIsPolling((p) => !p)}
            onChangeInterval={(ms) => setPollIntervalMs(ms)}
            onChangeAccessMode={handleChangeAccessMode}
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

        {activeTab === 'execute' && (
          <ExecutionView
            config={config}
            onChangeAccessMode={handleChangeAccessMode}
            onChangeChipset={(chipset: ChipsetVendor) =>
              setConfig((prev) => ({ ...prev, chipset }))
            }
            onChangeSimSlot={(simSlot: 1 | 2) => setConfig((prev) => ({ ...prev, simSlot }))}
          />
        )}
      </main>

      {/* Quiet Footer with Install & Theme Switcher */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pb-20 md:pb-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>SinyalLock · Pengatur Band 4G/5G CA &amp; Monitor RF Android</span>
          <div className="flex items-center gap-2">
            <PWAInstallButton variant="compact" />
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
        <div className="grid grid-cols-4 h-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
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
