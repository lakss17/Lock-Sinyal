import type {
  SignalClassification,
  WifiBand,
  WifiBandFilter,
  WifiConnectionStatus,
  WifiNetworkItem,
  WifiScanSnapshot,
  WifiSecurityType,
} from '../types/rf';

export interface RawNativeWifiNetwork {
  ssid?: string | null;
  bssid?: string | null;
  frequencyMHz?: number | null;
  rssi?: number | null;
  capabilities?: string | null;
  channelWidthMHz?: number | null;
  wifiStandard?: string | null;
}

export interface RawNativeWifiConnection {
  connected?: boolean;
  ssid?: string | null;
  bssid?: string | null;
  frequencyMHz?: number | null;
  rssi?: number | null;
  linkSpeedMbps?: number | null;
  ipAddress?: string | null;
  wifiStandard?: string | null;
}

export interface RawNativeWifiScanPayload {
  granted?: boolean;
  wifiEnabled?: boolean;
  is5GHzSupported?: boolean;
  throttled?: boolean;
  timestampMs?: number;
  connection?: RawNativeWifiConnection | null;
  networks?: RawNativeWifiNetwork[] | null;
}

export function frequencyToWifiBand(freqMHz: number): WifiBand {
  if (!Number.isFinite(freqMHz) || freqMHz <= 0) return 'unknown';
  if (freqMHz >= 2400 && freqMHz <= 2500) return '2.4GHz';
  if (freqMHz >= 5150 && freqMHz <= 5925) return '5GHz';
  if (freqMHz > 5925 && freqMHz <= 7125) return '6GHz';
  return 'unknown';
}

export function frequencyToWifiChannel(freqMHz: number): number {
  if (!Number.isFinite(freqMHz) || freqMHz <= 0) return 0;
  if (freqMHz === 2484) return 14;
  if (freqMHz >= 2412 && freqMHz <= 2472) {
    return Math.round((freqMHz - 2407) / 5);
  }
  if (freqMHz >= 5160 && freqMHz <= 5885) {
    return Math.round((freqMHz - 5000) / 5);
  }
  if (freqMHz >= 5955 && freqMHz <= 7115) {
    return Math.round((freqMHz - 5950) / 5);
  }
  return 0;
}

export function parseWifiSecurity(capabilities: string): WifiSecurityType {
  const cap = (capabilities || '').toUpperCase();
  const hasSae = cap.includes('SAE') || cap.includes('WPA3');
  const hasWpa2 = cap.includes('WPA2') || cap.includes('RSN');
  const hasWpa = cap.includes('WPA-') || cap.includes('[WPA');
  const hasWep = cap.includes('WEP');

  if (hasSae && hasWpa2) return 'WPA2/WPA3';
  if (hasSae) return 'WPA3';
  if (hasWpa2) return 'WPA2';
  if (hasWpa) return 'WPA';
  if (hasWep) return 'WEP';
  return 'OPEN';
}

export function classifyWifiRssi(rssi: number): SignalClassification {
  const clamped = Math.max(-100, Math.min(-30, rssi));
  const percent = Math.round(((clamped + 100) / 70) * 100);

  if (rssi >= -55) {
    return { label: 'Sangat Baik', level: 'excellent', percent };
  }
  if (rssi >= -68) {
    return { label: 'Baik', level: 'good', percent };
  }
  if (rssi >= -80) {
    return { label: 'Cukup', level: 'fair', percent };
  }
  return { label: 'Lemah', level: 'poor', percent };
}

export function cleanSsid(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/^"(.*)"$/, '$1');
  if (trimmed === '<unknown ssid>') return '';
  return trimmed;
}

export function validateWifiPassword(security: WifiSecurityType, password: string): string | null {
  if (security === 'OPEN') return null;
  if (!password || password.length === 0) {
    return 'Kata sandi Wi-Fi wajib diisi untuk jaringan terenkripsi.';
  }
  if (security === 'WEP') {
    if (password.length !== 5 && password.length !== 13 && password.length !== 10 && password.length !== 26) {
      return 'Kunci WEP harus 5/13 karakter ASCII atau 10/26 digit heksadesimal.';
    }
    return null;
  }
  if (password.length < 8) {
    return 'Kata sandi WPA/WPA2/WPA3 minimal 8 karakter.';
  }
  if (password.length > 63) {
    return 'Kata sandi Wi-Fi maksimal 63 karakter.';
  }
  return null;
}

