/** Passive host-clock pipe observation; bounded diagnostic, never qualification. */
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';

export function observeRuntimeLines(onLine) {
  let bytes = 0, chunks = 0;
  return chunk => {
    for (let start = 0; start < chunk.length;) {
      const end = chunk.indexOf(10, start), length = (end < 0 ? chunk.length : end + 1) - start;
      bytes += length; chunks++;
      if (end < 0) break;
      onLine({ bytes, chunks }); bytes = 0; chunks = 0; start = end + 1;
    }
  };
}

export function startStudioTransportAttribution(executable, output) {
  const selected = resolve(executable).toLowerCase(), spawn = childProcess.spawn;
  const children = [], errors = [], limits = { children: 96, recent: 128, longest: 16, bytes: 16 * 1024 * 1024 };
  let stopped = false;
  const now = () => performance.now();
  function attach(child, mode) {
    if (children.length >= limits.children) { errors.push('TRANSPORT_CHILD_LIMIT'); return; }
    const state = { ordinal: children.length, pid: child.pid, mode, createdAt: now(), events: 0, replaced: 0, recent: [], longest: {}, counts: {}, closed: false };
    children.push(state);
    let pending, permit, schedulerBuffer = '', runtimeFirstByte;
    const requests = new Map();
    function record(kind, extra = {}) {
      const row = { sequence: state.events++, at: now(), kind, ...extra };
      state.counts[kind] = (state.counts[kind] ?? 0) + 1;
      if (state.recent.length === limits.recent) { state.recent.shift(); state.replaced++; }
      state.recent.push(row); return row;
    }
    function interval(metric, started, details = {}) {
      const row = { started, completed: now(), durationMs: now() - started, ...details };
      const list = state.longest[metric] ??= []; list.push(row); list.sort((a, b) => b.durationMs - a.durationMs);
      if (list.length > limits.longest) list.pop();
    }
    function observeWrite(chunk) {
      if (mode === 'scheduler') {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        if (text.length > 4096) throw Error('SCHEDULE_OBSERVER_REQUEST_LIMIT');
        const value = JSON.parse(text); if (requests.size >= 16) throw Error('SCHEDULE_OBSERVER_PENDING_LIMIT');
        requests.set(value.id, { at: now(), op: value.action.op });
        record('schedule-write', { id: value.id, action: value.action });
        if (value.action.op === 'complete') {
          if (!permit || permit.epoch !== value.action.epoch || permit.permit !== value.action.permit) throw Error('SCHEDULE_OBSERVER_PERMIT_MISMATCH');
          interval('permitToCompleteWrite', permit.at, { epoch: permit.epoch, permit: permit.permit, executed: value.action.executed }); permit = undefined;
        }
      } else {
        if (pending) throw Error('RUNTIME_OBSERVER_OVERLAP');
        const prefix = typeof chunk === 'string' ? chunk.slice(0, 256) : chunk.subarray(0, 256).toString('utf8');
        const op = /"op"\s*:\s*"([a-z_]+)"/u.exec(prefix)?.[1] ?? 'unknown';
        pending = { at: now(), op }; runtimeFirstByte = false; record('runtime-write', { op });
      }
    }
    const write = child.stdin.write;
    child.stdin.write = function (...args) {
      try { observeWrite(args[0]); } catch (e) { errors.push(String(e)); }
      try { return Reflect.apply(write, this, args); }
      catch (e) { record('write-error', { error: String(e) }); throw e; }
    };
    const runtimeLines = observeRuntimeLines(({ bytes, chunks }) => {
      if (!pending) { errors.push('RUNTIME_OBSERVER_UNSOLICITED_REPLY'); return; }
      interval('runtimeReply', pending.at, { op: pending.op, bytes, chunks });
      record('runtime-reply', { op: pending.op, bytes, chunks }); pending = undefined;
    });
    const data = chunk => {
      try {
        if (mode === 'runtime') {
          if (pending && !runtimeFirstByte) { interval('runtimeFirstByte', pending.at, { op: pending.op }); runtimeFirstByte = true; }
          runtimeLines(chunk); return;
        }
        schedulerBuffer += chunk.toString('utf8');
        if (schedulerBuffer.length > 4096) throw Error('SCHEDULE_OBSERVER_REPLY_LIMIT');
        for (let end; (end = schedulerBuffer.indexOf('\n')) >= 0;) {
          const value = JSON.parse(schedulerBuffer.slice(0, end)); schedulerBuffer = schedulerBuffer.slice(end + 1);
          record('schedule-reply', { value });
          if (value.status === 'tick') {
            if (permit) throw Error('SCHEDULE_OBSERVER_OVERLAPPING_PERMIT');
            permit = { at: now(), epoch: value.epoch, permit: value.permit };
          } else if (value.status === 'ack') {
            const request = requests.get(value.id); if (!request) throw Error('SCHEDULE_OBSERVER_ACK_IDENTITY');
            interval('scheduleAck', request.at, { id: value.id, op: request.op }); requests.delete(value.id);
          }
        }
      } catch (e) { errors.push(String(e)); }
    };
    child.stdout.on('data', data);
    child.once('close', (code, signal) => {
      record('close', { code, signal }); state.closed = true; state.closedAt = now();
      state.pendingAtClose = { runtime: pending ?? null, permit: permit ?? null, requests: [...requests] };
    });
    state.detach = () => { child.stdin.write = write; child.stdout.off('data', data); };
  }
  childProcess.spawn = function (...args) {
    const child = Reflect.apply(spawn, this, args);
    if (!stopped && typeof args[0] === 'string' && resolve(args[0]).toLowerCase() === selected) {
      const argv = Array.isArray(args[1]) ? args[1] : [];
      if (argv.length === 0) attach(child, 'runtime');
      else if (argv.length === 1 && argv[0] === '--host-schedule') attach(child, 'scheduler');
    }
    return child;
  };
  syncBuiltinESMExports();
  return { async stop() {
    if (stopped) throw Error('TRANSPORT_OBSERVER_ALREADY_STOPPED'); stopped = true;
    childProcess.spawn = spawn; syncBuiltinESMExports();
    for (const child of children) { child.detach(); delete child.detach; }
    const result = { identity: 'studio-transport-attribution/1', status: errors.length ? 'INCOMPLETE' : 'COLLECTED_DIAGNOSTIC',
      clock: { timeOriginUnixMs: performance.timeOrigin, stoppedAt: now() }, limits, children, errors, qualification: 'NOT_RUN', forcedGc: false };
    let encoded = JSON.stringify(result, null, 2);
    if (Buffer.byteLength(encoded) > limits.bytes) { result.status = 'INCOMPLETE'; errors.push('TRANSPORT_OBSERVER_BYTES'); encoded = JSON.stringify(result, null, 2); }
    await writeFile(output, encoded); return result;
  } };
}
