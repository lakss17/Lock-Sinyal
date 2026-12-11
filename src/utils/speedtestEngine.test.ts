import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesPerSecToMbps,
  calculatePingStats,
  classifySpeedQuality,
  computeSustainedThroughput,
  extractEdgeServerLabel,
  formatSpeedtestCsv,
  mapMbpsToGaugeRatio,
  runRealSpeedtest,
} from './speedtestEngine';
import type { SpeedtestResult } from '../types/rf';

test('bytesPerSecToMbps converts bytes and milliseconds accurately', () => {
  // 1,000,000 bytes in 1000 ms = 8 Mbps
  assert.equal(bytesPerSecToMbps(1_000_000, 1000), 8);
  // 12,500,000 bytes in 1000 ms = 100 Mbps
  assert.equal(bytesPerSecToMbps(12_500_000, 1000), 100);
  // Safe zero guards
  assert.equal(bytesPerSecToMbps(0, 1000), 0);
  assert.equal(bytesPerSecToMbps(1000, 0), 0);
  assert.equal(bytesPerSecToMbps(-50, 500), 0);
});

test('calculatePingStats trims single outlier spike and computes jitter', () => {
  // 5 samples with one big spike (120 ms)
  const stats = calculatePingStats([22, 24, 23, 25, 120]);
  // Sorted trimmed: [22, 23, 24, 25] -> median = 23.5 ms
  assert.equal(stats.pingMs, 23.5);
  assert.ok(stats.jitterMs > 0);

  const empty = calculatePingStats([]);
  assert.deepEqual(empty, { pingMs: 0, jitterMs: 0 });
});

test('computeSustainedThroughput discards initial TCP slow-start warmup', () => {
  // First 500ms slow ramp: 500 KB (8 Mbps), then steady 10 MB/s (80 Mbps) from 500ms..2500ms
  const snapshots = [
    { elapsedMs: 250, totalBytes: 200_000 },
    { elapsedMs: 500, totalBytes: 500_000 },
    { elapsedMs: 1000, totalBytes: 5_500_000 },
    { elapsedMs: 1500, totalBytes: 10_500_000 },
    { elapsedMs: 2000, totalBytes: 15_500_000 },
    { elapsedMs: 2500, totalBytes: 20_500_000 },
  ];
  const sustained = computeSustainedThroughput(snapshots);
  assert.equal(sustained, 80);
});

test('mapMbpsToGaugeRatio is monotonic and handles 4G & 5G scales', () => {
  assert.equal(mapMbpsToGaugeRatio(0), 0);
  assert.equal(mapMbpsToGaugeRatio(-5), 0);
  assert.equal(mapMbpsToGaugeRatio(10), 0.2);
  assert.equal(mapMbpsToGaugeRatio(25), 0.4);
  assert.equal(mapMbpsToGaugeRatio(100), 0.74);
  assert.equal(mapMbpsToGaugeRatio(500), 1);
  assert.equal(mapMbpsToGaugeRatio(900), 1);
  assert.ok(mapMbpsToGaugeRatio(35) > mapMbpsToGaugeRatio(25));
  assert.ok(mapMbpsToGaugeRatio(35) < mapMbpsToGaugeRatio(50));
});

test('classifySpeedQuality grades fast 4G+/5G and slow congested bands', () => {
  const fast = classifySpeedQuality(95, 28, 22);
  assert.equal(fast.label, 'Sangat Cepat');
  assert.equal(fast.level, 'excellent');

  const slow = classifySpeedQuality(3.2, 0.8, 110);
  assert.equal(slow.label, 'Lambat');
  assert.equal(slow.level, 'poor');
});

test('extractEdgeServerLabel parses Cloudflare Jakarta and Singapore IATA codes', () => {
  assert.equal(extractEdgeServerLabel('8f12ab34cdef-CGK'), 'Cloudflare Jakarta (CGK)');
  assert.equal(extractEdgeServerLabel('8f12ab34cdef-SIN'), 'Cloudflare Singapura (SIN)');
  assert.equal(extractEdgeServerLabel(null), 'Cloudflare Edge');
});

test('formatSpeedtestCsv includes RF band, operator, RSRP, SINR and speed metrics', () => {
  const row: SpeedtestResult = {
    id: 'st-1',
    timestamp: '10:15:30',
    epochMs: 1700000000000,
    pingMs: 24.5,
    jitterMs: 3.2,
    downloadMbps: 68.42,
    uploadMbps: 21.15,
    dataUsedMB: 18.4,
    serverLabel: 'Cloudflare Jakarta (CGK)',
    profile: 'standard',
    operatorName: 'XL Axiata',
    caLabel: '4G+ 3CA (B3+B1+B8)',
    pccBand: 'B3',
    rsrp: -89,
    sinr: 14.5,
    sinrAvailable: true,
    simSlot: 2,
  };
  const csv = formatSpeedtestCsv([row]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Kombo_Band_CA'));
  assert.ok(lines[1].includes('XL Axiata'));
  assert.ok(lines[1].includes('SIM 2'));
  assert.ok(lines[1].includes('68.42'));
  assert.ok(lines[1].includes('21.15'));
});

test('runRealSpeedtest executes ping, download, and upload phases with mocked fetch', async () => {
  let virtualTime = 1000;
  const phasesSeen = new Set<string>();

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('/__down?bytes=0')) {
      virtualTime += 22;
      return new Response(new ArrayBuffer(0), {
        status: 200,
        headers: { 'cf-ray': 'abc123456-CGK' },
      });
    }
    if (url.includes('/__down?bytes=')) {
      virtualTime += 1500;
      const buf = new Uint8Array(2_000_000);
      return new Response(buf, {
        status: 200,
        headers: { 'cf-ray': 'abc123456-CGK' },
      });
    }
    if (url.includes('/__up')) {
      virtualTime += 1500;
      const bodyLen = init?.body instanceof Uint8Array ? init.body.byteLength : 256_000;
      assert.ok(bodyLen > 0);
      return new Response('ok', { status: 200 });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const ac = new AbortController();
  const outcome = await runRealSpeedtest({
    profile: 'quick',
    signal: ac.signal,
    fetchFn: mockFetch,
    nowFn: () => virtualTime,
    onProgress: (p) => {
      phasesSeen.add(p.phase);
    },
  });

  assert.equal(outcome.serverLabel, 'Cloudflare Jakarta (CGK)');
  assert.ok(outcome.pingMs > 0);
  assert.ok(outcome.downloadMbps > 0);
  assert.ok(outcome.uploadMbps > 0);
  assert.ok(outcome.dataUsedMB > 0);
  assert.ok(phasesSeen.has('ping'));
  assert.ok(phasesSeen.has('download'));
  assert.ok(phasesSeen.has('upload'));
});
