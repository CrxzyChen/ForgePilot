/** Diagnostic only. No product scheduling, GC, workload or admission changes. */
import { Session } from 'node:inspector';
import { PerformanceObserver } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function startStudioHostAttribution(out) {
  const session = new Session(); session.connect();
  const post = (method, params = {}) => new Promise((yes, no) => session.post(method, params, (e, r) => e ? no(e) : yes(r)));
  const limits = { samplingIntervalUs: 1000, pulseMs: 5, gapThresholdMs: 20, maximumRecords: 20000, maximumProfileBytes: 64 * 1024 * 1024 };
  const origin = performance.timeOrigin, records = []; let overflow = 0, lastPulse = performance.now(), stopped = false;
  const record = row => { if (records.length < limits.maximumRecords) records.push(row); else overflow++; };
  const gc = new PerformanceObserver(list => { for (const e of list.getEntries()) record({ kind: 'gc', start: e.startTime, durationMs: e.duration, detail: e.detail }); });
  await post('Profiler.enable'); await post('Profiler.setSamplingInterval', { interval: limits.samplingIntervalUs });
  const startBefore = performance.now(); await post('Profiler.start'); const startAfter = performance.now();
  gc.observe({ entryTypes: ['gc'] });
  const pulse = setInterval(() => { const now = performance.now(), gap = now - lastPulse; if (gap > limits.gapThresholdMs) record({ kind: 'event-loop-gap', start: lastPulse, durationMs: gap }); lastPulse = now; }, limits.pulseMs);
  pulse.unref();
  return { async stop() {
    if (stopped) throw Error('HOST_ATTRIBUTION_ALREADY_STOPPED'); stopped = true;
    clearInterval(pulse); gc.disconnect();
    const stopBefore = performance.now(); let profile, failure;
    try { profile = (await post('Profiler.stop')).profile; }
    catch (error) { failure = String(error.stack ?? error); }
    const stopAfter = performance.now(); session.disconnect();
    const encoded = profile ? JSON.stringify(profile) : null, bytes = encoded ? Buffer.byteLength(encoded) : 0;
    if (encoded) await writeFile(join(out, 'cpu-profile.json'), encoded);
    const status = failure || overflow || bytes > limits.maximumProfileBytes ? 'INCOMPLETE' : 'COLLECTED_DIAGNOSTIC';
    const result = { identity: 'studio-host-attribution/1', status, pid: process.pid, limits, versions: process.versions,
      clock: { timeOriginUnixMs: origin, startBefore, startAfter, stopBefore, stopAfter, cpuStartUs: profile?.startTime, cpuEndUs: profile?.endTime },
      records, overflow, profileBytes: bytes, samples: profile?.samples?.length ?? 0, failure: failure ?? null, qualification: 'NOT_RUN', forcedGc: false };
    await writeFile(join(out, 'host-attribution.json'), JSON.stringify(result, null, 2));
    return result;
  } };
}
