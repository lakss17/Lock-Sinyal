import { BAND_MAP } from '../data/bands';
import type {
  ActiveCarrierTelemetry,
  BandBitmaskResult,
  CAThroughputResult,
  CommandBlock,
  LockConfiguration,
  NeighborCell,
  NetworkMode,
  SignalClassification,
  SignalPoint,
  TelemetryFrame,
} from '../types/rf';

/**
 * Calculate 3GPP NV Band Bitmask using BigInt (bit position = bandNumber - 1).
 * Works cleanly for LTE (B1..B66) and 5G NR (n1..n258) without 32-bit overflow.
 */
export function calculateBandBitmask(bandNumbers: number[]): BandBitmaskResult {
  const uniqueValid = Array.from(
    new Set(bandNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= 258))
  ).sort((a, b) => a - b);

  let mask = 0n;
  for (const num of uniqueValid) {
    mask |= 1n << BigInt(num - 1);
  }

  const hexBody = mask.toString(16).toUpperCase().padStart(16, '0');
  const lowMask = mask & 0xffffffffn;
  const highMask = (mask >> 32n) & 0xffffffffn;

  return {
    hex: `0x${hexBody}`,
    decimal: mask.toString(10),
    nvLowHex: `0x${lowMask.toString(16).toUpperCase().padStart(8, '0')}`,
    nvHighHex: `0x${highMask.toString(16).toUpperCase().padStart(8, '0')}`,
    count: uniqueValid.length,
  };
}

/**
 * Helper to extract band numbers from band IDs like ['B1', 'B3', 'B40'] or ['n40', 'n78']
 */
export function getBandNumbersFromIds(bandIds: string[]): number[] {
  return bandIds
    .map((id) => BAND_MAP[id]?.number)
    .filter((n): n is number => typeof n === 'number');
}

/**
 * Compute Carrier Aggregation notation, total bandwidth, validation warnings,
 * and estimated peak DL/UL throughput based on 3GPP spectral efficiency formulas.
 */
