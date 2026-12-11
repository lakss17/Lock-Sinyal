import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Phone, Play, ShieldCheck } from 'lucide-react';
import { ANDROID_DIAL_SHORTCUTS } from '../data/bands';
import type { AccessMode, ChipsetVendor, LockConfiguration } from '../types/rf';
import {
  calculateBandBitmask,
  generateAndroidCommands,
  generateShellScript,
  getBandNumbersFromIds,
} from '../utils/rfEngine';
import { PWAInstallButton } from './PWAInstallButton';

interface ExecutionViewProps {
  config: LockConfiguration;
  isNativeApk: boolean;
  nativeHasRoot: boolean | null;
  isRunningRootCmd: boolean;
  rootExecOutput: string | null;
  onChangeAccessMode: (mode: AccessMode) => void;
  onChangeChipset: (chipset: ChipsetVendor) => void;
  onChangeSimSlot: (slot: 1 | 2) => void;
  onOpenHiddenMenu: (target: 'radioInfo' | 'samsungBand' | 'mtkBand') => void;
  onExecuteRootCommands: () => void;
}

const CHIPSETS: Array<{ value: ChipsetVendor; label: string; desc: string }> = [
  { value: 'qualcomm', label: 'Qualcomm Snapdragon', desc: 'Diag / AT+QNWPREFCFG / NV' },
  { value: 'mediatek', label: 'MediaTek Dimensity / Helio', desc: 'MTK EngineerMode / AT+EPBUM' },
  { value: 'samsung', label: 'Samsung Exynos / One UI', desc: 'ServiceMode *#2263# / RIL' },
];

