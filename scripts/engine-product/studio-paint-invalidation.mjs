/** Bounded diagnostic windows; never part of product memory qualification. */
import { open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function createPaintInvalidationTrace(out, debuggerPort) {
  const command = (method, params = {}) => debuggerPort.sendCommand(method, params);
  const rows = [];
  let active;
  async function documentSnapshot(stem) {
    const document = await command('DOM.getDocument', { depth: -1, pierce: false });
    const json = JSON.stringify(document);
    if (Buffer.byteLength(json) > 4 * 1024 * 1024) throw Error('PAINT_DOM_CAPACITY');
    await writeFile(join(out, stem + '-dom.json'), json, { flag: 'wx' });
  }
  return {
    async start(cycle, frame) {
      if (active || rows.length >= 6 || ![20, 80].includes(frame)) throw Error('PAINT_TRACE_ORDER');
      const row = { cycle, frame, status: 'STARTED', stem: `paint-${cycle}-${frame}` };
      rows.push(row); active = row;
      await documentSnapshot(row.stem + '-before');
      await command('Tracing.start', {
        categories: '-*,devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.invalidationTracking,blink,disabled-by-default-blink.debug.paint',
        transferMode: 'ReturnAsStream', streamFormat: 'json',
      });
    },
    async stop() {
      if (!active) throw Error('PAINT_TRACE_NOT_STARTED');
      const row = active;
      let listener, timer;
      const completed = new Promise((resolve, reject) => {
        listener = (_event, method, params) => { if (method === 'Tracing.tracingComplete') resolve(params); };
        debuggerPort.on('message', listener);
        timer = setTimeout(() => reject(Error('PAINT_TRACE_SEAL_TIMEOUT')), 15000);
      });
      completed.catch(() => {});
      try {
        await command('Tracing.end');
        const seal = await completed;
        if (!seal.stream || seal.dataLossOccurred) throw Error('PAINT_TRACE_LOSS');
        const file = await open(join(out, row.stem + '-trace.json'), 'wx');
        row.bytes = 0;
        try {
          for (;;) {
            const part = await command('IO.read', { handle: seal.stream, size: 1024 * 1024 });
            const bytes = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8');
            row.bytes += bytes.length;
            if (row.bytes > 32 * 1024 * 1024) throw Error('PAINT_TRACE_CAPACITY');
            await file.writeFile(bytes);
            if (part.eof) break;
          }
        } finally { await file.close(); await command('IO.close', { handle: seal.stream }); }
        await documentSnapshot(row.stem + '-after');
        row.status = 'SEALED'; active = undefined;
      } catch (error) { row.status = 'INCOMPLETE'; row.error = String(error.stack ?? error); throw error; }
      finally {
        clearTimeout(timer); debuggerPort.off('message', listener);
        await writeFile(join(out, 'paint-traces.json'), JSON.stringify({ rows, qualification: 'NOT_RUN' }, null, 2));
      }
    },
  };
}