export function calculateCAThroughput(config: LockConfiguration): CAThroughputResult {
  const warnings: string[] = [];
  const activeSlots: Array<{ bandId: string; bandwidthMHz: number }> = [];

  if (config.pccBandId && BAND_MAP[config.pccBandId]) {
    activeSlots.push({
      bandId: config.pccBandId,
      bandwidthMHz: config.pccBandwidthMHz,
    });
  }

  for (const scc of config.sccSlots) {
    if (BAND_MAP[scc.bandId] && !activeSlots.some((s) => s.bandId === scc.bandId)) {
      activeSlots.push(scc);
    }
  }

  if (activeSlots.length === 0) {
    warnings.push('Belum ada Primary Carrier (PCC) aktif. Pilih minimal 1 band.');
  }

  const lteSlots = activeSlots.filter((s) => BAND_MAP[s.bandId]?.generation === '4G');
  const nrSlots = activeSlots.filter((s) => BAND_MAP[s.bandId]?.generation === '5G');

  if (config.networkMode === 'NR_NSA') {
    if (lteSlots.length === 0) {
      warnings.push('Mode 5G NSA (EN-DC) membutuhkan minimal 1 band anchor 4G LTE sebagai PCC.');
    }
    if (nrSlots.length === 0) {
      warnings.push('Mode 5G NSA (EN-DC) membutuhkan minimal 1 band 5G NR (misal n40 atau n3).');
    }
    if (config.pccBandId && BAND_MAP[config.pccBandId]?.generation !== '4G') {
      warnings.push('Pada mode 5G NSA, Primary Carrier (PCC) wajib menggunakan band 4G LTE.');
    }
  } else if (config.networkMode === 'NR_SA') {
    if (nrSlots.length === 0) {
      warnings.push('Mode 5G SA membutuhkan minimal 1 band 5G NR aktif.');
    }
    if (lteSlots.length > 0) {
      warnings.push('Mode 5G SA murni tidak menggabungkan carrier 4G LTE.');
    }
  } else if (config.networkMode === 'LTE_ONLY') {
    if (lteSlots.length === 0) {
      warnings.push('Mode 4G LTE Only membutuhkan minimal 1 band 4G LTE aktif.');
    }
    if (nrSlots.length > 0) {
      warnings.push('Carrier 5G NR tidak aktif saat mode terkunci pada 4G LTE Only.');
    }
  }

  // Filter effective slots for throughput according to network mode
  const effectiveSlots = activeSlots.filter((slot) => {
    const gen = BAND_MAP[slot.bandId]?.generation;
    if (config.networkMode === 'LTE_ONLY') return gen === '4G';
    if (config.networkMode === 'NR_SA') return gen === '5G';
    return true;
  });

  const mimoFactor = config.mimo === '4x4' ? 1.85 : 1.0;
  const modFactor = config.modulation === '256QAM' ? 1.33 : 1.0;

  let lteBandwidthMHz = 0;
  let nrBandwidthMHz = 0;
  let peakDlMbps = 0;
  let peakUlMbps = 0;

  for (const slot of effectiveSlots) {
    const spec = BAND_MAP[slot.bandId];
    if (!spec) continue;
    const duplexDlRatio = spec.duplex === 'TDD' ? 0.72 : 1.0;
    const duplexUlRatio = spec.duplex === 'TDD' ? 0.25 : 0.45;

    if (spec.generation === '4G') {
      lteBandwidthMHz += slot.bandwidthMHz;
      // ~7.5 Mbps per MHz baseline (2x2 64QAM FDD)
      peakDlMbps += slot.bandwidthMHz * 7.5 * mimoFactor * modFactor * duplexDlRatio;
      peakUlMbps += slot.bandwidthMHz * 2.5 * modFactor * duplexUlRatio;
    } else {
      nrBandwidthMHz += slot.bandwidthMHz;
      // 5G NR higher spectral efficiency (~11.8 Mbps per MHz baseline 2x2 64QAM)
      peakDlMbps += slot.bandwidthMHz * 11.8 * mimoFactor * modFactor * duplexDlRatio;
      peakUlMbps += slot.bandwidthMHz * 3.6 * modFactor * duplexUlRatio;
    }
  }

  const totalBandwidthMHz = lteBandwidthMHz + nrBandwidthMHz;
  const bandLabels = effectiveSlots.map((s) => s.bandId).join('+');
  let caNotation = 'Tidak Ada Carrier';

  if (effectiveSlots.length > 0) {
    const hasLte = lteBandwidthMHz > 0;
    const hasNr = nrBandwidthMHz > 0;
    if (hasLte && hasNr) {
      caNotation = `EN-DC ${effectiveSlots.length}CC (${bandLabels})`;
    } else if (hasNr) {
      caNotation = effectiveSlots.length > 1 ? `NR-CA ${effectiveSlots.length}CC (${bandLabels})` : `5G NR (${bandLabels})`;
    } else {
      caNotation = effectiveSlots.length > 1 ? `${effectiveSlots.length}CA (${bandLabels})` : `4G LTE (${bandLabels})`;
    }
  }

  return {
    caNotation,
    totalBandwidthMHz,
    lteBandwidthMHz,
    nrBandwidthMHz,
    peakDlMbps: Math.round(peakDlMbps),
    peakUlMbps: Math.round(peakUlMbps),
    carrierCount: effectiveSlots.length,
    isValid: warnings.length === 0 && effectiveSlots.length > 0,
    warnings,
  };
}

/**
 * Standard 3GPP signal quality classification for RSRP, RSRQ, and SINR.
 */