export function ExecutionView({
  config,
  isNativeApk,
  nativeHasRoot,
  isRunningRootCmd,
  rootExecOutput,
  onChangeAccessMode,
  onChangeChipset,
  onChangeSimSlot,
  onOpenHiddenMenu,
  onExecuteRootCommands,
}: ExecutionViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const commands = generateAndroidCommands(config);
  const lteMask = calculateBandBitmask(getBandNumbersFromIds(config.locked4GBands));
  const nrMask = calculateBandBitmask(getBandNumbersFromIds(config.locked5GBands));

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const handleDownloadScript = () => {
    const script = generateShellScript(config);
    const blob = new Blob([script], { type: 'text/x-shellscript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sinyallock-${config.accessMode}-${config.chipset}-sim${config.simSlot}.sh`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Eksekusi Perangkat Android
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Buka menu rahasia lock band langsung di HP Android, jalankan perintah Root (su), atau salin skrip Shizuku/ADB.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadScript}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Unduh Skrip (.sh)</span>
        </button>
      </section>

      {/* Direct Android Action Launchers (Works directly in installed APK!) */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            Aksi Langsung Lock Band di HP Android
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {config.accessMode === 'root'
              ? 'Pada HP Android Root, Anda dapat menjalankan perintah lock band & mode jaringan langsung dari tombol su di bawah.'
              : 'Android Non-Root membatasi aplikasi menulis register modem secara diam-diam. Gunakan tombol di bawah untuk langsung membuka menu Band Selection / RadioInfo bawaan sistem.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenHiddenMenu('radioInfo')}
            className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 text-left hover:bg-blue-100/70 dark:hover:bg-blue-950/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-blue-800 dark:text-blue-300">
              <span>RadioInfo (*#*#4636#*#*)</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </div>
            <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
              Force LTE Only / NR Only (Semua HP)
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenHiddenMenu('samsungBand')}
            className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span>Band Samsung (*#2263#)</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Pilih per-band LTE/5G One UI
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenHiddenMenu('mtkBand')}
            className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span>MTK EngineerMode</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              BandMode MediaTek Dimensity/Helio
            </div>
          </button>
        </div>

        {/* Direct Root su Runner */}
        {config.accessMode === 'root' && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Eksekusi Langsung via Root (su)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isNativeApk
                      ? nativeHasRoot
                        ? 'Akses Root (su) terdeteksi. Perintah akan dikirim langsung ke modem & RIL.'
                        : 'Root (su) belum terdeteksi. Pastikan Magisk/KernelSU telah mengizinkan SinyalLock.'
                      : 'Eksekusi langsung aktif otomatis saat dibuka dari APK SinyalLock di HP Android Root.'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onExecuteRootCommands}
                disabled={isRunningRootCmd}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isRunningRootCmd ? 'Menjalankan su...' : 'Jalankan Lock (Root su)'}</span>
              </button>
            </div>

            {rootExecOutput && (
              <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
                <code>{rootExecOutput}</code>
              </pre>
            )}
          </div>
        )}
      </section>

      {/* PWA Install Card (only in Web Browser, hidden inside installed Android APK) */}
      {!isNativeApk && <PWAInstallButton variant="card" />}

      {/* Target Device Configuration */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Mode Akses Perangkat
            </span>
            <div
              role="group"
              aria-label="Pilih mode eksekusi Root atau Non-Root"
              className="grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                onClick={() => onChangeAccessMode('root')}
                aria-pressed={config.accessMode === 'root'}
                className={`min-h-[48px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  config.accessMode === 'root'
                    ? 'bg-blue-600/8 dark:bg-blue-500/15 border-blue-600 dark:border-blue-400'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                  Mode Root
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Magisk · KernelSU · Termux su
                </div>
              </button>

              <button
                type="button"
                onClick={() => onChangeAccessMode('non-root')}
                aria-pressed={config.accessMode === 'non-root'}
                className={`min-h-[48px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  config.accessMode === 'non-root'
                    ? 'bg-blue-600/8 dark:bg-blue-500/15 border-blue-600 dark:border-blue-400'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                  Mode Non-Root
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Shizuku · ADB Wireless · Dialer
                </div>
              </button>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Slot Kartu SIM Target
            </span>
            <div role="group" aria-label="Pilih slot SIM" className="grid grid-cols-2 gap-2">
              {([1, 2] as const).map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => onChangeSimSlot(slot)}
                  aria-pressed={config.simSlot === slot}
                  className={`min-h-[48px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    config.simSlot === slot
                      ? 'bg-blue-600/8 dark:bg-blue-500/15 border-blue-600 dark:border-blue-400'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                    SIM {slot}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    preferred_network_mode{slot}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
            Chipset Modem HP Android
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {CHIPSETS.map((chip) => {
              const active = config.chipset === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => onChangeChipset(chip.value)}
                  aria-pressed={active}
                  className={`min-h-[56px] p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600/8 dark:bg-blue-500/15 border-blue-600 dark:border-blue-400'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                    {chip.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {chip.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Bitmask Summary */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs tabular-nums">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                LTE NV 06828 Bitmask ({config.locked4GBands.join('+') || 'Kosong'})
              </div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {lteMask.hex}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyText('lte-mask', lteMask.hex)}
              aria-label="Salin bitmask LTE hex"
              className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedId === 'lte-mask' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                5G NR NV 07408 Bitmask ({config.locked5GBands.join('+') || 'Kosong'})
              </div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {nrMask.hex}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyText('nr-mask', nrMask.hex)}
              aria-label="Salin bitmask 5G NR hex"
              className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedId === 'nr-mask' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </section>

      {/* Generated Command Blocks */}
      <section className="space-y-4" aria-label="Daftar perintah eksekusi Android">
        {commands.map((block) => (
          <div
            key={block.id}
            className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {block.title}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{block.subtitle}</p>
              </div>

              <div className="flex items-center gap-2">
                {block.dialCode && (
                  <a
                    href={`tel:${encodeURIComponent(block.dialCode)}`}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Dial {block.dialCode}</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => copyText(block.id, block.command)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === block.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Perintah</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
              <code>{block.command}</code>
            </pre>
          </div>
        ))}
      </section>

      {/* Android Secret Dial Codes Reference */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50 mb-1">
          Pintasan Dialer Rahasia Android (Non-Root)
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Gunakan kode berikut pada aplikasi Telepon bawaan Android untuk membuka menu Band Selection dan RF Monitor.
        </p>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {ANDROID_DIAL_SHORTCUTS.map((item) => (
            <div
              key={item.code}
              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {item.brand}
                </div>
                <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{item.menu}</div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-500">
                  {item.capability}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {item.code}
                </span>
                <button
                  type="button"
                  onClick={() => copyText(`dial-${item.code}`, item.code)}
                  aria-label={`Salin kode dial ${item.code}`}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copiedId === `dial-${item.code}` ? 'Tersalin' : 'Salin'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
