export type AccessMode = 'root' | 'non-root';

export type NetworkMode = 'AUTO_4G_5G' | 'LTE_ONLY' | 'NR_NSA' | 'NR_SA';

export type ChipsetVendor = 'qualcomm' | 'mediatek' | 'samsung';

export type DuplexMode = 'FDD' | 'TDD';

export type BandGeneration = '4G' | '5G';

export type SignalLevel = 'excellent' | 'good' | 'fair' | 'poor';

export type MimoMode = '2x2' | '4x4';

export type ModulationScheme = '64QAM' | '256QAM';

export type AppTab = 'monitor' | 'bands' | 'ca' | 'wifi' | 'speedtest' | 'execute';

export interface BandSpec {
  id: string;
  number: number;
  name: string;
  generation: BandGeneration;
  duplex: DuplexMode;
  freqMHz: number;
  freqRange: string;
  defaultArfcn: number;
  bandwidthOptions: number[];
  defaultBandwidth: number;
  operators: string[];
  penetrationBiasDb: number; // Positive = stronger indoor reach (low-band), negative = higher path loss
}

export interface CarrierSlot {
  role: 'PCC' | 'SCC1' | 'SCC2' | 'SCC3' | 'SCC4';
  bandId: string;
  bandwidthMHz: number;
}

export interface PciCellLock {
  enabled: boolean;
  pci: number;
  arfcn: number;
  bandId: string;
}

export interface LockConfiguration {
  accessMode: AccessMode;
  networkMode: NetworkMode;
  chipset: ChipsetVendor;
  simSlot: 1 | 2;
  locked4GBands: string[];
  locked5GBands: string[];
  pccBandId: string | null;
  sccSlots: Array<{ bandId: string; bandwidthMHz: number }>;
  pccBandwidthMHz: number;
  mimo: MimoMode;
  modulation: ModulationScheme;
  pciLock: PciCellLock;
}

export interface SavedPreset {
  id: string;
  name: string;
  operator: string;
  description: string;
  isBuiltIn?: boolean;
  networkMode: NetworkMode;
  locked4GBands: string[];
  locked5GBands: string[];
  pccBandId: string | null;
  pccBandwidthMHz: number;
  sccSlots: Array<{ bandId: string; bandwidthMHz: number }>;
}

export interface ActiveCarrierTelemetry {
  role: 'PCC' | 'SCC1' | 'SCC2' | 'SCC3' | 'SCC4';
  bandId: string;
  generation: BandGeneration;
  duplex: DuplexMode;
  freqMHz: number;
  arfcn: number;
  pci: number;
  bandwidthMHz: number;
  rsrp: number;
  rsrq: number;
  sinr: number;
  sinrAvailable?: boolean;
  mimo: MimoMode;
  modulation: ModulationScheme;
}

export interface NeighborCell {
  pci: number;
  bandId: string;
  generation: BandGeneration;
  arfcn: number;
  rsrp: number;
  rsrq: number;
  distanceMeters: number;
}

export interface SignalPoint {
  timestamp: string;
  epochMs: number;
  rsrp: number;
  rsrq: number;
  sinr: number;
  sinrAvailable?: boolean;
  rssi: number;
  cqi: number;
  timingAdvance: number;
  estDlMbps: number;
  estUlMbps: number;
  caLabel: string;
  pccBand: string;
  activeBands: string[];
}

export interface TelemetryFrame {
  point: SignalPoint;
  carriers: ActiveCarrierTelemetry[];
  neighbors: NeighborCell[];
  servingCellId: string;
  enodebId: number;
  tac: number;
  operatorName: string;
  plmn: string;
}

export interface BandBitmaskResult {
  hex: string;
  decimal: string;
  nvLowHex: string;
  nvHighHex: string;
  count: number;
}

export interface CAThroughputResult {
  caNotation: string;
  totalBandwidthMHz: number;
  lteBandwidthMHz: number;
  nrBandwidthMHz: number;
  peakDlMbps: number;
  peakUlMbps: number;
  carrierCount: number;
  isValid: boolean;
  warnings: string[];
}

export interface SignalClassification {
  label: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Lemah';
  level: SignalLevel;
  percent: number;
}

export interface CommandBlock {
  id: string;
  title: string;
  subtitle: string;
  command: string;
  requiresRoot: boolean;
  dialCode?: string;
}

export type SpeedtestPhase =
  | 'idle'
  | 'ping'
  | 'download'
  | 'upload'
  | 'done'
  | 'error'
  | 'cancelled';

export type SpeedtestProfile = 'quick' | 'standard' | 'intensive';

export interface SpeedtestSample {
  elapsedMs: number;
  mbps: number;
  phase: 'download' | 'upload';
}

export interface SpeedtestResult {
  id: string;
  timestamp: string;
  epochMs: number;
  pingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  dataUsedMB: number;
  serverLabel: string;
  profile: SpeedtestProfile;
  operatorName: string;
  caLabel: string;
  pccBand: string;
  rsrp: number | null;
  sinr: number | null;
  sinrAvailable: boolean;
  simSlot: 1 | 2;
}

export type WifiBand = '2.4GHz' | '5GHz' | '6GHz' | 'unknown';

export type WifiBandFilter = 'all' | '2.4GHz' | '5GHz';

export type WifiSecurityType = 'OPEN' | 'WEP' | 'WPA' | 'WPA2' | 'WPA3' | 'WPA2/WPA3';

export interface WifiNetworkItem {
  ssid: string;
  bssid: string;
  frequencyMHz: number;
  channel: number;
  band: WifiBand;
  channelWidthMHz: number;
  rssi: number;
  security: WifiSecurityType;
  capabilities: string;
  wifiStandard: string;
  isConnected: boolean;
  isDualBandPeer: boolean;
}

export interface WifiConnectionStatus {
  connected: boolean;
  ssid: string;
  bssid: string;
  frequencyMHz: number;
  channel: number;
  band: WifiBand;
  rssi: number;
  linkSpeedMbps: number;
  ipAddress: string;
  wifiStandard: string;
}

export interface WifiScanSnapshot {
  granted: boolean;
  wifiEnabled: boolean;
  is5GHzSupported: boolean;
  throttled: boolean;
  timestampMs: number;
  connection: WifiConnectionStatus | null;
  networks: WifiNetworkItem[];
}