export function classifySignalMetric(
  metric: 'rsrp' | 'rsrq' | 'sinr',
  value: number
): SignalClassification {
  if (metric === 'rsrp') {
    const percent = Math.max(0, Math.min(100, Math.round(((value + 130) / 70) * 100)));
    if (value >= -80) return { label: 'Sangat Baik', level: 'excellent', percent };
    if (value >= -95) return { label: 'Baik', level: 'good', percent };
    if (value >= -108) return { label: 'Cukup', level: 'fair', percent };
    return { label: 'Lemah', level: 'poor', percent };
  }

  if (metric === 'rsrq') {
    const percent = Math.max(0, Math.min(100, Math.round(((value + 20) / 17) * 100)));
    if (value >= -10) return { label: 'Sangat Baik', level: 'excellent', percent };
    if (value >= -14) return { label: 'Baik', level: 'good', percent };
    if (value >= -17) return { label: 'Cukup', level: 'fair', percent };
    return { label: 'Lemah', level: 'poor', percent };
  }

  // SINR (-10 to +30 dB)
  const percent = Math.max(0, Math.min(100, Math.round(((value + 10) / 40) * 100)));
  if (value >= 20) return { label: 'Sangat Baik', level: 'excellent', percent };
  if (value >= 12) return { label: 'Baik', level: 'good', percent };
  if (value >= 4) return { label: 'Cukup', level: 'fair', percent };
  return { label: 'Lemah', level: 'poor', percent };
}

/**
 * Deterministic pseudo-random helper for reproducible RF jitter.
 */
function seededJitter(seed: number, amplitude: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return (frac * 2 - 1) * amplitude;
}

export function inferOperatorFromBands(locked4G: string[], locked5G: string[]): {
  name: string;
  plmn: string;
} {
  const all = new Set([...locked4G, ...locked5G]);
  if (all.has('B5') && all.has('B40') && !all.has('B3')) {
    return { name: 'Smartfren 4G', plmn: '510-09' };
  }
  if (all.has('B40') || all.has('n40')) {
    return { name: 'Telkomsel', plmn: '510-10' };
  }
  if (all.has('n3')) {
    return { name: 'Indosat Ooredoo Hutchison', plmn: '510-01' };
  }
  if (all.has('n1') || (all.has('B8') && all.has('B3'))) {
    return { name: 'XL Axiata', plmn: '510-11' };
  }
  return { name: 'Telkomsel', plmn: '510-10' };
}

/**
 * Generate a calibrated RF telemetry snapshot reflecting locked bands, CA slots,
 * MIMO/modulation, and PCI lock.
 */