export function parseNativeWifiScan(raw: RawNativeWifiScanPayload): WifiScanSnapshot {
  const rawConn = raw.connection;
  const connFreq = typeof rawConn?.frequencyMHz === 'number' ? rawConn.frequencyMHz : 0;
  const connSsid = cleanSsid(rawConn?.ssid);
  const connBssid = (rawConn?.bssid || '').toLowerCase();

  const connection: WifiConnectionStatus | null =
    rawConn && rawConn.connected && (connSsid.length > 0 || connFreq > 0)
      ? {
          connected: true,
          ssid: connSsid || 'Wi-Fi Aktif',
          bssid: connBssid,
          frequencyMHz: connFreq,
          channel: frequencyToWifiChannel(connFreq),
          band: frequencyToWifiBand(connFreq),
          rssi: typeof rawConn.rssi === 'number' ? rawConn.rssi : -70,
          linkSpeedMbps: typeof rawConn.linkSpeedMbps === 'number' ? rawConn.linkSpeedMbps : 0,
          ipAddress: rawConn.ipAddress || '',
          wifiStandard: rawConn.wifiStandard || 'Wi-Fi',
        }
      : null;

  const byBssid = new Map<string, WifiNetworkItem>();
  const rawList = Array.isArray(raw.networks) ? raw.networks : [];

  for (const item of rawList) {
    const bssid = (item.bssid || '').trim().toLowerCase();
    const ssid = cleanSsid(item.ssid);
    const freq = typeof item.frequencyMHz === 'number' ? item.frequencyMHz : 0;
    if (!bssid || freq <= 0) continue;
    // Skip blank hidden SSIDs unless currently connected
    const isConn =
      connection !== null &&
      ((connBssid && bssid === connBssid) ||
        (!connBssid && ssid.length > 0 && ssid === connection.ssid && freq === connection.frequencyMHz));
    if (!ssid && !isConn) continue;

    const rssi = typeof item.rssi === 'number' ? item.rssi : -90;
    const band = frequencyToWifiBand(freq);
    const channel = frequencyToWifiChannel(freq);
    const caps = item.capabilities || '';
    const existing = byBssid.get(bssid);
    if (existing && existing.rssi >= rssi) continue;

    byBssid.set(bssid, {
      ssid: ssid || '(SSID Tersembunyi)',
      bssid,
      frequencyMHz: freq,
      channel,
      band,
      channelWidthMHz: typeof item.channelWidthMHz === 'number' && item.channelWidthMHz > 0 ? item.channelWidthMHz : 20,
      rssi,
      security: parseWifiSecurity(caps),
      capabilities: caps,
      wifiStandard: item.wifiStandard || (band === '5GHz' ? 'Wi-Fi 5' : 'Wi-Fi 4'),
      isConnected: isConn,
      isDualBandPeer: false,
    });
  }

  const list = Array.from(byBssid.values());

  // Mark SSIDs that exist on both 2.4 GHz and 5 GHz so user knows they can lock to 5 GHz or 2.4 GHz!
  const bandsBySsid = new Map<string, Set<WifiBand>>();
  for (const ap of list) {
    if (!bandsBySsid.has(ap.ssid)) {
      bandsBySsid.set(ap.ssid, new Set());
    }
    bandsBySsid.get(ap.ssid)!.add(ap.band);
  }
  for (const ap of list) {
    const set = bandsBySsid.get(ap.ssid);
    if (set && set.has('2.4GHz') && set.has('5GHz')) {
      ap.isDualBandPeer = true;
    }
  }

  // Sort: connected first, then strongest RSSI
  list.sort((a, b) => {
    if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
    return b.rssi - a.rssi;
  });

  return {
    granted: Boolean(raw.granted),
    wifiEnabled: Boolean(raw.wifiEnabled),
    is5GHzSupported: raw.is5GHzSupported !== false,
    throttled: Boolean(raw.throttled),
    timestampMs: typeof raw.timestampMs === 'number' ? raw.timestampMs : Date.now(),
    connection,
    networks: list,
  };
}

export function filterWifiNetworks(
  networks: WifiNetworkItem[],
  bandFilter: WifiBandFilter,
  query: string
): WifiNetworkItem[] {
  const q = query.trim().toLowerCase();
  return networks.filter((ap) => {
    if (bandFilter !== 'all' && ap.band !== bandFilter) {
      return false;
    }
    if (!q) return true;
    return (
      ap.ssid.toLowerCase().includes(q) ||
      ap.bssid.toLowerCase().includes(q) ||
      String(ap.channel).includes(q)
    );
  });
}

export interface WifiBandSummary {
  totalCount: number;
  count24: number;
  count5: number;
  dualBandSsidCount: number;
  leastCongested24Channel: number;
  recommendation: string;
}

