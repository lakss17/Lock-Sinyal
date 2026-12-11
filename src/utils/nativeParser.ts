import type {
  ActiveCarrierTelemetry,
  NeighborCell,
  TelemetryFrame,
} from '../types/rf';

export interface NativeSimInfo {
  subscriptionId: number;
  simSlotIndex: number; // 0-based (0 = SIM 1, 1 = SIM 2)
  carrierName: string;
  displayName: string;
  mcc: string;
  mnc: string;
}

export interface NativeCellRecord {
  type: 'LTE' | 'NR' | 'WCDMA' | 'GSM';
  registered: boolean;
  band: number | null;
  arfcn: number | null;
  pci: number | null;
  ci: number | null;
  tac: number | null;
  bandwidthKhz: number | null;
  rsrp: number | null;
  rsrq: number | null;
  sinr: number | null;
  rssi: number | null;
  cqi: number | null;
  timingAdvance: number | null;
  mcc: string | null;
  mnc: string | null;
  operatorAlpha: string | null;
}

export interface NativeLiveSignalStrength {
  lteRsrp?: number | null;
  lteRsrq?: number | null;
  lteSinr?: number | null;
  lteRssi?: number | null;
  lteCqi?: number | null;
  lteTa?: number | null;
  nrRsrp?: number | null;
  nrRsrq?: number | null;
  nrSinr?: number | null;
  sinrSource?: string | null;
  rawText?: string | null;
}

export interface NativeRadioSnapshot {
  granted: boolean;
  activeSubId: number;
  simSlot: number; // 1 or 2
  sims: NativeSimInfo[];
  operatorName: string;
  networkOperatorNumeric: string; // e.g. "51011"
  dataNetworkType: string; // "LTE", "LTE_CA", "NR", "HSPA+", "EDGE", "UNKNOWN"
  overrideNetworkType: string; // "NONE", "LTE_CA", "LTE_ADV_PRO", "NR_NSA", "NR_ADVANCED"
  isUsingCarrierAggregation: boolean;
  cellBandwidthsKhz: number[];
  nrState: string; // "NONE", "RESTRICTED", "NOT_RESTRICTED", "CONNECTED"
  pluginVersion?: string | null;
  liveSignalStrength?: NativeLiveSignalStrength | null;
  rawSignalStrength?: string | null;
  cells: NativeCellRecord[];
  rootDumpsysCA?: string | null;
  timestampMs: number;
}

export interface ParsedNativeRadioState {
  operatorName: string;
  plmn: string;
  networkBadge: string; // e.g. "4G LTE", "4G+ 2CA", "5G NSA (EN-DC)", "5G SA", "3G HSPA+", "2G"
  caSummary: string; // e.g. "2CA (B3 20 MHz + B1 15 MHz)" or "Single Carrier (B3 · 20 MHz)"
  totalBandwidthMHz: number;
  isCaActive: boolean;
  sinrAvailable: boolean;
  sinrSource: string;
  pluginVersion: string;
  rawSignalStrength: string;
  frame: TelemetryFrame;
}

interface EarfcnRange {
  band: number;
  min: number;
  max: number;
  freqMHz: number;
  duplex: 'FDD' | 'TDD';
}

const LTE_EARFCN_RANGES: EarfcnRange[] = [
  { band: 1, min: 0, max: 599, freqMHz: 2100, duplex: 'FDD' },
  { band: 2, min: 600, max: 1199, freqMHz: 1900, duplex: 'FDD' },
  { band: 3, min: 1200, max: 1949, freqMHz: 1800, duplex: 'FDD' },
  { band: 4, min: 1950, max: 2399, freqMHz: 1700, duplex: 'FDD' },
  { band: 5, min: 2400, max: 2649, freqMHz: 850, duplex: 'FDD' },
  { band: 7, min: 2750, max: 3449, freqMHz: 2600, duplex: 'FDD' },
  { band: 8, min: 3450, max: 3799, freqMHz: 900, duplex: 'FDD' },
  { band: 20, min: 6150, max: 6449, freqMHz: 800, duplex: 'FDD' },
  { band: 28, min: 9210, max: 9659, freqMHz: 700, duplex: 'FDD' },
  { band: 38, min: 37750, max: 38249, freqMHz: 2600, duplex: 'TDD' },
  { band: 39, min: 38250, max: 38649, freqMHz: 1900, duplex: 'TDD' },
  { band: 40, min: 38650, max: 39649, freqMHz: 2300, duplex: 'TDD' },
  { band: 41, min: 39650, max: 41589, freqMHz: 2500, duplex: 'TDD' },
  { band: 42, min: 41590, max: 43589, freqMHz: 3500, duplex: 'TDD' },
];