export function generateTelemetryFrame(
  config: LockConfiguration,
  tick: number,
  nowMs: number = Date.now()
): TelemetryFrame {
  const caStats = calculateCAThroughput(config);
  const operator = inferOperatorFromBands(config.locked4GBands, config.locked5GBands);

  const effectiveSlots: Array<{
    role: ActiveCarrierTelemetry['role'];
    bandId: string;
    bandwidthMHz: number;
  }> = [];

  const candidateSlots: Array<{ bandId: string; bandwidthMHz: number }> = [];
  if (config.pccBandId && BAND_MAP[config.pccBandId]) {
    candidateSlots.push({ bandId: config.pccBandId, bandwidthMHz: config.pccBandwidthMHz });
  }
  for (const s of config.sccSlots) {
    if (BAND_MAP[s.bandId] && !candidateSlots.some((c) => c.bandId === s.bandId)) {
      candidateSlots.push(s);
    }
  }

  // Fallback if user cleared CA slots but has locked bands
  if (candidateSlots.length === 0) {
    const fallbackIds =
      config.networkMode === 'NR_SA'
        ? config.locked5GBands
        : config.networkMode === 'LTE_ONLY'
          ? config.locked4GBands
          : [...config.locked4GBands, ...config.locked5GBands];
    for (const id of fallbackIds.slice(0, 4)) {
      const spec = BAND_MAP[id];
      if (spec) candidateSlots.push({ bandId: id, bandwidthMHz: spec.defaultBandwidth });
    }
  }

  const roles: ActiveCarrierTelemetry['role'][] = ['PCC', 'SCC1', 'SCC2', 'SCC3', 'SCC4'];
  let roleIdx = 0;
  for (const slot of candidateSlots) {
    const spec = BAND_MAP[slot.bandId];
    if (!spec) continue;
    if (config.networkMode === 'LTE_ONLY' && spec.generation !== '4G') continue;
    if (config.networkMode === 'NR_SA' && spec.generation !== '5G') continue;
    if (roleIdx >= roles.length) break;
    effectiveSlots.push({
      role: roles[roleIdx],
      bandId: slot.bandId,
      bandwidthMHz: slot.bandwidthMHz,
    });
    roleIdx++;
  }

  const pciStabilityBonus = config.accessMode === 'root' && config.pciLock.enabled ? 3.5 : 0;

  const carriers: ActiveCarrierTelemetry[] = effectiveSlots.map((slot, idx) => {
    const spec = BAND_MAP[slot.bandId];
    const baseRsrp = -86 + spec.penetrationBiasDb + pciStabilityBonus - idx * 2;
    const jitter = seededJitter(tick + idx * 17 + spec.number, 2.4);
    const rsrp = Math.round(Math.max(-124, Math.min(-62, baseRsrp + jitter)));
    const rsrq = Number(
      Math.max(-19, Math.min(-4, -9.5 + (rsrp + 90) * 0.14 + seededJitter(tick * 2 + idx, 1.1))).toFixed(1)
    );
    const sinr = Number(
      Math.max(
        -4,
        Math.min(28, 16.5 + (rsrp + 88) * 0.35 + pciStabilityBonus * 0.6 + seededJitter(tick * 3 + idx, 1.9))
      ).toFixed(1)
    );

    const lockedPci =
      idx === 0 && config.accessMode === 'root' && config.pciLock.enabled
        ? config.pciLock.pci
        : ((112 + spec.number * 7 + idx * 31) % 500) + 1;

    const lockedArfcn =
      idx === 0 && config.accessMode === 'root' && config.pciLock.enabled
        ? config.pciLock.arfcn
        : spec.defaultArfcn;

    return {
      role: slot.role,
      bandId: slot.bandId,
      generation: spec.generation,
      duplex: spec.duplex,
      freqMHz: spec.freqMHz,
      arfcn: lockedArfcn,
      pci: lockedPci,
      bandwidthMHz: slot.bandwidthMHz,
      rsrp,
      rsrq,
      sinr,
      mimo: config.mimo,
      modulation: sinr >= 13 ? config.modulation : '64QAM',
    };
  });

  const primary = carriers[0];
  const rsrp = primary ? primary.rsrp : -118;
  const rsrq = primary ? primary.rsrq : -16.5;
  const sinr = primary ? primary.sinr : 1.0;
  const rssi = Math.round(rsrp + 24);
  const cqi = Math.max(1, Math.min(15, Math.round(6 + sinr * 0.38)));
  const timingAdvance = Math.max(1, Math.min(48, Math.round(4 + Math.abs(rsrp + 75) * 0.25)));

  // Realized throughput scales from peak CA throughput based on SINR quality
  const efficiencyRatio = Math.max(0.18, Math.min(0.86, 0.32 + (sinr + 5) * 0.021));
  const estDlMbps = Number((caStats.peakDlMbps * efficiencyRatio).toFixed(1));
  const estUlMbps = Number((caStats.peakUlMbps * Math.min(0.82, efficiencyRatio + 0.05)).toFixed(1));

  const date = new Date(nowMs);
  const timestamp = [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0'),
  ].join(':');

  const point: SignalPoint = {
    timestamp,
    epochMs: nowMs,
    rsrp,
    rsrq,
    sinr,
    rssi,
    cqi,
    timingAdvance,
    estDlMbps,
    estUlMbps,
    caLabel: caStats.caNotation,
    pccBand: primary ? primary.bandId : '-',
    activeBands: carriers.map((c) => c.bandId),
  };

  // Neighbor cells around primary/locked bands
  const neighborCandidates = [
    { bandId: primary?.bandId ?? 'B3', pciOffset: 14, rsrpDelta: -5, dist: 340 },
    { bandId: 'B1', pciOffset: 47, rsrpDelta: -8, dist: 510 },
    { bandId: 'B40', pciOffset: 82, rsrpDelta: -11, dist: 620 },
    { bandId: 'B8', pciOffset: 109, rsrpDelta: -3, dist: 790 },
    { bandId: 'n40', pciOffset: 163, rsrpDelta: -9, dist: 460 },
  ];

  const neighbors: NeighborCell[] = neighborCandidates.map((n, i) => {
    const spec = BAND_MAP[n.bandId] ?? BAND_MAP['B3'];
    const nPci = ((140 + spec.number * 5 + n.pciOffset) % 499) + 1;
    const nRsrp = Math.round(
      Math.max(-124, Math.min(-68, rsrp + n.rsrpDelta + seededJitter(tick + i * 9, 2.0)))
    );
    const nRsrq = Number(Math.max(-19, Math.min(-6, rsrq - 1.5 - i * 0.4)).toFixed(1));
    return {
      pci: nPci,
      bandId: spec.id,
      generation: spec.generation,
      arfcn: spec.defaultArfcn + (i + 1) * 25,
      rsrp: nRsrp,
      rsrq: nRsrq,
      distanceMeters: n.dist,
    };
  });

  const enodebId = 412800 + (primary ? BAND_MAP[primary.bandId].number * 13 : 0);

  return {
    point,
    carriers,
    neighbors,
    servingCellId: `${enodebId}-${primary ? (primary.pci % 3) + 1 : 1}`,
    enodebId,
    tac: 31402,
    operatorName: operator.name,
    plmn: operator.plmn,
  };
}

