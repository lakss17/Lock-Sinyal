import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyWifiRssi,
  computeWifiBandStats,
  filterWifiNetworks,
  frequencyToWifiBand,
  frequencyToWifiChannel,
  generatePreviewWifiSnapshot,
  parseNativeWifiScan,
  parseWifiSecurity,
  validateWifiPassword,
} from './wifiEngine';

test('frequencyToWifiBand and frequencyToWifiChannel decode 2.4 GHz, 5 GHz, and 6 GHz accurately', () => {
  assert.equal(frequencyToWifiBand(2412), '2.4GHz');
  assert.equal(frequencyToWifiChannel(2412), 1);
  assert.equal(frequencyToWifiChannel(2437), 6);
  assert.equal(frequencyToWifiChannel(2462), 11);
  assert.equal(frequencyToWifiChannel(2484), 14);

  assert.equal(frequencyToWifiBand(5180), '5GHz');
  assert.equal(frequencyToWifiChannel(5180), 36);
  assert.equal(frequencyToWifiBand(5745), '5GHz');
  assert.equal(frequencyToWifiChannel(5745), 149);

  assert.equal(frequencyToWifiBand(6115), '6GHz');
  assert.equal(frequencyToWifiChannel(6115), 33);
});

test('parseWifiSecurity distinguishes OPEN, WPA2, WPA3, and WPA2/WPA3 transition mode', () => {
  assert.equal(parseWifiSecurity('[ESS]'), 'OPEN');
  assert.equal(parseWifiSecurity('[WPA2-PSK-CCMP][ESS]'), 'WPA2');
  assert.equal(parseWifiSecurity('[WPA3-SAE-CCMP][ESS]'), 'WPA3');
  assert.equal(parseWifiSecurity('[WPA2-PSK-CCMP][WPA3-SAE-CCMP][ESS]'), 'WPA2/WPA3');
});

test('validateWifiPassword enforces security rules and allows empty password only for OPEN', () => {
  assert.equal(validateWifiPassword('OPEN', ''), null);
  assert.ok(validateWifiPassword('WPA2', '') !== null);
  assert.ok(validateWifiPassword('WPA2', '1234567') !== null);
  assert.equal(validateWifiPassword('WPA2', '12345678'), null);
  assert.equal(validateWifiPassword('WPA3', 'SinyalLock5GHz!'), null);
});

test('parseNativeWifiScan detects dual-band SSIDs, sorts connected first, and cleans quotes', () => {
  const parsed = parseNativeWifiScan({
    granted: true,
    wifiEnabled: true,
    is5GHzSupported: true,
    throttled: false,
    timestampMs: 1700000000000,
    connection: {
      connected: true,
      ssid: '"RumahKu"',
      bssid: 'AA:BB:CC:DD:EE:05',
      frequencyMHz: 5745,
      rssi: -62,
      linkSpeedMbps: 866,
      wifiStandard: 'Wi-Fi 6',
    },
    networks: [
      {
        ssid: 'RumahKu',
        bssid: 'aa:bb:cc:dd:ee:24',
        frequencyMHz: 2437,
        rssi: -50,
        capabilities: '[WPA2-PSK-CCMP][ESS]',
        channelWidthMHz: 40,
      },
      {
        ssid: 'RumahKu',
        bssid: 'aa:bb:cc:dd:ee:05',
        frequencyMHz: 5745,
        rssi: -62,
        capabilities: '[WPA2-PSK-CCMP][WPA3-SAE-CCMP][ESS]',
        channelWidthMHz: 80,
      },
      {
        ssid: 'Tetangga24',
        bssid: '11:22:33:44:55:66',
        frequencyMHz: 2412,
        rssi: -78,
        capabilities: '[ESS]',
      },
    ],
  });

  assert.equal(parsed.connection?.ssid, 'RumahKu');
  assert.equal(parsed.connection?.band, '5GHz');
  assert.equal(parsed.connection?.channel, 149);
  assert.equal(parsed.networks.length, 3);
  // Connected 5 GHz AP must be sorted first even though 2.4 GHz has stronger RSSI
  assert.equal(parsed.networks[0].bssid, 'aa:bb:cc:dd:ee:05');
  assert.equal(parsed.networks[0].isConnected, true);
  assert.equal(parsed.networks[0].isDualBandPeer, true);
  assert.equal(parsed.networks[1].isDualBandPeer, true);
  assert.equal(parsed.networks[2].isDualBandPeer, false);
});

test('filterWifiNetworks filters cleanly by 2.4GHz, 5GHz, and search query', () => {
  const snap = generatePreviewWifiSnapshot(null, 1);
  const only5 = filterWifiNetworks(snap.networks, '5GHz', '');
  const only24 = filterWifiNetworks(snap.networks, '2.4GHz', '');

  assert.ok(only5.length > 0);
  assert.ok(only5.every((ap) => ap.band === '5GHz'));
  assert.ok(only24.length > 0);
  assert.ok(only24.every((ap) => ap.band === '2.4GHz'));

  const biznet5 = filterWifiNetworks(snap.networks, '5GHz', 'biznet');
  assert.equal(biznet5.length, 1);
  assert.equal(biznet5[0].ssid, 'BiznetHome_RuangKerja');
  assert.equal(biznet5[0].band, '5GHz');
});

test('computeWifiBandStats counts bands and recommends least congested 2.4GHz channel', () => {
  const snap = generatePreviewWifiSnapshot(null, 1);
  const stats = computeWifiBandStats(snap.networks);
  assert.equal(stats.totalCount, snap.networks.length);
  assert.equal(stats.count24 + stats.count5, snap.networks.length);
  assert.ok([1, 6, 11].includes(stats.leastCongested24Channel));
  assert.ok(stats.dualBandSsidCount >= 2);
  assert.equal(classifyWifiRssi(-52).label, 'Sangat Baik');
  assert.equal(classifyWifiRssi(-85).label, 'Lemah');
});
