import { useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import { ALL_BANDS, BAND_MAP } from '../data/bands';
import type {
  CAThroughputResult,
  LockConfiguration,
  MimoMode,
  ModulationScheme,
  NetworkMode,
} from '../types/rf';

interface CABuilderViewProps {
  config: LockConfiguration;
  caStats: CAThroughputResult;
  onChangeNetworkMode: (mode: NetworkMode) => void;
  onChangeMimo: (mimo: MimoMode) => void;
  onChangeModulation: (mod: ModulationScheme) => void;
  onSetPcc: (bandId: string, bandwidthMHz: number) => void;
  onAddScc: (bandId: string, bandwidthMHz: number) => void;
  onUpdateScc: (index: number, bandId: string, bandwidthMHz: number) => void;
  onRemoveScc: (index: number) => void;
  onSaveCustomPreset: (name: string, operator: string) => void;
}

const NETWORK_MODES: Array<{ value: NetworkMode; label: string; desc: string }> = [
  { value: 'AUTO_4G_5G', label: 'Auto 4G/5G', desc: 'Adaptif 4G LTE-A & 5G' },
  { value: 'LTE_ONLY', label: '4G LTE Only', desc: 'Kunci murni 4G CA' },
  { value: 'NR_NSA', label: '5G NSA (EN-DC)', desc: 'Anchor 4G + Carrier 5G' },
  { value: 'NR_SA', label: '5G SA Murni', desc: 'Standalone 5G NR-CA' },
];

export function CABuilderView({
  config,
  caStats,
  onChangeNetworkMode,
  onChangeMimo,
  onChangeModulation,
  onSetPcc,
  onAddScc,
  onUpdateScc,
  onRemoveScc,
  onSaveCustomPreset,
}: CABuilderViewProps) {
  const [presetName, setPresetName] = useState('');
  const [presetOperator, setPresetOperator] = useState('Telkomsel');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const lockedBandIds = [...config.locked4GBands, ...config.locked5GBands];
  const availableBands = ALL_BANDS.filter((b) => lockedBandIds.includes(b.id));
  const usedBandIds = new Set<string>([
    ...(config.pccBandId ? [config.pccBandId] : []),
    ...config.sccSlots.map((s) => s.bandId),
  ]);
  const unusedLockedBands = availableBands.filter((b) => !usedBandIds.has(b.id));

  const pccSpec = config.pccBandId ? BAND_MAP[config.pccBandId] : null;

  const activeSlotsForBar = [
    ...(config.pccBandId
      ? [{ role: 'PCC', bandId: config.pccBandId, bw: config.pccBandwidthMHz }]
      : []),
    ...config.sccSlots.map((s, i) => ({
      role: `SCC${i + 1}`,
      bandId: s.bandId,
      bw: s.bandwidthMHz,
    })),
  ];
  const totalBarBw = activeSlotsForBar.reduce((acc, s) => acc + s.bw, 0);

  const handleSavePresetSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = presetName.trim();
    if (!trimmedName) {
      setFormError('Nama profil wajib diisi sebelum menyimpan preset.');
      setFormSuccess(null);
      return;
    }
    if (lockedBandIds.length === 0) {
      setFormError('Pilih minimal 1 band 4G atau 5G terlebih dahulu.');
      setFormSuccess(null);
      return;
    }
    onSaveCustomPreset(trimmedName, presetOperator.trim() || 'Kustom');
    setPresetName('');
    setFormError(null);
    setFormSuccess(`Preset "${trimmedName}" berhasil disimpan ke daftar profil.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="pb-5 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Pengatur Kombo Carrier Aggregation (CA)
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          Susun Primary Carrier (PCC) dan Secondary Carrier (SCC) 4G/5G untuk memaksimalkan lebar pita.
        </p>
      </section>

      {/* Network Mode & RF Layer Settings */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Mode Jaringan Utama
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {NETWORK_MODES.map((m) => {
              const active = config.networkMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onChangeNetworkMode(m.value)}
                  aria-pressed={active}
                  className={`min-h-[60px] p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600/8 dark:bg-blue-500/15 border-blue-600 dark:border-blue-400'
                      : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                    {m.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {m.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Konfigurasi Antena MIMO
            </span>
            <div
              role="group"
              aria-label="Konfigurasi MIMO"
              className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              {(['2x2', '4x4'] as MimoMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeMimo(mode)}
                  aria-pressed={config.mimo === mode}
                  className={`min-h-[36px] px-4 py-1.5 text-xs font-mono font-semibold rounded-lg transition-colors cursor-pointer ${
                    config.mimo === mode
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {mode} MIMO
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Skema Modulasi Downlink
            </span>
            <div
              role="group"
              aria-label="Skema Modulasi"
              className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              {(['64QAM', '256QAM'] as ModulationScheme[]).map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => onChangeModulation(mod)}
                  aria-pressed={config.modulation === mod}
                  className={`min-h-[36px] px-4 py-1.5 text-xs font-mono font-semibold rounded-lg transition-colors cursor-pointer ${
                    config.modulation === mod
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {mod}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column CA Builder & Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: PCC & SCC Slots */}
        <section className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Susunan Carrier (PCC + SCC)
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Maks 5CC (1 PCC + 4 SCC)
            </span>
          </div>

          {/* Primary Carrier (PCC) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Primary Carrier (PCC — Anchor Utama)
              </span>
              {pccSpec && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {pccSpec.freqMHz} MHz · {pccSpec.duplex}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pcc-band-select"
                  className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
                >
                  Band PCC
                </label>
                <select
                  id="pcc-band-select"
                  value={config.pccBandId ?? ''}
                  onChange={(e) => {
                    const nextBand = BAND_MAP[e.target.value];
                    if (nextBand) {
                      onSetPcc(nextBand.id, nextBand.defaultBandwidth);
                    }
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono text-slate-900 dark:text-slate-100"
                >
                  {availableBands.length === 0 && (
                    <option value="">Tidak ada band terkunci</option>
                  )}
                  {availableBands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.id} — {b.generation} ({b.freqMHz} MHz)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pcc-bw-select"
                  className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
                >
                  Lebar Pita (Bandwidth)
                </label>
                <select
                  id="pcc-bw-select"
                  disabled={!pccSpec}
                  value={config.pccBandwidthMHz}
                  onChange={(e) => {
                    if (config.pccBandId) {
                      onSetPcc(config.pccBandId, Number(e.target.value));
                    }
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono text-slate-900 dark:text-slate-100 disabled:opacity-50"
                >
                  {(pccSpec?.bandwidthOptions ?? [10, 15, 20]).map((bw) => (
                    <option key={bw} value={bw}>
                      {bw} MHz
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Secondary Carriers (SCC) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Secondary Carriers ({config.sccSlots.length}/4)
              </span>
              <button
                type="button"
                disabled={config.sccSlots.length >= 4 || unusedLockedBands.length === 0}
                onClick={() => {
                  const candidate = unusedLockedBands[0];
                  if (candidate) {
                    onAddScc(candidate.id, candidate.defaultBandwidth);
                  }
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah SCC</span>
              </button>
            </div>

            {config.sccSlots.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                Mode Single Carrier aktif. Klik &ldquo;Tambah SCC&rdquo; untuk menggabungkan band CA (2CA–5CA / EN-DC).
              </p>
            ) : (
              config.sccSlots.map((slot, index) => {
                const spec = BAND_MAP[slot.bandId];
                const optionsForSlot = availableBands.filter(
                  (b) => b.id === slot.bandId || !usedBandIds.has(b.id)
                );
                return (
                  <div
                    key={`scc-${index}-${slot.bandId}`}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end gap-3"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor={`scc-band-${index}`}
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        SCC{index + 1} Band
                      </label>
                      <select
                        id={`scc-band-${index}`}
                        value={slot.bandId}
                        onChange={(e) => {
                          const next = BAND_MAP[e.target.value];
                          if (next) {
                            onUpdateScc(index, next.id, next.defaultBandwidth);
                          }
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                      >
                        {optionsForSlot.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.id} — {b.generation} ({b.freqMHz} MHz)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="w-full sm:w-32">
                      <label
                        htmlFor={`scc-bw-${index}`}
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        Bandwidth
                      </label>
                      <select
                        id={`scc-bw-${index}`}
                        value={slot.bandwidthMHz}
                        onChange={(e) => onUpdateScc(index, slot.bandId, Number(e.target.value))}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                      >
                        {(spec?.bandwidthOptions ?? [10, 15, 20]).map((bw) => (
                          <option key={bw} value={bw}>
                            {bw} MHz
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveScc(index)}
                      aria-label={`Hapus SCC${index + 1} (${slot.bandId})`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right: CA Validation, Spectrum Bar & Save Preset */}
        <div className="lg:col-span-5 space-y-6">
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Kalkulasi Agregasi Spektrum
              </h2>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  caStats.isValid
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {caStats.isValid ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Kombo Valid</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Perlu Penyesuaian</span>
                  </>
                )}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Notasi CA Aktif</div>
              <div className="mt-1 text-lg font-mono font-bold text-blue-700 dark:text-blue-400">
                {caStats.caNotation}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Total BW
                  </div>
                  <div className="text-base font-bold text-slate-900 dark:text-slate-50">
                    {caStats.totalBandwidthMHz} MHz
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Peak DL
                  </div>
                  <div className="text-base font-bold text-slate-900 dark:text-slate-50">
                    {caStats.peakDlMbps} Mbps
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Peak UL
                  </div>
                  <div className="text-base font-bold text-slate-900 dark:text-slate-50">
                    {caStats.peakUlMbps} Mbps
                  </div>
                </div>
              </div>
            </div>

            {/* Proportional Spectrum Allocation Bar */}
            {totalBarBw > 0 && (
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>Distribusi Lebar Pita Carrier</span>
                  <span className="font-mono tabular-nums">
                    4G {caStats.lteBandwidthMHz} MHz · 5G {caStats.nrBandwidthMHz} MHz
                  </span>
                </div>
                <div className="h-7 w-full rounded-lg overflow-hidden flex border border-slate-200 dark:border-slate-800">
                  {activeSlotsForBar.map((slot, idx) => {
                    const is5g = BAND_MAP[slot.bandId]?.generation === '5G';
                    const widthPct = (slot.bw / totalBarBw) * 100;
                    const bgClass = is5g
                      ? idx % 2 === 0
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-700 text-white'
                      : idx === 0
                        ? 'bg-blue-600 text-white'
                        : idx === 1
                          ? 'bg-blue-500 text-white'
                          : 'bg-slate-700 text-white';
                    return (
                      <div
                        key={`${slot.role}-${slot.bandId}`}
                        style={{ width: `${widthPct}%` }}
                        className={`${bgClass} flex items-center justify-center text-[11px] font-mono font-semibold truncate px-1 border-r border-white/20 last:border-r-0`}
                        title={`${slot.role}: ${slot.bandId} (${slot.bw} MHz)`}
                      >
                        {slot.bandId}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Compatibility Warnings */}
            {caStats.warnings.length > 0 && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-1.5"
              >
                {caStats.warnings.map((w) => (
                  <p key={w} className="text-xs text-amber-900 dark:text-amber-200">
                    {w}
                  </p>
                ))}
              </div>
            )}
          </section>

          {/* Save Custom Preset Form */}
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50 mb-1">
              Simpan Kombo sebagai Preset
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Simpan susunan band 4G/5G dan CA ini agar bisa dipakai ulang satu ketukan.
            </p>

            <form onSubmit={handleSavePresetSubmit} className="space-y-3" noValidate>
              <div>
                <label
                  htmlFor="preset-name-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nama Preset
                </label>
                <input
                  id="preset-name-input"
                  type="text"
                  value={presetName}
                  onChange={(e) => {
                    setPresetName(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Contoh: Rumah Telkomsel 3CA Malam"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="preset-operator-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Operator
                </label>
                <input
                  id="preset-operator-input"
                  type="text"
                  value={presetOperator}
                  onChange={(e) => setPresetOperator(e.target.value)}
                  placeholder="Telkomsel / Indosat / XL / Smartfren"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>

              {formError && (
                <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  {formError}
                </p>
              )}

              {formSuccess && (
                <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {formSuccess}
                </p>
              )}

              <button
                type="submit"
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan Preset</span>
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
