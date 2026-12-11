import { Check, RotateCcw, Shield, ShieldAlert, Trash2 } from 'lucide-react';
import { LTE_BANDS, NR_BANDS } from '../data/bands';
import type { AccessMode, BandSpec, LockConfiguration, SavedPreset } from '../types/rf';
import { calculateBandBitmask, getBandNumbersFromIds } from '../utils/rfEngine';

interface BandLockViewProps {
  config: LockConfiguration;
  presets: SavedPreset[];
  onToggleBand: (generation: '4G' | '5G', bandId: string) => void;
  onSelectAllGeneration: (generation: '4G' | '5G', selectAll: boolean) => void;
  onApplyPreset: (preset: SavedPreset) => void;
  onDeleteCustomPreset: (presetId: string) => void;
  onResetAllBands: () => void;
  onChangeAccessMode: (mode: AccessMode) => void;
  onUpdatePciLock: (patch: Partial<LockConfiguration['pciLock']>) => void;
}

export function BandLockView({
  config,
  presets,
  onToggleBand,
  onSelectAllGeneration,
  onApplyPreset,
  onDeleteCustomPreset,
  onResetAllBands,
  onChangeAccessMode,
  onUpdatePciLock,
}: BandLockViewProps) {
  const lteMask = calculateBandBitmask(getBandNumbersFromIds(config.locked4GBands));
  const nrMask = calculateBandBitmask(getBandNumbersFromIds(config.locked5GBands));

  const renderBandButton = (band: BandSpec, isSelected: boolean) => (
    <button
      key={band.id}
      type="button"
      onClick={() => onToggleBand(band.generation, band.id)}
      aria-pressed={isSelected}
      className={`min-h-[68px] p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between ${
        isSelected
          ? 'bg-blue-600/8 dark:bg-blue-500/15 border-blue-600 dark:border-blue-400'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-50">
          {band.id}
        </span>
        <span
          className={`w-5 h-5 rounded-md flex items-center justify-center border ${
            isSelected
              ? 'bg-blue-600 dark:bg-blue-500 border-blue-600 dark:border-blue-500 text-white'
              : 'border-slate-300 dark:border-slate-700 text-transparent'
          }`}
          aria-hidden="true"
        >
          <Check className="w-3.5 h-3.5" />
        </span>
      </div>
      <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-snug">
        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
          {band.freqMHz} MHz
        </span>{' '}
        · {band.duplex}
      </div>
      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
        {band.operators.join(', ')}
      </div>
    </button>
  );

  return (
    <div className="space-y-6">
      {/* Header & Mode Switch */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Lock Band 4G LTE &amp; 5G NR
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Pilih band frekuensi aktif untuk membentuk bitmask modem 3GPP atau panduan band HP Android.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Mode akses lock band"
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

          <button
            type="button"
            onClick={onResetAllBands}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Band</span>
          </button>
        </div>
      </section>

      {/* Capability Notice (Root vs Non-Root) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {config.accessMode === 'root' ? (
            <Shield className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          )}
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {config.accessMode === 'root'
                ? 'Mode Root Aktif — Kontrol Modem Penuh (AT / NV Bitmask / PCI Lock)'
                : 'Mode Non-Root Aktif — Jalur Shizuku, ADB & Hidden ServiceMode'}
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {config.accessMode === 'root'
                ? 'Setiap perubahan band langsung menghitung bitmask NV 06828 (LTE) dan NV 07408 (5G NR) untuk dieksekusi melalui Magisk/KernelSU, termasuk PCI/EARFCN Cell Lock.'
                : 'Tanpa root, penguncian per-band didukung penuh pada Samsung (*#2263#) dan MediaTek (*#*#3646633#*#*). Pada Qualcomm non-root, gunakan perintah ADB/Shizuku atau *#*#4636#*#* untuk Force LTE/5G.'}
            </p>
          </div>
        </div>
      </section>

      {/* 2-Column 4G LTE & 5G NR Band Matrices (Primary above-the-fold controls) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* 4G LTE Matrix */}
        <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Band 4G LTE ({config.locked4GBands.length}/{LTE_BANDS.length})
              </h2>
              <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                NV 06828 Bitmask: {lteMask.hex}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectAllGeneration('4G', true)}
                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Pilih Semua
              </button>
              <button
                type="button"
                onClick={() => onSelectAllGeneration('4G', false)}
                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
              >
                Kosongkan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {LTE_BANDS.map((band) =>
              renderBandButton(band, config.locked4GBands.includes(band.id))
            )}
          </div>
        </section>

        {/* 5G NR Matrix */}
        <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Band 5G NR ({config.locked5GBands.length}/{NR_BANDS.length})
              </h2>
              <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                NV 07408 Bitmask: {nrMask.hex}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectAllGeneration('5G', true)}
                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Pilih Semua
              </button>
              <button
                type="button"
                onClick={() => onSelectAllGeneration('5G', false)}
                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
              >
                Kosongkan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {NR_BANDS.map((band) =>
              renderBandButton(band, config.locked5GBands.includes(band.id))
            )}
          </div>
        </section>
      </div>

      {/* Quick Operator Presets */}
      <section aria-label="Preset cepat operator">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Preset Operator &amp; Profil Tersimpan
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {presets.length} profil tersedia
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {presets.map((preset) => {
            const allBands = [...preset.locked4GBands, ...preset.locked5GBands];
            return (
              <div
                key={preset.id}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                      {preset.name}
                    </h3>
                    {!preset.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomPreset(preset.id)}
                        aria-label={`Hapus preset ${preset.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {preset.operator} ·{' '}
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {allBands.join('+')}
                    </span>
                  </p>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {preset.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onApplyPreset(preset)}
                  className="min-h-[40px] w-full py-2 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Pakai Preset Ini
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* PCI & EARFCN Cell Lock (Root Feature) */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Kunci Sektor BTS (PCI &amp; EARFCN Cell Lock)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mengunci HP ke satu sektor tower BTS spesifik agar tidak berpindah-pindah saat bermain game.
            </p>
          </div>

          {config.accessMode === 'root' ? (
            <button
              type="button"
              role="switch"
              aria-checked={config.pciLock.enabled}
              onClick={() => onUpdatePciLock({ enabled: !config.pciLock.enabled })}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                config.pciLock.enabled
                  ? 'bg-blue-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {config.pciLock.enabled ? 'PCI Lock: Aktif' : 'PCI Lock: Nonaktif'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onChangeAccessMode('root')}
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Aktifkan Mode Root untuk PCI Lock
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="pci-band-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Band Target
            </label>
            <select
              id="pci-band-select"
              disabled={config.accessMode !== 'root'}
              value={config.pciLock.bandId}
              onChange={(e) => onUpdatePciLock({ bandId: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              {[...LTE_BANDS, ...NR_BANDS].map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id} ({b.freqMHz} MHz)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="pci-number-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              PCI (0–503)
            </label>
            <input
              id="pci-number-input"
              type="number"
              min={0}
              max={503}
              disabled={config.accessMode !== 'root'}
              value={config.pciLock.pci}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val)) {
                  onUpdatePciLock({ pci: Math.max(0, Math.min(503, val)) });
                }
              }}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 disabled:opacity-50"
            />
          </div>

          <div>
            <label
              htmlFor="arfcn-number-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              EARFCN / NR-ARFCN
            </label>
            <input
              id="arfcn-number-input"
              type="number"
              min={0}
              max={999999}
              disabled={config.accessMode !== 'root'}
              value={config.pciLock.arfcn}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val)) {
                  onUpdatePciLock({ arfcn: Math.max(0, val) });
                }
              }}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 disabled:opacity-50"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
