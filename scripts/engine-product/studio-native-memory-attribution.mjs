/** One explicit memory dump per separately sealed trace; diagnostic only. */
import { open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function startStudioNativeMemoryAttribution(out, contents, metrics) {
  const selected = [6, 7, 8, 18, 19, 20, 36, 37, 38], rows = [];
  const limits = { traceBytes: 32 * 1024 * 1024, readBytes: 1024 * 1024, timeoutMs: 15000 };
  let stopped = false;
  const command = async (method, params = {}) => {
    let timer;
    try { return await Promise.race([contents.debugger.sendCommand(method, params), new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('NATIVE_MEMORY_COMMAND_TIMEOUT:' + method)), limits.timeoutMs);
    })]); } finally { clearTimeout(timer); }
  };
  return {
    async boundary(cycle) {
      if (!selected.includes(cycle)) return;
      if (stopped || rows.some(row => row.cycle === cycle)) throw Error('NATIVE_MEMORY_BOUNDARY_ORDER');
      const row = { cycle, status: 'STARTED', timeOriginUnixMs: performance.timeOrigin, started: performance.now(), forcedGc: false };
      rows.push(row);
      const stem = 'native-memory-' + cycle;
      let tracing = false, listener, completionTimer;
      try {
        row.metrics = metrics();
        row.heap = await command('Runtime.getHeapUsage');
        row.dom = await command('Memory.getDOMCounters');
        row.geometry = await contents.executeJavaScript('({dpi:devicePixelRatio,width:innerWidth,height:innerHeight})');
        await command('Tracing.start', { categories: '-*,disabled-by-default-memory-infra', transferMode: 'ReturnAsStream', streamFormat: 'json' });
        tracing = true;
        row.requestBefore = performance.now();
        row.dump = await command('Tracing.requestMemoryDump', { deterministic: false, levelOfDetail: 'detailed' });
        row.requestAfter = performance.now();
        if (row.dump.success !== true) throw Error('NATIVE_MEMORY_DUMP_UNAVAILABLE');
        const completed = new Promise((yes, no) => {
          completionTimer = setTimeout(() => no(Error('NATIVE_MEMORY_TRACE_TIMEOUT')), limits.timeoutMs);
          listener = (_event, method, params) => { if (method === 'Tracing.tracingComplete') { clearTimeout(completionTimer); yes(params); } };
          contents.debugger.on('message', listener);
        });
        // Attach the rejection handler immediately while Tracing.end is pending.
        completed.catch(() => {});
        await command('Tracing.end'); tracing = false;
        row.seal = await completed;
        if (!row.seal.stream || row.seal.dataLossOccurred) throw Error('NATIVE_MEMORY_TRACE_LOSS');
        const file = await open(join(out, stem + '-trace.json'), 'wx');
        row.bytes = 0;
        try {
          for (;;) {
            const part = await command('IO.read', { handle: row.seal.stream, size: limits.readBytes });
            const bytes = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8');
            row.bytes += bytes.length;
            if (row.bytes > limits.traceBytes) throw Error('NATIVE_MEMORY_TRACE_CAPACITY');
            await file.writeFile(bytes);
            if (part.eof) break;
          }
        } finally {
          await file.close();
          await command('IO.close', { handle: row.seal.stream });
        }
        row.status = 'SEALED';
      } catch (error) {
        row.status = 'INCOMPLETE'; row.error = String(error.stack ?? error);
        throw error;
      } finally {
        clearTimeout(completionTimer);
        if (listener) contents.debugger.off('message', listener);
        if (tracing) await command('Tracing.end').catch(error => { row.stopError = String(error); });
        row.completed = performance.now();
        await writeFile(join(out, stem + '.json'), JSON.stringify(row, null, 2));
      }
    },
    async stop() {
      if (stopped) throw Error('NATIVE_MEMORY_ALREADY_STOPPED');
      stopped = true;
      const complete = rows.length === selected.length && rows.every((r, i) => r.cycle === selected[i] && r.status === 'SEALED');
      const result = { identity: 'studio-native-memory-attribution/1', status: complete ? 'COLLECTED_DIAGNOSTIC' : 'INCOMPLETE',
        selected, rows, limits, forcedGc: false, qualification: 'NOT_RUN' };
      await writeFile(join(out, 'native-memory-attribution.json'), JSON.stringify(result, null, 2));
      return result;
    },
  };
}