export function computeWifiBandStats(networks: WifiNetworkItem[]): WifiBandSummary {
  let count24 = 0;
  let count5 = 0;
  const dualSsids = new Set<string>();
  const ch24Load: Record<number, number> = { 1: 0, 6: 0, 11: 0 };

  for (const ap of networks) {
    if (ap.band === '2.4GHz') {
      count24 += 1;
      if (ap.channel <= 3) ch24Load[1] += 1;
      else if (ap.channel <= 8) ch24Load[6] += 1;
      else ch24Load[11] += 1;
    } else if (ap.band === '5GHz') {
      count5 += 1;
    }
    if (ap.isDualBandPeer) {
      dualSsids.add(ap.ssid);
    }
  }

  let bestCh = 1;
  let minLoad = ch24Load[1];
  for (const ch of [6, 11]) {
    if (ch24Load[ch] < minLoad) {
      minLoad = ch24Load[ch];
      bestCh = ch;
    }
  }

  let recommendation =
    'Pilih pita 5 GHz untuk throughput tinggi dan minim interferensi di ruangan dekat router.';
  if (count5 === 0 && count24 > 0) {
    recommendation =
      'Hanya jaringan 2.4 GHz terdeteksi di sekitar sini. Channel paling lengang: Ch ' + bestCh + '.';
  } else if (count24 > count5 * 2 && count5 > 0) {
    recommendation = `Pita 2.4 GHz padat (${count24} AP). Disarankan kunci ke pita 5 GHz (${count5} AP lebih lega).`;
  }

  return {
    totalCount: networks.length,
    count24,
    count5,
    dualBandSsidCount: dualSsids.size,
    leastCongested24Channel: bestCh,
    recommendation,
  };
}

/**
 * Deterministic preview dataset strictly for Web Browser Preview (browser security blocks real Wi-Fi scan).
 * Never invoked when running inside the real Android APK.
 */
export function generatePreviewWifiSnapshot(
  connectedBssid: string | null,
  scanIteration: number
): WifiScanSnapshot {
  const jitter = (seed: number) => ((scanIteration * 3 + seed) % 5) - 2;

  const rawNetworks: RawNativeWifiNetwork[] = [
    {
      ssid: 'IndiHome-5F82',
      bssid: 'a4:2b:8c:11:40:5a',
      frequencyMHz: 5745,
      rssi: -52 + jitter(1),
      capabilities: '[WPA2-PSK-CCMP][WPA3-SAE-CCMP][ESS]',
      channelWidthMHz: 80,
      wifiStandard: 'Wi-Fi 6',
    },
    {
      ssid: 'IndiHome-5F82',
      bssid: 'a4:2b:8c:11:40:24',
      frequencyMHz: 2437,
      rssi: -48 + jitter(2),
      capabilities: '[WPA2-PSK-CCMP][ESS]',
      channelWidthMHz: 40,
      wifiStandard: 'Wi-Fi 4',
    },
    {
      ssid: 'BiznetHome_RuangKerja',
      bssid: 'c8:3a:35:90:b1:50',
      frequencyMHz: 5180,
      rssi: -61 + jitter(3),
      capabilities: '[WPA2-PSK-CCMP][ESS]',
      channelWidthMHz: 80,
      wifiStandard: 'Wi-Fi 5',
    },
    {
      ssid: 'BiznetHome_RuangKerja',
      bssid: 'c8:3a:35:90:b1:24',
      frequencyMHz: 2412,
      rssi: -57 + jitter(4),
      capabilities: '[WPA2-PSK-CCMP][ESS]',
      channelWidthMHz: 20,
      wifiStandard: 'Wi-Fi 4',
    },
    {
      ssid: 'MyRepublic-Gaming5G',
      bssid: 'f0:9f:c2:77:21:5e',
      frequencyMHz: 5220,
      rssi: -66 + jitter(5),
      capabilities: '[WPA3-SAE-CCMP][ESS]',
      channelWidthMHz: 160,
      wifiStandard: 'Wi-Fi 6',
    },
    {
      ssid: 'KopiKenangan_Guest',
      bssid: '74:da:88:44:10:02',
      frequencyMHz: 2462,
      rssi: -73 + jitter(6),
      capabilities: '[ESS]',
      channelWidthMHz: 20,
      wifiStandard: 'Wi-Fi 4',
    },
    {
      ssid: 'RT_RW_Net_Utara',
      bssid: '18:d6:c7:22:09:11',
      frequencyMHz: 2437,
      rssi: -82 + jitter(7),
      capabilities: '[WPA2-PSK-CCMP][ESS]',
      channelWidthMHz: 20,
      wifiStandard: 'Wi-Fi 4',
    },
  ];

  const targetBssid = connectedBssid ?? 'a4:2b:8c:11:40:5a';
  const matched = rawNetworks.find((n) => n.bssid === targetBssid);

  const connection: RawNativeWifiConnection | null = matched
    ? {
        connected: true,
        ssid: matched.ssid,
        bssid: matched.bssid,
        frequencyMHz: matched.frequencyMHz,
        rssi: matched.rssi,
        linkSpeedMbps:
          (matched.frequencyMHz ?? 0) >= 5000
            ? matched.wifiStandard === 'Wi-Fi 6'
              ? 866
              : 433
            : 144,
        ipAddress: '192.168.1.24',
        wifiStandard: matched.wifiStandard,
      }
    : null;

  return parseNativeWifiScan({
    granted: true,
    wifiEnabled: true,
    is5GHzSupported: true,
    throttled: false,
    timestampMs: Date.now(),
    connection,
    networks: rawNetworks,
  });
}
