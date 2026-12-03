/** Extend the isolated main trace; never alter reply fields or admission checks. */
const o='(globalThis as any).__n08HostWait';
const emit=(kind,value='0')=>`if(pending.op==='advanceSummary')${o}?.mark(${kind},${value});`;
export const hostReceiptPatches={
 'native-session-host.ts':[
  ["      this.#worker!.postMessage({ kind: 'request', id, op, args });",
   `      if(op==='advanceSummary')${o}?.mark(17,id);this.#worker!.postMessage({ kind: 'request', id, op, args });if(op==='advanceSummary')${o}?.mark(18,id);`],
  ['        clearTimeout(pending.timer);\n        this.#pending.delete(message.id);',
   `        ${emit(20,'message.id')}clearTimeout(pending.timer);\n        this.#pending.delete(message.id);`],
  ['            const value = decodeNativeHostReply(pending.op, message);',
   `            const value = decodeNativeHostReply(pending.op, message);${emit(21)}`],
  ['              this.#audio.apply(',`              ${emit(22)}this.#audio.apply(`],
  ['              this.#render.apply(message.presentation.render,message.presentation.identity);',
   `              ${emit(23)}this.#render.apply(message.presentation.render,message.presentation.identity);${emit(24)}`],
  ['            pending.resolve(value);',`            ${emit(25)}pending.resolve(value);`],
 ],
};
