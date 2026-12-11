import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExecutableRootScript,
  calculateBandBitmask,
  calculateCAThroughput,
  classifySignalMetric,
  formatLogsAsCsv,
  generateAndroidCommands,
  generateShellScript,
  generateTelemetryFrame,
} from './rfEngine';
import type { LockConfiguration } from '../types/rf';

const baseConfig: LockConfiguration = {
  accessMode: 'root',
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
    pci: 214,
    arfcn: 1850,
    bandId: 'B3',
  },
};

test('calculateBandBitmask computes exact 64-bit 3GPP NV hex bitmask for B1+B3+B40', () => {
  // B1 = bit 0 (1), B3 = bit 2 (4), B40 = bit 39 (0x8000000000)
  // Combined = 0x0000008000000005
  const mask = calculateBandBitmask([1, 3, 40]);
  assert.equal(mask.hex, '0x0000008000000005');
  assert.equal(mask.nvLowHex, '0x00000005');
  assert.equal(mask.nvHighHex, '0x00000080');
  assert.equal(mask.count, 3);
});

test('calculateBandBitmask handles high 5G NR bands like n78 without overflow', () => {
  const mask = calculateBandBitmask([40, 78]);
  assert.equal(mask.count, 2);
  // 2^39 + 2^77
  const expected = (1n << 39n) | (1n << 77n);
  assert.equal(mask.decimal, expected.toString(10));
});

test('calculateCAThroughput aggregates bandwidth and validates EN-DC (5G NSA) rules', () => {
  const res = calculateCAThroughput(baseConfig);
  assert.equal(res.isValid, true);
  assert.equal(res.warnings.length, 0);
  assert.equal(res.lteBandwidthMHz, 55);
  assert.equal(res.nrBandwidthMHz, 40);
  assert.equal(res.totalBandwidthMHz, 95);
  assert.equal(res.caNotation, 'EN-DC 4CC (B3+B1+B40+n40)');
  assert.ok(res.peakDlMbps > 1000, 'Expected peak DL > 1000 Mbps for 95 MHz 4x4 256QAM');
});

test('calculateCAThroughput emits warning when 5G NSA lacks 4G anchor band', () => {
  const invalidNsa: LockConfiguration = {
    ...baseConfig,
    networkMode: 'NR_NSA',
    pccBandId: 'n40',
    pccBandwidthMHz: 40,
    sccSlots: [{ bandId: 'n78', bandwidthMHz: 100 }],
  };
  const res = calculateCAThroughput(invalidNsa);
  assert.equal(res.isValid, false);
  assert.ok(res.warnings.some((w) => w.includes('anchor 4G LTE')));
});

test('classifySignalMetric classifies RSRP, RSRQ, and SINR thresholds accurately', () => {
  assert.equal(classifySignalMetric('rsrp', -76).level, 'excellent');
  assert.equal(classifySignalMetric('rsrp', -90).level, 'good');
  assert.equal(classifySignalMetric('rsrp', -102).level, 'fair');
  assert.equal(classifySignalMetric('rsrp', -115).level, 'poor');

  assert.equal(classifySignalMetric('sinr', 22).label, 'Sangat Baik');
  assert.equal(classifySignalMetric('rsrq', -18.5).label, 'Lemah');
});

test('generateAndroidCommands differentiates Root vs Non-Root and includes PCI lock when enabled', () => {
  const rootWithPci: LockConfiguration = {
    ...baseConfig,
    accessMode: 'root',
    pciLock: { enabled: true, pci: 312, arfcn: 1850, bandId: 'B3' },
  };
  const rootCmds = generateAndroidCommands(rootWithPci);
  assert.ok(rootCmds.every((c) => c.requiresRoot));
  assert.ok(rootCmds.some((c) => c.command.includes('AT+QNWLOCK')));
  assert.ok(rootCmds.some((c) => c.command.includes('0x0000008000000005')));

  const nonRootConfig: LockConfiguration = {
    ...baseConfig,
    accessMode: 'non-root',
    chipset: 'samsung',
  };
  const nonRootCmds = generateAndroidCommands(nonRootConfig);
  assert.ok(nonRootCmds.every((c) => !c.requiresRoot));
  assert.ok(nonRootCmds.some((c) => c.dialCode === '*#2263#'));
  assert.ok(nonRootCmds.some((c) => c.command.includes('adb shell')));

  const script = generateShellScript(rootWithPci);
  assert.ok(script.startsWith('#!/system/bin/sh'));
});

test('generateTelemetryFrame produces carriers matching locked config and CSV export formats cleanly', () => {
  const frame = generateTelemetryFrame(baseConfig, 1, 1735689600000);
  assert.equal(frame.carriers.length, 4);
  assert.equal(frame.carriers[0].role, 'PCC');
  assert.equal(frame.carriers[0].bandId, 'B3');
  assert.ok(frame.point.rsrp <= -62 && frame.point.rsrp >= -124);

  const csv = formatLogsAsCsv([frame.point]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('RSRP (dBm)'));
  assert.ok(lines[1].includes('B3'));
});

test('buildExecutableRootScript strips outer su -c wrappers and comments for native root execution', () => {
  const script = buildExecutableRootScript({
    ...baseConfig,
    accessMode: 'root',
    networkMode: 'LTE_ONLY',
    locked4GBands: ['B1', 'B3'],
    locked5GBands: [],
  });
  assert.ok(!script.includes('su -c'), 'Should not double-nest su -c');
  assert.ok(!script.includes('# '), 'Should omit comment lines');
  assert.ok(script.includes('settings put global preferred_network_mode1 11'));
  assert.ok(script.includes('AT+QNWPREFCFG="lte_band",1:3'));
});
