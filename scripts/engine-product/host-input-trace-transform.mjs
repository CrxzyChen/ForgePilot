import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function hostTraceTransform(code, file, edits) {
  const name = resolve(file);
  const host = resolve('studio/runtime-host/native-session-host.ts');
  const control = resolve('studio/workspace/runtime-control-service.ts');
  if (name !== host && name !== control) return code;
  const original = code;
  code = code.replaceAll('\r\n', '\n');
  const event = (kind, owner, data) => `(globalThis as any).__n08HostInputTrace?.event('${kind}',${owner},${data});`;
  function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); }
  if (name === host) {
    code = readFileSync('scripts/engine-product/diagnostic-host-input-trace.ts', 'utf8') + '\n' + code;
    replace("      this.#worker!.postMessage({ kind: 'request', id, op, args });",
      event('sendBegin', 'this', '{id,op,tick:this.#tick}') + "\n      this.#worker!.postMessage({ kind: 'request', id, op, args });\n" + event('sendEnd','this','{id,op,tick:this.#tick}'));
    replace("      case 'reply': {", "      case 'reply': {\n" + event('replyEnter','this','{id:message.id,tick:message.tick}'));
    replace('            const value = decodeNativeHostReply(pending.op, message);',
      event('decodeBegin','this','{id:message.id,tick:message.tick}') + '\n            const value = decodeNativeHostReply(pending.op, message);\n' + event('decodeEnd','this','{id:message.id,tick:message.tick}'));
    replace('            pending.resolve(value);', event('adoptEnd','this','{id:message.id,tick:message.tick}') + '\n            pending.resolve(value);');
  } else {
    replace('    const pending = session.persistenceEnabled', event('advanceBegin','session','{auditId:audit.id,first,count,sequences}') + '\n    const pending = session.persistenceEnabled');
    replace('      const result = await pending;', '      const result = await pending;\n' + event('advanceReturn','session','{auditId:audit.id,first,count}'));
    replace('      accounted = true;', event('applied','session','{auditId:audit.id,first,committedEnd}') + '\n      accounted = true;');
    const emit = "      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));";
    replace(emit, event('commitEmitBegin','session','{auditId:audit.id,first,committedEnd}') + '\n' + emit + '\n' + event('commitEmitEnd','session','{auditId:audit.id,first,committedEnd}'));
    const accept = '    const inputSequence = this.#inputAudit.accept(tick, action, value, source);';
    replace(accept, accept + '\n' + event('accept','this.#require()','{auditId:this.#inputAudit.id,sequence:inputSequence,tick}'));
    const returned = '    return {\n      tick,\n      action,\n      value,\n      source: source as Source,\n      auditId: this.#inputAudit.id,\n      inputSequence,\n    };';
    replace(returned, event('queueReturn','this.#require()','{auditId:this.#inputAudit.id,sequence:inputSequence,tick}') + '\n' + returned);
  }
  edits.push({ path:name, diagnostic:'n08-host-input-trace/1', originalLength:original.length });
  return code;
}