/**
 * Map NetworkMode to Android TelephonyManager / preferred_network_mode integer code.
 */
export function getAndroidNetworkModeCode(mode: NetworkMode): {
  code: number;
  label: string;
  atMode: string;
} {
  switch (mode) {
    case 'LTE_ONLY':
      return { code: 11, label: 'LTE Only (4G Saja)', atMode: 'LTE' };
    case 'NR_SA':
      return { code: 23, label: 'NR Only (5G SA Murni)', atMode: 'NR5G' };
    case 'NR_NSA':
      return { code: 26, label: 'NR/LTE (5G NSA + 4G CA)', atMode: 'LTE:NR5G' };
    case 'AUTO_4G_5G':
    default:
      return { code: 33, label: 'NR/LTE/WCDMA Auto', atMode: 'AUTO' };
  }
}

/**
 * Generate real Android execution commands for Root (Magisk/KernelSU/AT/NV)
 * or Non-Root (ADB/Shizuku/Hidden Activity/Dialer Codes).
 */
export function generateAndroidCommands(config: LockConfiguration): CommandBlock[] {
  const lteNums = getBandNumbersFromIds(config.locked4GBands);
  const nrNums = getBandNumbersFromIds(config.locked5GBands);
  const lteMask = calculateBandBitmask(lteNums);
  const nrMask = calculateBandBitmask(nrNums);
  const netCode = getAndroidNetworkModeCode(config.networkMode);
  const simIdx = config.simSlot - 1;
  const lteColonList = lteNums.length > 0 ? lteNums.join(':') : '1:3:8:40';
  const nrColonList = nrNums.length > 0 ? nrNums.join(':') : '3:40';

  if (config.accessMode === 'root') {
    const blocks: CommandBlock[] = [];

    if (config.chipset === 'qualcomm') {
      blocks.push({
        id: 'qc-at-band',
        title: 'Kunci Band Qualcomm via Modem Diag / AT Command',
        subtitle: `NV 06828 (LTE): ${lteMask.hex} · NV 07408 (5G NR): ${nrMask.hex}`,
        requiresRoot: true,
        command: [
          `# Terapkan mode jaringan & lock band Qualcomm (SIM ${config.simSlot})`,
          `su -c "settings put global preferred_network_mode${config.simSlot} ${netCode.code}"`,
          `su -c "echo -e 'AT+QNWPREFCFG=\\"mode_pref\\",${netCode.atMode}\\r' > /dev/smd11"`,
          lteNums.length > 0
            ? `su -c "echo -e 'AT+QNWPREFCFG=\\"lte_band\\",${lteColonList}\\r' > /dev/smd11"`
            : `# Tidak ada band 4G LTE yang dipilih`,
          nrNums.length > 0
            ? `su -c "echo -e 'AT+QNWPREFCFG=\\"nr5g_band\\",${nrColonList}\\r' > /dev/smd11"`
            : `# Tidak ada band 5G NR yang dipilih`,
          `# Bitmask NV 06828 (LTE): ${lteMask.hex} (Dec: ${lteMask.decimal})`,
          `# Bitmask NV 07408 (NR5G): ${nrMask.hex} (Dec: ${nrMask.decimal})`,
        ].join('\n'),
      });
    } else if (config.chipset === 'mediatek') {
      blocks.push({
        id: 'mtk-at-band',
        title: 'Kunci Band MediaTek (Dimensity / Helio) via RIL & AT',
        subtitle: `SIM Slot ${config.simSlot} · LTE Bitmask ${lteMask.nvLowHex} / ${lteMask.nvHighHex}`,
        requiresRoot: true,
        command: [
          `# Kunci Band MediaTek menggunakan AT+EPBUM / EngineerMode (Root)`,
          `su -c "settings put global preferred_network_mode${config.simSlot} ${netCode.code}"`,
          `su -c "am start -n com.mediatek.engineermode/.bandselect.BandSelect"`,
          `# AT Command langsung ke MD1 (SIM ${config.simSlot})`,
          `su -c "echo -e 'AT+EPBUM=2,2,${lteMask.nvLowHex},${lteMask.nvHighHex}\\r' > /dev/radio/pttycmd1"`,
          nrNums.length > 0
            ? `su -c "echo -e 'AT+EPBUM=2,3,${nrMask.nvLowHex},${nrMask.nvHighHex}\\r' > /dev/radio/pttycmd1"`
            : `# 5G NR dinonaktifkan sesuai pilihan band`,
        ].join('\n'),
      });
    } else {
      blocks.push({
        id: 'samsung-root-band',
        title: 'Kunci Band Samsung Exynos / Snapdragon via ServiceMode Root',
        subtitle: `Buka langsung menu hidden BandSelection tanpa dialer`,
        requiresRoot: true,
        command: [
          `# Buka hidden Band Selection Samsung & setel mode jaringan`,
          `su -c "settings put global preferred_network_mode${config.simSlot} ${netCode.code}"`,
          `su -c "am start -n com.samsung.android.app.telephonyui/.hiddennetworksetting.MainActivity"`,
          `su -c "am broadcast -a com.samsung.android.action.SECRET_CODE -d android_secret_code://2263"`,
          `# Target Band 4G: ${config.locked4GBands.join(', ') || 'None'} | 5G: ${config.locked5GBands.join(', ') || 'None'}`,
        ].join('\n'),
      });
    }

    if (config.pciLock.enabled) {
      blocks.push({
        id: 'root-pci-lock',
        title: 'Kunci PCI & EARFCN Tower BTS (Cell Lock)',
        subtitle: `Band ${config.pciLock.bandId} · PCI ${config.pciLock.pci} · ARFCN ${config.pciLock.arfcn}`,
        requiresRoot: true,
        command: [
          `# Lock sel BTS spesifik (hanya tersedia di Mode Root)`,
          `su -c "echo -e 'AT+QNWLOCK=\\"common/4g\\",1,${config.pciLock.arfcn},${config.pciLock.pci}\\r' > /dev/smd11"`,
          `# Untuk melepas lock PCI jalankan: AT+QNWLOCK="common/4g",0`,
        ].join('\n'),
      });
    }

    blocks.push({
      id: 'root-ca-refresh',
      title: 'Terapkan Ulang Radio Modem & Aktifkan CA Aggregation',
      subtitle: `Restart antarmuka RIL SIM ${config.simSlot} tanpa reboot HP`,
      requiresRoot: true,
      command: [
        `# Aktifkan Airplane Mode singkat agar modem membaca bitmask band baru`,
        `su -c "cmd connectivity airplane-mode enable && sleep 2 && cmd connectivity airplane-mode disable"`,
        `# Verifikasi status CA & band aktif lewat dumpsys telephony`,
        `su -c "dumpsys telephony.registry | grep -E 'mServiceState|mSignalStrength|CellIdentity'"`,
      ].join('\n'),
    });

    return blocks;
  }

  // NON-ROOT MODE (ADB Wireless / Shizuku / Hidden Intent / Dial Codes)
  const nonRootBlocks: CommandBlock[] = [
    {
      id: 'nonroot-shizuku-mode',
      title: 'Lock Mode Jaringan via Shizuku / ADB Wireless (Tanpa Root)',
      subtitle: `Setel SIM ${config.simSlot} ke ${netCode.label} (Kode ${netCode.code})`,
      requiresRoot: false,
      command: [
        `# Jalankan melalui Termux + Shizuku (rish) atau ADB PC/Wireless`,
        `adb shell settings put global preferred_network_mode${config.simSlot} ${netCode.code}`,
        `adb shell cmd phone set-allowed-network-types-for-users -s ${simIdx} ${netCode.code}`,
        `# Pantau sinyal RSRP/RSRQ/SINR & CA secara real-time tanpa root:`,
        `adb shell dumpsys telephony.registry | grep -iE "rsrp|rsrq|rssnr|bandwidth|mBand"`,
      ].join('\n'),
    },
  ];

  if (config.chipset === 'samsung') {
    nonRootBlocks.push({
      id: 'nonroot-samsung',
      title: 'Band Selection Samsung Non-Root (*#2263#)',
      subtitle: `Centang band: ${[...config.locked4GBands, ...config.locked5GBands].join(', ') || 'Auto'}`,
      requiresRoot: false,
      dialCode: '*#2263#',
      command: [
        `# 1. Buka aplikasi Telepon (Dialer) Samsung lalu ketik *#2263#`,
        `#    Atau luncurkan via ADB/Shizuku:`,
        `adb shell am start -n com.samsung.android.app.telephonyui/.hiddennetworksetting.MainActivity`,
        `# 2. Pilih SIM ${config.simSlot} -> [LTE] & [NR5G]`,
        `# 3. Aktifkan band: ${[...config.locked4GBands, ...config.locked5GBands].join(', ') || 'ALL'}`,
        `# 4. Pilih "Apply band configuration"`,
      ].join('\n'),
    });
  } else if (config.chipset === 'mediatek') {
    nonRootBlocks.push({
      id: 'nonroot-mtk',
      title: 'MTK EngineerMode BandMode Non-Root (*#*#3646633#*#*)',
      subtitle: `Cocok untuk chipset MediaTek Dimensity / Helio`,
      requiresRoot: false,
      dialCode: '*#*#3646633#*#*',
      command: [
        `# Buka MTK EngineerMode BandMode via ADB/Shizuku atau Dialer *#*#3646633#*#*`,
        `adb shell am start -n com.mediatek.engineermode/.EngineerMode`,
        `# Masuk ke menu: Telephony -> BandMode -> SIM ${config.simSlot}`,
        `# Centang LTE: ${config.locked4GBands.join(', ') || 'Semua'}`,
        `# Centang NR5G: ${config.locked5GBands.join(', ') || 'Semua'}`,
        `# Tekan tombol SET lalu matikan/nyalakan Mode Pesawat 3 detik.`,
      ].join('\n'),
    });
  } else {
    nonRootBlocks.push({
      id: 'nonroot-qualcomm',
      title: 'Menu RadioInfo Android Non-Root (*#*#4636#*#*)',
      subtitle: `Force LTE Only / NR Only / NR-LTE pada chipset Qualcomm`,
      requiresRoot: false,
      dialCode: '*#*#4636#*#*',
      command: [
        `# Buka hidden RadioInfo Android (tanpa root) via ADB/Shizuku:`,
        `adb shell am start -n com.android.phone/.settings.RadioInfo`,
        `# Atau buka dialer dan ketik: *#*#4636#*#* -> Informasi Telepon`,
        `# Pilih "Setel jenis jaringan yang disukai": ${netCode.label}`,
        `# Catatan: Pada Qualcomm non-root, lock per-band NV 06828 memerlukan akses Root/Diag.`,
      ].join('\n'),
    });
  }

  return nonRootBlocks;
}

