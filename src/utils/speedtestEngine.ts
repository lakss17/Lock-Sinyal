import type { SignalLevel, SpeedtestProfile, SpeedtestResult, SpeedtestSample } from '../types/rf';

export interface SpeedtestLiveProgress {
  phase: 'ping' | 'download' | 'upload';
  progressPercent: number;
  currentMbps: number;
  pingMs: number | null;
  jitterMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  dataUsedBytes: number;
  serverLabel: string;
  samples: SpeedtestSample[];
}

export interface SpeedtestQualitySummary {
  label: 'Sangat Cepat' | 'Cepat' | 'Cukup' | 'Lambat';
  level: SignalLevel;
  summary: string;
  streaming: string;
  gaming: string;
  videoCall: string;
}

export interface ProfileSettings {
  id: SpeedtestProfile;
  label: string;
  quotaHint: string;
  downloadStreams: number;
  downloadMaxMs: number;
  downloadChunkBytes: number[];
  uploadStreams: number;
  uploadMaxMs: number;
  uploadChunkBytes: number[];
  pingSamples: number;
}

export const SPEEDTEST_PROFILES: Record<SpeedtestProfile, ProfileSettings> = {
  quick: {
    id: 'quick',
    label: 'Cepat',
    quotaHint: '~10–25 MB',
    downloadStreams: 2,
    downloadMaxMs: 5000,
    downloadChunkBytes: [1_000_000, 4_000_000, 8_000_000],
    uploadStreams: 2,
    uploadMaxMs: 4500,
    uploadChunkBytes: [256_000, 1_000_000, 2_000_000],
    pingSamples: 5,
  },
  standard: {
    id: 'standard',
    label: 'Standar',
    quotaHint: '~25–60 MB',
    downloadStreams: 3,
    downloadMaxMs: 8000,
    downloadChunkBytes: [2_000_000, 8_000_000, 20_000_000],
    uploadStreams: 2,
    uploadMaxMs: 6500,
    uploadChunkBytes: [512_000, 2_000_000, 4_000_000],
    pingSamples: 6,
  },
  intensive: {
    id: 'intensive',
    label: 'Intensif',
    quotaHint: '~60–150 MB',
    downloadStreams: 4,
    downloadMaxMs: 11000,
    downloadChunkBytes: [4_000_000, 16_000_000, 32_000_000],
    uploadStreams: 3,
    uploadMaxMs: 8500,
    uploadChunkBytes: [1_000_000, 3_000_000, 6_000_000],
    pingSamples: 8,
  },
};

const CLOUDFLARE_DOWN_BASE = 'https://speed.cloudflare.com/__down';
const CLOUDFLARE_UP_BASE = 'https://speed.cloudflare.com/__up';

export function bytesPerSecToMbps(bytes: number, durationMs: number): number {
  if (!Number.isFinite(bytes) || !Number.isFinite(durationMs) || bytes <= 0 || durationMs <= 0) {
    return 0;
  }
  const mbps = (bytes * 8) / (durationMs * 1000);
  return Math.round(mbps * 100) / 100;
}

export function calculatePingStats(rttsMs: number[]): { pingMs: number; jitterMs: number } {
  const valid = rttsMs.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length === 0) {
    return { pingMs: 0, jitterMs: 0 };
  }
  if (valid.length === 1) {
    return { pingMs: Math.round(valid[0] * 10) / 10, jitterMs: 0 };
  }

  // Compute jitter from consecutive valid RTT readings (mean absolute delta)
  let deltaSum = 0;
  for (let i = 1; i < valid.length; i++) {
    deltaSum += Math.abs(valid[i] - valid[i - 1]);
  }
  const jitterMs = Math.round((deltaSum / (valid.length - 1)) * 10) / 10;

  // Use sorted median (trimming single worst spike when >= 5 samples) for stable Ping
  const sorted = [...valid].sort((a, b) => a - b);
  const trimmed = sorted.length >= 5 ? sorted.slice(0, sorted.length - 1) : sorted;
  const mid = Math.floor(trimmed.length / 2);
  const median =
    trimmed.length % 2 === 1
      ? trimmed[mid]
      : (trimmed[mid - 1] + trimmed[mid]) / 2;

  return {
    pingMs: Math.round(median * 10) / 10,
    jitterMs,
  };
}

/**
 * Computes steady-state Mbps from cumulative byte snapshots, discarding initial TCP slow-start warmup
 * when enough timeline points are available.
 */
