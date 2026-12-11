import test from 'node:test';
import assert from 'node:assert/strict';
import {
  earfcnToLteBand,
  nrarfcnToNrBand,
  parseNativeRadioSnapshot,
  parseRootDumpsysCarriers,
  resolveOperatorName,
  type NativeRadioSnapshot,
} from './nativeParser';

test('earfcnToLteBand and nrarfcnToNrBand accurately decode Indonesian 4G and 5G frequencies', () => {
  assert.equal(earfcnToLteBand(1850)?.band, 3);
  assert.equal(earfcnToLteBand(500)?.band, 1);
  assert.equal(earfcnToLteBand(3600)?.band, 8);
  assert.equal(earfcnToLteBand(38750)?.band, 40);
  assert.equal(earfcnToLteBand(2525)?.band, 5);

  assert.equal(nrarfcnToNrBand(465000)?.band, 40);
  assert.equal(nrarfcnToNrBand(368000)?.band, 3);
  assert.equal(nrarfcnToNrBand(632628)?.band, 78);
});

test('resolveOperatorName accurately detects XL Axiata, Telkomsel, Indosat, and Smartfren', () => {
  assert.equal(resolveOperatorName('XL', '51011').name, 'XL');
  assert.equal(resolveOperatorName('', '51011').name, 'XL Axiata');
  assert.equal(resolveOperatorName('', '51011').plmn, '510-11');
  assert.equal(resolveOperatorName('', '51009').name, 'Smartfren');
  assert.equal(resolveOperatorName('', '51001').name, 'Indosat Ooredoo Hutchison');
});

test('parseNativeRadioSnapshot reports real XL 4G LTE without falsely claiming 5G NSA or Telkomsel', () => {
  const xl4gSnapshot: NativeRadioSnapshot = {
    granted: true,
    activeSubId: 2,
    simSlot: 1,
    sims: [
      {
        subscriptionId: 2,
        simSlotIndex: 0,
        carrierName: 'XL Axiata',
        displayName: 'XL 4G',
        mcc: '510',
        mnc: '11',
      },
    ],
    operatorName: 'XL Axiata',
    networkOperatorNumeric: '51011',
    dataNetworkType: 'LTE',
    overrideNetworkType: 'NONE',
    isUsingCarrierAggregation: false,
    cellBandwidthsKhz: [20000],
    nrState: 'NONE',
    cells: [
      {
        type: 'LTE',
        registered: true,
        band: null, // Test EARFCN fallback!
        arfcn: 1850,
        pci: 241,
        ci: (512345 << 8) | 12,
        tac: 4120,
        bandwidthKhz: 20000,
        rsrp: -91,
        rsrq: -10,
        sinr: 14,
        rssi: -65,
        cqi: 11,
        timingAdvance: 5,
        mcc: '510',
        mnc: '11',
        operatorAlpha: 'XL',
      },
    ],
    timestampMs: 1735689600000,
  };

  const parsed = parseNativeRadioSnapshot(xl4gSnapshot);
  assert.equal(parsed.operatorName, 'XL Axiata');
  assert.equal(parsed.plmn, '510-11');
  assert.equal(parsed.networkBadge, '4G LTE');
  assert.equal(parsed.isCaActive, false);
  assert.equal(parsed.totalBandwidthMHz, 20);
  assert.equal(parsed.frame.carriers.length, 1);
  assert.equal(parsed.frame.carriers[0].bandId, 'B3');
  assert.equal(parsed.frame.servingCellId, '512345-12');
});

test('parseNativeRadioSnapshot detects 4G+ 2CA when Android ServiceState reports multiple cellBandwidths', () => {
  const caSnapshot: NativeRadioSnapshot = {
    granted: true,
    activeSubId: 2,
    simSlot: 1,
    sims: [],
    operatorName: 'XL Axiata',
    networkOperatorNumeric: '51011',
    dataNetworkType: 'LTE',
    overrideNetworkType: 'LTE_CA',
    isUsingCarrierAggregation: true,
    cellBandwidthsKhz: [20000, 15000],
    nrState: 'NONE',
    cells: [
      {
        type: 'LTE',
        registered: true,
        band: 3,
        arfcn: 1850,
        pci: 101,
        ci: 256001,
        tac: 1200,
        bandwidthKhz: 20000,
        rsrp: -88,
        rsrq: -9,
        sinr: 17,
        rssi: -62,
        cqi: 12,
        timingAdvance: 3,
        mcc: '510',
        mnc: '11',
        operatorAlpha: 'XL',
      },
      {
        type: 'LTE',
        registered: false,
        band: 1,
        arfcn: 500,
        pci: 102,
        ci: null,
        tac: null,
        bandwidthKhz: 15000,
        rsrp: -94,
        rsrq: -11,
        sinr: 12,
        rssi: null,
        cqi: null,
        timingAdvance: null,
        mcc: '510',
        mnc: '11',
        operatorAlpha: null,
      },
    ],
    timestampMs: 1735689600000,
  };

  const parsed = parseNativeRadioSnapshot(caSnapshot);
  assert.equal(parsed.networkBadge, '4G+ 2CA');
  assert.equal(parsed.isCaActive, true);
  assert.equal(parsed.totalBandwidthMHz, 35);
  assert.equal(parsed.frame.carriers.length, 2);
  assert.equal(parsed.frame.carriers[0].bandId, 'B3');
  assert.equal(parsed.frame.carriers[1].bandId, 'B1*');
});

test('parseRootDumpsysCarriers parses PhysicalChannelConfig blocks cleanly', () => {
  const sample = `
    mPhysicalChannelConfigs=[
      {mConnectionStatus=PrimaryServing,mCellBandwidthDownlinkKhz=20000,mNetworkType=LTE,mDownlinkChannelNumber=1850,mPhysicalCellId=120,mBand=3},
      {mConnectionStatus=SecondaryServing,mCellBandwidthDownlinkKhz=15000,mNetworkType=LTE,mDownlinkChannelNumber=500,mPhysicalCellId=121,mBand=1},
      {mConnectionStatus=SecondaryServing,mCellBandwidthDownlinkKhz=40000,mNetworkType=NR,mDownlinkChannelNumber=465000,mPhysicalCellId=304,mBand=40}
    ]
  `;
  const carriers = parseRootDumpsysCarriers(sample);
  assert.equal(carriers.length, 3);
  assert.equal(carriers[0].role, 'PCC');
  assert.equal(carriers[0].bandId, 'B3');
  assert.equal(carriers[1].bandId, 'B1');
  assert.equal(carriers[2].bandId, 'n40');
  assert.equal(carriers[2].generation, '5G');
});