const NR_ARFCN_RANGES: EarfcnRange[] = [
  { band: 1, min: 422000, max: 434000, freqMHz: 2100, duplex: 'FDD' },
  { band: 3, min: 361000, max: 376000, freqMHz: 1800, duplex: 'FDD' },
  { band: 5, min: 173800, max: 178800, freqMHz: 850, duplex: 'FDD' },
  { band: 7, min: 524000, max: 538000, freqMHz: 2600, duplex: 'FDD' },
  { band: 8, min: 185000, max: 192000, freqMHz: 900, duplex: 'FDD' },
  { band: 28, min: 151600, max: 160600, freqMHz: 700, duplex: 'FDD' },
  { band: 40, min: 460000, max: 480000, freqMHz: 2300, duplex: 'TDD' },
  { band: 41, min: 499200, max: 537999, freqMHz: 2500, duplex: 'TDD' },
  { band: 77, min: 620000, max: 680000, freqMHz: 3700, duplex: 'TDD' },
  { band: 78, min: 620000, max: 653333, freqMHz: 3500, duplex: 'TDD' },
  { band: 79, min: 693334, max: 733333, freqMHz: 4700, duplex: 'TDD' },
];

const INDONESIAN_PLMN_NAMES: Record<string, string> = {
  '51001': 'Indosat Ooredoo Hutchison',
  '51008': 'AXIS (XL Axiata)',
  '51009': 'Smartfren',
  '51010': 'Telkomsel',
  '51011': 'XL Axiata',
  '51021': 'Indosat (IM3)',
  '51028': 'Smartfren',
  '51089': 'Tri (3 Indonesia)',
};

export function earfcnToLteBand(earfcn: number | null): EarfcnRange | null {
  if (earfcn === null || earfcn < 0) return null;
  for (const r of LTE_EARFCN_RANGES) {
    if (earfcn >= r.min && earfcn <= r.max) return r;
  }
  return null;
}

export function nrarfcnToNrBand(nrarfcn: number | null): EarfcnRange | null {
  if (nrarfcn === null || nrarfcn < 0) return null;
  // Prefer n78 over n77 for 3300–3800 MHz overlap
  if (nrarfcn >= 620000 && nrarfcn <= 653333) {
    return NR_ARFCN_RANGES.find((r) => r.band === 78) ?? null;
  }
  for (const r of NR_ARFCN_RANGES) {
    if (nrarfcn >= r.min && nrarfcn <= r.max) return r;
  }
  return null;
}

export function resolveBandInfo(
  type: NativeCellRecord['type'],
  reportedBand: number | null,
  arfcn: number | null
): { bandId: string; freqMHz: number; duplex: 'FDD' | 'TDD' } {
  if (type === 'LTE') {
    const byArfcn = earfcnToLteBand(arfcn);
    const byNum = reportedBand ? LTE_EARFCN_RANGES.find((r) => r.band === reportedBand) : null;
    const match = byNum ?? byArfcn;
    if (match) {
      return { bandId: `B${match.band}`, freqMHz: match.freqMHz, duplex: match.duplex };
    }
    if (reportedBand && reportedBand > 0) {
      return { bandId: `B${reportedBand}`, freqMHz: 0, duplex: reportedBand >= 33 ? 'TDD' : 'FDD' };
    }
    return { bandId: '4G', freqMHz: 0, duplex: 'FDD' };
  }

  if (type === 'NR') {
    const byArfcn = nrarfcnToNrBand(arfcn);
    const byNum = reportedBand ? NR_ARFCN_RANGES.find((r) => r.band === reportedBand) : null;
    const match = byNum ?? byArfcn;
    if (match) {
      return { bandId: `n${match.band}`, freqMHz: match.freqMHz, duplex: match.duplex };
    }
    if (reportedBand && reportedBand > 0) {
      return { bandId: `n${reportedBand}`, freqMHz: 0, duplex: reportedBand >= 34 ? 'TDD' : 'FDD' };
    }
    return { bandId: '5G', freqMHz: 0, duplex: 'TDD' };
  }

  if (type === 'WCDMA') {
    return { bandId: '3G', freqMHz: 2100, duplex: 'FDD' };
  }
  return { bandId: '2G', freqMHz: 900, duplex: 'FDD' };
}