/**
 * Generate downloadable bash script (.sh) for Termux / Magisk / ADB.
 */
export function generateShellScript(config: LockConfiguration): string {
  const blocks = generateAndroidCommands(config);
  const header = [
    '#!/system/bin/sh',
    '# SinyalLock — Skrip Konfigurasi Band 4G/5G & CA Android',
    `# Mode Akses : ${config.accessMode === 'root' ? 'ROOT (Magisk/KernelSU)' : 'NON-ROOT (ADB/Shizuku)'}`,
    `# Chipset    : ${config.chipset.toUpperCase()} | SIM ${config.simSlot}`,
    `# Band 4G    : ${config.locked4GBands.join(', ') || '-'}`,
    `# Band 5G    : ${config.locked5GBands.join(', ') || '-'}`,
    '',
  ].join('\n');

  return header + blocks.map((b) => `# === ${b.title} ===\n${b.command}`).join('\n\n') + '\n';
}

/**
 * Extract executable root shell lines stripped of outer `su -c "..."` wrappers
 * so RadioMonitorPlugin.executeRootCommand (which itself runs `su -c`) executes cleanly.
 */
export function buildExecutableRootScript(config: LockConfiguration): string {
  const blocks = generateAndroidCommands({ ...config, accessMode: 'root' });
  const lines: string[] = [];

  for (const block of blocks) {
    for (const rawLine of block.command.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      // Skip final dumpsys grep line during lock execution so we don't spam huge output
      if (trimmed.includes('dumpsys telephony.registry')) continue;

      const suMatch = /^su\s+-c\s+"([\s\S]+)"$/.exec(trimmed);
      if (suMatch) {
        lines.push(suMatch[1].replace(/\\"/g, '"'));
      } else {
        lines.push(trimmed);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Convert recorded SignalPoint logs to a downloadable CSV string.
 */
export function formatLogsAsCsv(logs: SignalPoint[]): string {
  const headers = [
    'Waktu',
    'Kombo CA',
    'Band PCC',
    'Band Aktif',
    'RSRP (dBm)',
    'RSRQ (dB)',
    'SINR (dB)',
    'RSSI (dBm)',
    'CQI',
    'TA',
    'Est DL (Mbps)',
    'Est UL (Mbps)',
  ];
  const rows = logs.map((l) =>
    [
      l.timestamp,
      `"${l.caLabel}"`,
      l.pccBand,
      `"${l.activeBands.join('+')}"`,
      l.rsrp,
      l.rsrq,
      l.sinr,
      l.rssi,
      l.cqi,
      l.timingAdvance,
      l.estDlMbps,
      l.estUlMbps,
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