export function computeSustainedThroughput(
  snapshots: Array<{ elapsedMs: number; totalBytes: number }>
): number {
  const valid = snapshots
    .filter((s) => Number.isFinite(s.elapsedMs) && Number.isFinite(s.totalBytes) && s.elapsedMs > 0)
    .sort((a, b) => a.elapsedMs - b.elapsedMs);

  if (valid.length === 0) return 0;

  const last = valid[valid.length - 1];
  if (valid.length < 4 || last.elapsedMs < 1200) {
    return bytesPerSecToMbps(last.totalBytes, last.elapsedMs);
  }

  // Skip first 20% of duration (TCP slow-start ramp) to match Ookla/Cloudflare steady-state methodology
  const warmupCutoffMs = last.elapsedMs * 0.2;
  let startIdx = 0;
  for (let i = 0; i < valid.length - 1; i++) {
    if (valid[i].elapsedMs >= warmupCutoffMs) {
      startIdx = i;
      break;
    }
  }

  const start = valid[startIdx];
  const deltaBytes = last.totalBytes - start.totalBytes;
  const deltaMs = last.elapsedMs - start.elapsedMs;
  if (deltaBytes <= 0 || deltaMs <= 150) {
    return bytesPerSecToMbps(last.totalBytes, last.elapsedMs);
  }
  return bytesPerSecToMbps(deltaBytes, deltaMs);
}

/**
 * Piecewise non-linear mapping so both 4G (5-50 Mbps) and 5G (100-500+ Mbps) read clearly on the gauge.
 * Scale anchors: 0 -> 0, 10 -> 0.2, 25 -> 0.4, 50 -> 0.58, 100 -> 0.74, 250 -> 0.9, 500 -> 1.0
 */
