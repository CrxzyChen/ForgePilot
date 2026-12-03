import type { NativeUiStatePublication } from '../contracts/native-ui-protocol.ts';
/** One in-flight update; pending state is coalesced by stable node ID. Never
 * retain an unbounded event log. Input activations are not coalesced here. */
export class NativeUiPublicationQueue {
  #token: string | undefined;
  #inFlight: number | undefined;
  #pending = new Map<string, NativeUiStatePublication['updates'][number]>();
  #latest: NativeUiStatePublication | undefined;
  readonly send: (value: NativeUiStatePublication) => void;
  constructor(send: (value: NativeUiStatePublication) => void) {this.send=send;}
  get work() {return {inFlight:this.#inFlight===undefined?0:1,pendingNodes:this.#pending.size};}
  watch(token: string | undefined) {
    this.#token=token;this.#inFlight=undefined;this.#pending.clear();this.#latest=undefined;
  }
  unwatch(token: string) {if(token===this.#token)this.watch(undefined);}
  push(value: NativeUiStatePublication) {
    if(value.token!==this.#token)return;
    for(const update of value.updates) {
      const id=(update.node as {id:string}).id;
      if(!this.#pending.has(id) && this.#pending.size>=4096)throw Error('NATIVE_UI_PUBLICATION_CAPACITY');
      this.#pending.set(id,update);
    }
    this.#latest=value;this.#flush();
  }
  ack(token: string, sequence: number) {
    if(token!==this.#token || sequence!==this.#inFlight)return;
    this.#inFlight=undefined;this.#flush();
  }
  #flush() {
    if(this.#inFlight!==undefined || !this.#latest)return;
    const value={...this.#latest,updates:[...this.#pending.values()]};
    this.#latest=undefined;this.#pending.clear();this.#inFlight=value.sequence;
    this.send(value);
  }
}