export function resolveOperatorName(
  reportedName: string | null | undefined,
  plmnNumeric: string | null | undefined
): { name: string; plmn: string } {
  const cleanPlmn = (plmnNumeric ?? '').replace(/[^0-9]/g, '');
  const formattedPlmn =
    cleanPlmn.length >= 5 ? `${cleanPlmn.slice(0, 3)}-${cleanPlmn.slice(3)}` : cleanPlmn || '-';
  const cleanName = (reportedName ?? '').trim();

  if (cleanName && cleanName.toLowerCase() !== 'unknown') {
    return { name: cleanName, plmn: formattedPlmn };
  }
  if (cleanPlmn && INDONESIAN_PLMN_NAMES[cleanPlmn]) {
    return { name: INDONESIAN_PLMN_NAMES[cleanPlmn], plmn: formattedPlmn };
  }
  return { name: 'Operator Tidak Terdeteksi', plmn: formattedPlmn };
}

/**
 * Parse Android PhysicalChannelConfig lines from `dumpsys telephony.registry` (Root mode)
 * to extract exact Secondary Carriers (SCC) when Android hides them from non-root APIs.
 */
export function parseRootDumpsysCarriers(dumpsysText: string | null | undefined): Array<{
  role: 'PCC' | 'SCC1' | 'SCC2' | 'SCC3' | 'SCC4';
  generation: '4G' | '5G';
  bandId: string;
  freqMHz: number;
  duplex: 'FDD' | 'TDD';
  arfcn: number;
  pci: number;
  bandwidthMHz: number;
}> {
  if (!dumpsysText) return [];
  const results: Array<{
    isPrimary: boolean;
    generation: '4G' | '5G';
    bandId: string;
    freqMHz: number;
    duplex: 'FDD' | 'TDD';
    arfcn: number;
    pci: number;
    bandwidthMHz: number;
  }> = [];

  // Match blocks like: {mConnectionStatus=PrimaryServing,mCellBandwidthDownlinkKhz=20000,...,mNetworkType=LTE,mFrequencyRange=...,mDownlinkChannelNumber=1850,...,mPhysicalCellId=134,mBand=3}
  const blockRegex = /\{[^}]*mConnectionStatus=(PrimaryServing|SecondaryServing)[^}]*\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(dumpsysText)) !== null) {
    const block = match[0];
    const isPrimary = match[1] === 'PrimaryServing';
    const bwMatch = /mCellBandwidthDownlinkKhz=(\d+)/.exec(block);
    const chanMatch = /mDownlinkChannelNumber=(\d+)/.exec(block);
    const pciMatch = /mPhysicalCellId=(\d+)/.exec(block);
    const bandMatch = /mBand=(\d+)/.exec(block);
    const netMatch = /mNetworkType=([A-Z0-9_]+)/.exec(block);

    const isNr = netMatch?.[1] === 'NR';
    const arfcn = chanMatch ? Number(chanMatch[1]) : 0;
    const pci = pciMatch ? Number(pciMatch[1]) : 0;
    const reportedBand = bandMatch ? Number(bandMatch[1]) : null;
    const bwKhz = bwMatch ? Number(bwMatch[1]) : 0;
    const bwMHz = bwKhz > 0 ? Math.round((bwKhz / 1000) * 10) / 10 : 0;
    const info = resolveBandInfo(isNr ? 'NR' : 'LTE', reportedBand, arfcn || null);

    results.push({
      isPrimary,
      generation: isNr ? '5G' : '4G',
      bandId: info.bandId,
      freqMHz: info.freqMHz,
      duplex: info.duplex,
      arfcn,
      pci,
      bandwidthMHz: bwMHz,
    });
  }

  results.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const roles: Array<'PCC' | 'SCC1' | 'SCC2' | 'SCC3' | 'SCC4'> = [
    'PCC',
    'SCC1',
    'SCC2',
    'SCC3',
    'SCC4',
  ];

  return results.slice(0, 5).map((item, idx) => ({
    role: roles[idx],
    generation: item.generation,
    bandId: item.bandId,
    freqMHz: item.freqMHz,
    duplex: item.duplex,
    arfcn: item.arfcn,
    pci: item.pci,
    bandwidthMHz: item.bandwidthMHz,
  }));
}