export function mapMbpsToGaugeRatio(mbps: number): number {
  if (!Number.isFinite(mbps) || mbps <= 0) return 0;
  const stops: Array<[number, number]> = [
    [0, 0],
    [10, 0.2],
    [25, 0.4],
    [50, 0.58],
    [100, 0.74],
    [250, 0.9],
    [500, 1.0],
  ];

  if (mbps >= 500) return 1;
  for (let i = 1; i < stops.length; i++) {
    const [x0, y0] = stops[i - 1];
    const [x1, y1] = stops[i];
    if (mbps <= x1) {
      const t = (mbps - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return 1;
}

export function classifySpeedQuality(
  downloadMbps: number,
  uploadMbps: number,
  pingMs: number
): SpeedtestQualitySummary {
  const streaming =
    downloadMbps >= 35
      ? 'Streaming 4K lancar'
      : downloadMbps >= 15
        ? 'Streaming Full HD 1080p'
        : downloadMbps >= 5
          ? 'Streaming HD 720p'
          : 'Streaming SD / terbatas';

  const gaming =
    pingMs > 0 && pingMs <= 35
      ? 'Gaming kompetitif sangat responsif'
      : pingMs > 0 && pingMs <= 65
        ? 'Gaming online stabil'
        : 'Latensi tinggi untuk gaming';

  const videoCall =
    uploadMbps >= 10 && downloadMbps >= 15
      ? 'Video call HD & live stream stabil'
      : uploadMbps >= 3 && downloadMbps >= 5
        ? 'Video call standar lancar'
        : 'Upload sempit untuk video call';

  if (downloadMbps >= 60 && uploadMbps >= 15 && pingMs <= 45) {
    return {
      label: 'Sangat Cepat',
      level: 'excellent',
      summary: 'Kinerja band optimal untuk 4K, unduhan besar, dan gaming latensi rendah.',
      streaming,
      gaming,
      videoCall,
    };
  }
  if (downloadMbps >= 25 && uploadMbps >= 6 && pingMs <= 70) {
    return {
      label: 'Cepat',
      level: 'good',
      summary: 'Koneksi stabil dan responsif untuk pemakaian harian maupun kerja jarak jauh.',
      streaming,
      gaming,
      videoCall,
    };
  }
  if (downloadMbps >= 8 && uploadMbps >= 2) {
    return {
      label: 'Cukup',
      level: 'fair',
      summary: 'Memadai untuk browsing dan video HD; coba ubah kombinasi band CA untuk hasil lebih tinggi.',
      streaming,
      gaming,
      videoCall,
    };
  }
  return {
    label: 'Lambat',
    level: 'poor',
    summary: 'Throughput rendah atau padat (kongesti BTS). Coba pindah ke band dengan SINR lebih bersih.',
    streaming,
    gaming,
    videoCall,
  };
}

export function extractEdgeServerLabel(cfRayHeader: string | null): string {
  if (!cfRayHeader) return 'Cloudflare Edge';
  const parts = cfRayHeader.trim().split('-');
  const iata = parts[parts.length - 1]?.toUpperCase();
  if (iata && /^[A-Z]{3}$/.test(iata)) {
    const cityMap: Record<string, string> = {
      CGK: 'Jakarta (CGK)',
      SIN: 'Singapura (SIN)',
      SUB: 'Surabaya (SUB)',
      DPS: 'Denpasar (DPS)',
      KUL: 'Kuala Lumpur (KUL)',
      HKG: 'Hong Kong (HKG)',
      NRT: 'Tokyo (NRT)',
    };
    return `Cloudflare ${cityMap[iata] ?? iata}`;
  }
  return 'Cloudflare Edge';
}

export function formatSpeedtestCsv(results: SpeedtestResult[]): string {
  const header = [
    'Waktu',
    'Operator',
    'SIM',
    'Kombo_Band_CA',
    'RSRP_dBm',
    'SINR_dB',
    'Download_Mbps',
    'Upload_Mbps',
    'Ping_ms',
    'Jitter_ms',
    'Data_MB',
    'Server',
  ];

  const rows = results.map((r) => [
    r.timestamp,
    `"${r.operatorName.replace(/"/g, '""')}"`,
    `SIM ${r.simSlot}`,
    `"${r.caLabel.replace(/"/g, '""')}"`,
    r.rsrp !== null ? String(r.rsrp) : 'N/A',
    r.sinrAvailable && r.sinr !== null ? String(r.sinr) : 'N/A',
    r.downloadMbps.toFixed(2),
    r.uploadMbps.toFixed(2),
    r.pingMs.toFixed(1),
    r.jitterMs.toFixed(1),
    r.dataUsedMB.toFixed(2),
    `"${r.serverLabel.replace(/"/g, '""')}"`,
  ]);

  return [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
}

function createRandomPayload(byteLength: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(byteLength);
  const view = new Uint8Array(buffer);
  const step = 65536;
  const hasCrypto = typeof globalThis.crypto?.getRandomValues === 'function';

  for (let offset = 0; offset < byteLength; offset += step) {
    const len = Math.min(step, byteLength - offset);
    const slice = view.subarray(offset, offset + len);
    if (hasCrypto) {
      globalThis.crypto.getRandomValues(slice);
    } else {
      for (let i = 0; i < len; i++) {
        slice[i] = (offset + i * 31) & 0xff;
      }
    }
  }
  return view;
}

export interface RunSpeedtestOptions {
  profile: SpeedtestProfile;
  signal: AbortSignal;
  onProgress: (progress: SpeedtestLiveProgress) => void;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

export interface RawSpeedtestOutcome {
  pingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  dataUsedMB: number;
  serverLabel: string;
  samples: SpeedtestSample[];
}

export async function runRealSpeedtest(options: RunSpeedtestOptions): Promise<RawSpeedtestOutcome> {
  const {
    profile,
    signal,
    onProgress,
    fetchFn = globalThis.fetch.bind(globalThis),
    nowFn = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  } = options;

  const cfg = SPEEDTEST_PROFILES[profile];
  let serverLabel = 'Cloudflare Edge';
  let totalBytesTransferred = 0;
  const allSamples: SpeedtestSample[] = [];

  const checkAborted = () => {
    if (signal.aborted) {
      throw new DOMException('Speedtest dibatalkan', 'AbortError');
    }
  };

  // ---------------- PHASE 1: PING & JITTER ----------------
  onProgress({
    phase: 'ping',
    progressPercent: 4,
    currentMbps: 0,
    pingMs: null,
    jitterMs: null,
    downloadMbps: null,
    uploadMbps: null,
    dataUsedBytes: 0,
    serverLabel,
    samples: [],
  });

  const pingRtts: number[] = [];
  // Warmup connection (TLS handshake) + N probe requests
  for (let i = 0; i <= cfg.pingSamples; i++) {
    checkAborted();
    const t0 = nowFn();
    const probeUrl = `${CLOUDFLARE_DOWN_BASE}?bytes=0&_t=${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
    const res = await fetchFn(probeUrl, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (!res.ok) {
      throw new Error(`Server uji menolak permintaan ping (HTTP ${res.status})`);
    }
    await res.arrayBuffer();
    const dt = Math.max(0.5, nowFn() - t0);

    const ray = res.headers?.get?.('cf-ray') ?? null;
    if (ray) {
      serverLabel = extractEdgeServerLabel(ray);
    }

    // Discard index 0 (DNS/TLS cold handshake)
    if (i > 0) {
      pingRtts.push(dt);
      const stats = calculatePingStats(pingRtts);
      onProgress({
        phase: 'ping',
        progressPercent: Math.round(5 + (i / cfg.pingSamples) * 15),
        currentMbps: 0,
        pingMs: stats.pingMs,
        jitterMs: stats.jitterMs,
        downloadMbps: null,
        uploadMbps: null,
        dataUsedBytes: totalBytesTransferred,
        serverLabel,
        samples: [...allSamples],
      });
    }
  }

  const pingStats = calculatePingStats(pingRtts);

  // ---------------- PHASE 2: MULTI-STREAM DOWNLOAD ----------------
  checkAborted();
  const dlStart = nowFn();
  const dlDeadline = dlStart + cfg.downloadMaxMs;
  let dlBytes = 0;
  let lastDlSampleAt = dlStart;
  let lastDlSampleBytes = 0;
  const dlSnapshots: Array<{ elapsedMs: number; totalBytes: number }> = [];

  const dlAbortController = new AbortController();
  const onExternalAbortForDl = () => dlAbortController.abort();
  signal.addEventListener('abort', onExternalAbortForDl, { once: true });

  const dlTimeoutId = globalThis.setTimeout(() => {
    dlAbortController.abort();
  }, cfg.downloadMaxMs);

  const emitDownloadProgress = (force = false) => {
    const now = nowFn();
    const elapsed = Math.max(1, now - dlStart);
    const intervalMs = now - lastDlSampleAt;
    if (!force && intervalMs < 140) return;

    dlSnapshots.push({ elapsedMs: elapsed, totalBytes: dlBytes });
    const instBytes = dlBytes - lastDlSampleBytes;
    const instantMbps =
      intervalMs > 30
        ? bytesPerSecToMbps(instBytes, intervalMs)
        : bytesPerSecToMbps(dlBytes, elapsed);
    const sustained = computeSustainedThroughput(dlSnapshots);
    const displayMbps = dlSnapshots.length >= 3 ? Math.round((sustained * 0.65 + instantMbps * 0.35) * 100) / 100 : sustained;

    allSamples.push({
      elapsedMs: Math.round(elapsed),
      mbps: displayMbps,
      phase: 'download',
    });

    lastDlSampleAt = now;
    lastDlSampleBytes = dlBytes;

    const pct = Math.min(62, Math.round(20 + (elapsed / cfg.downloadMaxMs) * 42));
    onProgress({
      phase: 'download',
      progressPercent: pct,
      currentMbps: displayMbps,
      pingMs: pingStats.pingMs,
      jitterMs: pingStats.jitterMs,
      downloadMbps: sustained,
      uploadMbps: null,
      dataUsedBytes: totalBytesTransferred + dlBytes,
      serverLabel,
      samples: [...allSamples],
    });
  };

  const runDownloadWorker = async (workerId: number) => {
    let chunkIdx = 0;
    while (nowFn() < dlDeadline && !dlAbortController.signal.aborted) {
      const chunkBytes =
        cfg.downloadChunkBytes[Math.min(chunkIdx, cfg.downloadChunkBytes.length - 1)];
      chunkIdx += 1;
      const url = `${CLOUDFLARE_DOWN_BASE}?bytes=${chunkBytes}&_t=${Date.now()}_${workerId}_${chunkIdx}_${Math.random().toString(36).slice(2, 6)}`;

      try {
        const res = await fetchFn(url, {
          method: 'GET',
          cache: 'no-store',
          signal: dlAbortController.signal,
        });
        if (!res.ok) {
          throw new Error(`Server unduhan mengembalikan HTTP ${res.status}`);
        }

        const reader = res.body?.getReader?.();
        if (reader) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              dlBytes += value.byteLength;
              emitDownloadProgress(false);
            }
            if (nowFn() >= dlDeadline) {
              try {
                await reader.cancel();
              } catch {
                // Ignore stream cancel errors
              }
              break;
            }
          }
        } else {
          const buf = await res.arrayBuffer();
          dlBytes += buf.byteLength;
          emitDownloadProgress(true);
        }
      } catch (err) {
        if (signal.aborted) throw err;
        if (dlAbortController.signal.aborted) break;
        throw err;
      }
    }
  };

  try {
    await Promise.all(
      Array.from({ length: cfg.downloadStreams }, (_, idx) => runDownloadWorker(idx))
    );
  } finally {
    globalThis.clearTimeout(dlTimeoutId);
    signal.removeEventListener('abort', onExternalAbortForDl);
  }

  checkAborted();
  emitDownloadProgress(true);
  totalBytesTransferred += dlBytes;
  const finalDownloadMbps =
    dlSnapshots.length > 0
      ? computeSustainedThroughput(dlSnapshots)
      : bytesPerSecToMbps(dlBytes, Math.max(1, nowFn() - dlStart));

  if (dlBytes === 0) {
    throw new Error('Tidak ada data unduhan yang diterima dari server uji.');
  }

  // ---------------- PHASE 3: MULTI-STREAM UPLOAD ----------------
  checkAborted();
  const ulStart = nowFn();
  const ulDeadline = ulStart + cfg.uploadMaxMs;
  let ulBytes = 0;
  const ulSnapshots: Array<{ elapsedMs: number; totalBytes: number }> = [];

  const ulAbortController = new AbortController();
  const onExternalAbortForUl = () => ulAbortController.abort();
  signal.addEventListener('abort', onExternalAbortForUl, { once: true });

  const ulTimeoutId = globalThis.setTimeout(() => {
    ulAbortController.abort();
  }, cfg.uploadMaxMs);

  // Adapt starting payload size so slow connections finish at least several packets cleanly
  const uploadPayloadSizes =
    finalDownloadMbps < 10
      ? [128_000, 256_000, 512_000]
      : finalDownloadMbps < 35
        ? [256_000, 768_000, 1_500_000]
        : cfg.uploadChunkBytes;

  const cachedPayloads = uploadPayloadSizes.map((size) => createRandomPayload(size));

  const emitUploadProgress = () => {
    const now = nowFn();
    const elapsed = Math.max(1, now - ulStart);
    ulSnapshots.push({ elapsedMs: elapsed, totalBytes: ulBytes });
    const sustained = computeSustainedThroughput(ulSnapshots);

    allSamples.push({
      elapsedMs: Math.round(elapsed),
      mbps: sustained,
      phase: 'upload',
    });

    const pct = Math.min(98, Math.round(64 + (elapsed / cfg.uploadMaxMs) * 34));
    onProgress({
      phase: 'upload',
      progressPercent: pct,
      currentMbps: sustained,
      pingMs: pingStats.pingMs,
      jitterMs: pingStats.jitterMs,
      downloadMbps: finalDownloadMbps,
      uploadMbps: sustained,
      dataUsedBytes: totalBytesTransferred + ulBytes,
      serverLabel,
      samples: [...allSamples],
    });
  };

  onProgress({
    phase: 'upload',
    progressPercent: 64,
    currentMbps: 0,
    pingMs: pingStats.pingMs,
    jitterMs: pingStats.jitterMs,
    downloadMbps: finalDownloadMbps,
    uploadMbps: 0,
    dataUsedBytes: totalBytesTransferred,
    serverLabel,
    samples: [...allSamples],
  });

  let uploadError: Error | null = null;

  const runUploadWorker = async (workerId: number) => {
    let stepIdx = 0;
    while (nowFn() < ulDeadline && !ulAbortController.signal.aborted) {
      const payload = cachedPayloads[Math.min(stepIdx, cachedPayloads.length - 1)];
      stepIdx += 1;
      const url = `${CLOUDFLARE_UP_BASE}?_t=${Date.now()}_${workerId}_${stepIdx}_${Math.random().toString(36).slice(2, 6)}`;

      try {
        const res = await fetchFn(url, {
          method: 'POST',
          body: payload,
          cache: 'no-store',
          signal: ulAbortController.signal,
        });
        if (!res.ok) {
          throw new Error(`Server upload mengembalikan HTTP ${res.status}`);
        }
        await res.text().catch(() => '');
        ulBytes += payload.byteLength;
        emitUploadProgress();
      } catch (err) {
        if (signal.aborted) throw err;
        if (ulAbortController.signal.aborted) break;
        uploadError = err instanceof Error ? err : new Error('Gagal mengunggah paket uji');
        break;
      }
    }
  };

  try {
    await Promise.all(
      Array.from({ length: cfg.uploadStreams }, (_, idx) => runUploadWorker(idx))
    );
  } finally {
    globalThis.clearTimeout(ulTimeoutId);
    signal.removeEventListener('abort', onExternalAbortForUl);
  }

  checkAborted();
  totalBytesTransferred += ulBytes;

  if (ulBytes === 0 && uploadError) {
    throw uploadError;
  }

  const finalUploadMbps =
    ulSnapshots.length > 0
      ? computeSustainedThroughput(ulSnapshots)
      : bytesPerSecToMbps(ulBytes, Math.max(1, nowFn() - ulStart));

  const dataUsedMB = Math.round((totalBytesTransferred / (1024 * 1024)) * 100) / 100;

  return {
    pingMs: pingStats.pingMs,
    jitterMs: pingStats.jitterMs,
    downloadMbps: finalDownloadMbps,
    uploadMbps: finalUploadMbps,
    dataUsedMB,
    serverLabel,
    samples: allSamples,
  };
}