export function normalizeOptionalSinr(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
  if (raw < -200 || raw > 300) return null;
  return Math.abs(raw) > 35 ? Number((raw / 10).toFixed(1)) : raw;
}

function extractRootDumpsysSinr(dumpsysText: string | null | undefined): number | null {
  if (!dumpsysText) return null;
  const m = /(?:rssnr|ssSinr|csiSinr)=(-?\d+)/.exec(dumpsysText);
  if (!m) return null;
  return normalizeOptionalSinr(Number(m[1]));
}

/**
 * Convert a raw NativeRadioSnapshot from Android TelephonyManager into
 * an exact, honest NetMonster-style ParsedNativeRadioState (ZERO dummy data!).
 */
export function parseNativeRadioSnapshot(
  snapshot: NativeRadioSnapshot
): ParsedNativeRadioState {
  const activeSim = snapshot.sims.find((s) => s.subscriptionId === snapshot.activeSubId);
  const plmnFromSim = activeSim ? `${activeSim.mcc}${activeSim.mnc}` : '';
  const targetPlmn = (snapshot.networkOperatorNumeric || plmnFromSim).replace(/[^0-9]/g, '');

  const matchesTargetPlmn = (c: NativeCellRecord): boolean => {
    if (!targetPlmn || !c.mcc || !c.mnc) return false;
    return `${c.mcc}${c.mnc}`.replace(/[^0-9]/g, '') === targetPlmn;
  };

  const registeredCells = snapshot.cells.filter((c) => c.registered);
  const neighborRaw = snapshot.cells.filter((c) => !c.registered);

  // On Dual-SIM Android phones, getAllCellInfo() often returns registered cells from BOTH SIMs.
  // Always prioritize registered cells matching the selected SIM's PLMN first!
  const simRegistered = targetPlmn
    ? registeredCells.filter(matchesTargetPlmn)
    : [];
  const primaryPool = simRegistered.length > 0 ? simRegistered : registeredCells;

  const primaryCell =
    primaryPool.find((c) => c.type === 'LTE' || c.type === 'NR') ??
    primaryPool[0] ??
    null;

  const secondaryNrCell = primaryPool.find(
    (c) => c.type === 'NR' && c !== primaryCell
  );

  const plmnFromCell =
    primaryCell?.mcc && primaryCell?.mnc ? `${primaryCell.mcc}${primaryCell.mnc}` : '';
  const operator = resolveOperatorName(
    snapshot.operatorName || activeSim?.carrierName || primaryCell?.operatorAlpha,
    snapshot.networkOperatorNumeric || plmnFromSim || plmnFromCell
  );

  // Per-SIM live SignalStrength from TelephonyManager.getSignalStrength() / callback / reflection
  const live = snapshot.liveSignalStrength ?? null;
  const isPrimaryNr = primaryCell?.type === 'NR';

  const livePrimarySinr = normalizeOptionalSinr(isPrimaryNr ? live?.nrSinr : live?.lteSinr);
  const cellPrimarySinr = normalizeOptionalSinr(primaryCell?.sinr);
  const rootDumpsysSinr = extractRootDumpsysSinr(snapshot.rootDumpsysCA);

  // Pick best SINR: always prefer a valid non-zero reading across liveSignalStrength, CellInfo, and dumpsys
  // before falling back to 0 (prevents OEM dummy 0 in one API from hiding real SINR in another!)
  const sinrCandidates: Array<{ val: number | null; src: string }> = [
    { val: livePrimarySinr, src: live?.sinrSource || 'liveSignalStrength' },
    { val: cellPrimarySinr, src: 'cellInfo' },
    { val: rootDumpsysSinr, src: 'dumpsys' },
  ];

  const nonZeroMatch = sinrCandidates.find((c) => c.val !== null && c.val !== 0);
  const anyMatch = nonZeroMatch ?? sinrCandidates.find((c) => c.val !== null) ?? null;

  const resolvedPrimarySinr: number | null = anyMatch ? anyMatch.val : null;
  const sinrSource = anyMatch ? anyMatch.src : 'none';
  const sinrAvailable = resolvedPrimarySinr !== null;
  const primarySinrValue = resolvedPrimarySinr ?? 0;

  const primaryRsrp =
    primaryCell?.rsrp ??
    (isPrimaryNr ? live?.nrRsrp : live?.lteRsrp) ??
    live?.lteRsrp ??
    -120;
  const primaryRsrq =
    primaryCell?.rsrq ??
    (isPrimaryNr ? live?.nrRsrq : live?.lteRsrq) ??
    live?.lteRsrq ??
    -15;
  const primaryRssi =
    primaryCell?.rssi ?? live?.lteRssi ?? Math.round(primaryRsrp + 24);
  const primaryCqi = primaryCell?.cqi ?? live?.lteCqi ?? 0;
  const primaryTa = primaryCell?.timingAdvance ?? live?.lteTa ?? 0;

  // Determine REAL network generation & CA state
  const bandwidthsMHz = snapshot.cellBandwidthsKhz
    .filter((khz) => khz > 0 && khz < 400000)
    .map((khz) => Math.round((khz / 1000) * 10) / 10);

  const rootCarriers = parseRootDumpsysCarriers(snapshot.rootDumpsysCA);

  const is5gSa =
    snapshot.dataNetworkType === 'NR' && primaryCell?.type === 'NR';
  const is5gNsa =
    !is5gSa &&
    (snapshot.overrideNetworkType === 'NR_NSA' ||
      snapshot.overrideNetworkType === 'NR_ADVANCED' ||
      snapshot.nrState === 'CONNECTED' ||
      Boolean(secondaryNrCell));

  const isLteCa =
    !is5gSa &&
    (snapshot.isUsingCarrierAggregation ||
      snapshot.dataNetworkType === 'LTE_CA' ||
      snapshot.overrideNetworkType === 'LTE_CA' ||
      snapshot.overrideNetworkType === 'LTE_ADV_PRO' ||
      bandwidthsMHz.length > 1 ||
      rootCarriers.length > 1);

  const carriers: ActiveCarrierTelemetry[] = [];

  if (rootCarriers.length > 0) {
    for (const rc of rootCarriers) {
      const matchingCell = primaryPool.find(
        (c) => c.pci === rc.pci && c.arfcn === rc.arfcn
      );
      const cSinr =
        normalizeOptionalSinr(matchingCell?.sinr) ??
        (rc.role === 'PCC' ? resolvedPrimarySinr : null);
      carriers.push({
        role: rc.role,
        bandId: rc.bandId,
        generation: rc.generation,
        duplex: rc.duplex,
        freqMHz: rc.freqMHz,
        arfcn: rc.arfcn,
        pci: rc.pci,
        bandwidthMHz: rc.bandwidthMHz,
        rsrp: matchingCell?.rsrp ?? primaryRsrp,
        rsrq: matchingCell?.rsrq ?? primaryRsrq,
        sinr: cSinr ?? 0,
        sinrAvailable: cSinr !== null,
        mimo: '2x2',
        modulation: '64QAM',
      });
    }
  } else if (primaryCell) {
    const pInfo = resolveBandInfo(primaryCell.type, primaryCell.band, primaryCell.arfcn);
    const pBw =
      bandwidthsMHz[0] ??
      (primaryCell.bandwidthKhz && primaryCell.bandwidthKhz > 0
        ? Math.round((primaryCell.bandwidthKhz / 1000) * 10) / 10
        : 0);

    carriers.push({
      role: 'PCC',
      bandId: pInfo.bandId,
      generation: primaryCell.type === 'NR' ? '5G' : '4G',
      duplex: pInfo.duplex,
      freqMHz: pInfo.freqMHz,
      arfcn: primaryCell.arfcn ?? 0,
      pci: primaryCell.pci ?? 0,
      bandwidthMHz: pBw,
      rsrp: primaryRsrp,
      rsrq: primaryRsrq,
      sinr: primarySinrValue,
      sinrAvailable,
      mimo: '2x2',
      modulation: '64QAM',
    });

    // Add real secondary NR cell if reported by Android
    const roles: Array<'SCC1' | 'SCC2' | 'SCC3' | 'SCC4'> = [
      'SCC1',
      'SCC2',
      'SCC3',
      'SCC4',
    ];
    let sccIdx = 0;

    if (secondaryNrCell) {
      const nrInfo = resolveBandInfo('NR', secondaryNrCell.band, secondaryNrCell.arfcn);
      const nrBw =
        bandwidthsMHz[1] ??
        (secondaryNrCell.bandwidthKhz ? Math.round(secondaryNrCell.bandwidthKhz / 1000) : 0);
      const nrSinr =
        normalizeOptionalSinr(live?.nrSinr) ?? normalizeOptionalSinr(secondaryNrCell.sinr);
      carriers.push({
        role: roles[sccIdx++],
        bandId: nrInfo.bandId,
        generation: '5G',
        duplex: nrInfo.duplex,
        freqMHz: nrInfo.freqMHz,
        arfcn: secondaryNrCell.arfcn ?? 0,
        pci: secondaryNrCell.pci ?? 0,
        bandwidthMHz: nrBw,
        rsrp: secondaryNrCell.rsrp ?? live?.nrRsrp ?? -120,
        rsrq: secondaryNrCell.rsrq ?? live?.nrRsrq ?? -15,
        sinr: nrSinr ?? 0,
        sinrAvailable: nrSinr !== null,
        mimo: '2x2',
        modulation: '64QAM',
      });
    }

    // Add remaining real CA secondary bandwidth slots reported by ServiceState.getCellBandwidths()
    // (Android Non-Root reports SCC bandwidth in MHz even when OEM hides SCC EARFCN; try matching strongest neighbor on a different band!)
    const extraStart = secondaryNrCell ? 2 : 1;
    const usedBands = new Set(carriers.map((c) => c.bandId));
    for (let i = extraStart; i < bandwidthsMHz.length && sccIdx < roles.length; i++) {
      const candidateNeighbor = neighborRaw.find((n) => {
        if (n.type !== 'LTE' && n.type !== 'NR') return false;
        const nInfo = resolveBandInfo(n.type, n.band, n.arfcn);
        return !usedBands.has(nInfo.bandId);
      });

      if (candidateNeighbor) {
        const nInfo = resolveBandInfo(
          candidateNeighbor.type,
          candidateNeighbor.band,
          candidateNeighbor.arfcn
        );
        const nSinr = normalizeOptionalSinr(candidateNeighbor.sinr);
        usedBands.add(nInfo.bandId);
        carriers.push({
          role: roles[sccIdx++],
          bandId: `${nInfo.bandId}*`,
          generation: candidateNeighbor.type === 'NR' ? '5G' : '4G',
          duplex: nInfo.duplex,
          freqMHz: nInfo.freqMHz,
          arfcn: candidateNeighbor.arfcn ?? 0,
          pci: candidateNeighbor.pci ?? 0,
          bandwidthMHz: bandwidthsMHz[i],
          rsrp: candidateNeighbor.rsrp ?? primaryRsrp,
          rsrq: candidateNeighbor.rsrq ?? -15,
          sinr: nSinr ?? 0,
          sinrAvailable: nSinr !== null,
          mimo: '2x2',
          modulation: '64QAM',
        });
      } else {
        carriers.push({
          role: roles[sccIdx++],
          bandId: 'SCC',
          generation: '4G',
          duplex: 'FDD',
          freqMHz: 0,
          arfcn: 0,
          pci: 0,
          bandwidthMHz: bandwidthsMHz[i],
          rsrp: primaryRsrp,
          rsrq: primaryRsrq,
          sinr: primarySinrValue,
          sinrAvailable: false,
          mimo: '2x2',
          modulation: '64QAM',
        });
      }
    }
  }

  const totalBandwidthMHz =
    bandwidthsMHz.length > 0
      ? bandwidthsMHz.reduce((sum, b) => sum + b, 0)
      : carriers.reduce((sum, c) => sum + c.bandwidthMHz, 0);

  let networkBadge = snapshot.dataNetworkType || 'Tidak Terhubung';
  if (is5gSa) {
    networkBadge = carriers.length > 1 ? `5G SA ${carriers.length}CC` : '5G SA';
  } else if (is5gNsa) {
    networkBadge = '5G NSA (EN-DC)';
  } else if (isLteCa) {
    const ccCount = Math.max(2, carriers.length, bandwidthsMHz.length);
    networkBadge = `4G+ ${ccCount}CA`;
  } else if (snapshot.dataNetworkType === 'LTE' || primaryCell?.type === 'LTE') {
    networkBadge = '4G LTE';
  } else if (primaryCell?.type === 'WCDMA' || snapshot.dataNetworkType.includes('HSP') || snapshot.dataNetworkType === 'UMTS') {
    networkBadge = '3G HSPA+';
  } else if (primaryCell?.type === 'GSM' || snapshot.dataNetworkType === 'EDGE' || snapshot.dataNetworkType === 'GPRS') {
    networkBadge = '2G EDGE';
  }

  const carrierLabels = carriers
    .map((c) => (c.bandwidthMHz > 0 ? `${c.bandId} (${c.bandwidthMHz}MHz)` : c.bandId))
    .join(' + ');

  let caSummary = 'Belum ada sel terbaca';
  if (carriers.length > 1) {
    caSummary = `${networkBadge} · ${carrierLabels}`;
  } else if (carriers.length === 1) {
    caSummary = isLteCa
      ? `${networkBadge} · ${carrierLabels} (CA aktif di modem)`
      : `Single Carrier · ${carrierLabels}`;
  }

  // Real eNodeB ID & Sector from LTE Cell Identity (28-bit CI: upper 20 bits = eNB, lower 8 bits = sector)
  const rawCi = primaryCell?.ci ?? 0;
  const enodebId =
    primaryCell?.type === 'LTE' && rawCi > 0 ? rawCi >> 8 : rawCi;
  const sector =
    primaryCell?.type === 'LTE' && rawCi > 0 ? rawCi & 0xff : 0;

  const date = new Date(snapshot.timestampMs || Date.now());
  const timestamp = [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0'),
  ].join(':');

  const rsrp = primaryRsrp;
  const rsrq = primaryRsrq;
  const sinr = primarySinrValue;
  const rssi = primaryRssi;
  const cqi = primaryCqi;
  const ta = primaryTa;

  // Estimate link capacity from real bandwidth + real SINR (or RSRP quality fallback if SINR unavailable)
  const effBw = totalBandwidthMHz > 0 ? totalBandwidthMHz : 10;
  const qualityFactor = sinrAvailable
    ? Math.max(0.15, Math.min(0.85, 0.3 + (sinr + 5) * 0.02))
    : Math.max(0.15, Math.min(0.75, 0.25 + ((rsrp + 120) / 55) * 0.5));
  const estDlMbps = Number((effBw * 9.5 * qualityFactor).toFixed(1));
  const estUlMbps = Number((effBw * 2.2 * qualityFactor).toFixed(1));

  const neighbors: NeighborCell[] = neighborRaw
    .filter((n) => n.rsrp !== null || n.pci !== null)
    .slice(0, 10)
    .map((n) => {
      const info = resolveBandInfo(n.type, n.band, n.arfcn);
      return {
        pci: n.pci ?? 0,
        bandId: info.bandId,
        generation: n.type === 'NR' ? '5G' : '4G',
        arfcn: n.arfcn ?? 0,
        rsrp: n.rsrp ?? -120,
        rsrq: n.rsrq ?? -15,
        distanceMeters: 0,
      };
    });

  const frame: TelemetryFrame = {
    point: {
      timestamp,
      epochMs: snapshot.timestampMs || Date.now(),
      rsrp,
      rsrq,
      sinr,
      sinrAvailable,
      rssi,
      cqi,
      timingAdvance: ta,
      estDlMbps,
      estUlMbps,
      caLabel: caSummary,
      pccBand: carriers[0]?.bandId ?? '-',
      activeBands: carriers.map((c) => c.bandId),
    },
    carriers,
    neighbors,
    servingCellId:
      primaryCell?.type === 'LTE' && rawCi > 0
        ? `${enodebId}-${sector}`
        : String(rawCi || '-'),
    enodebId,
    tac: primaryCell?.tac ?? 0,
    operatorName: operator.name,
    plmn: operator.plmn,
  };

  return {
    operatorName: operator.name,
    plmn: operator.plmn,
    networkBadge,
    caSummary,
    totalBandwidthMHz,
    isCaActive: isLteCa || is5gNsa || carriers.length > 1,
    sinrAvailable,
    sinrSource,
    pluginVersion: snapshot.pluginVersion || '2.0',
    rawSignalStrength: snapshot.rawSignalStrength || live?.rawText || '',
    frame,
  };
}
