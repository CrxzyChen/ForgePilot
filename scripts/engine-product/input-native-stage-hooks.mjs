/** Additional isolated-build hooks; native tracing uses the existing bounded CLI. */
export function extendNativeStages(add) {
  const host='studio/runtime-host/native-session-host.ts',worker='studio/workspace/runtime-session-worker.ts',client='studio/runtime-host/adapters/native-runtime-client.ts';
  add('studio/runtime-host/spawn-native-worker-pipes.ts', 'return spawn(executable, [], {', "return spawn(executable, ['--trace-compound-cost','--trace-compound-after-tick=600'], {");
  add(host, 'spawn(this.#executable, [], {', "spawn(this.#executable, ['--trace-compound-cost','--trace-compound-after-tick=600'], {");
  add(host, "      case 'reply': {", `      case 'reply': {
        if((message as any).__n08NativeTrace)__n08WriteRpc(process.env.N08_WINDOW_OUTPUT+'/input-native-compound.json',JSON.stringify((message as any).__n08NativeTrace));`);
  add(worker, 'native:undefined as any}:undefined;', 'native:undefined as any,client:undefined as any}:undefined;');
  add(worker, 'n08.native=(globalThis as any).__n08NativeStages.get(n08.tick)', 'n08.client=(globalThis as any).__n08ClientStages.get(n08.tick),(globalThis as any).__n08ClientStages.delete(n08.tick),n08.native=(globalThis as any).__n08NativeStages.get(n08.tick)');
  add(worker, "      presentation: op === 'commitFrontier' ? undefined : presentation(),", `      ...(op==='dispose'?{__n08NativeTrace:{identity:'n08-input-native-compound/1',pid:process.pid,threadId:__n08WorkerThread,...(globalThis as any).__n08NativeDiagnostic,clientOverflow:(globalThis as any).__n08ClientOverflow??0}}:{}),
      presentation: op === 'commitFrontier' ? undefined : presentation(),`);
  add(client, 'type Pending = {', 'type Pending = {\n  n08?: Array<[string,number,number]>;');
  add(client, '    let frame: string;', `    const n08Command=command as any;
    const n08=n08Command?.op==='advance_controller'&&n08Command.request.advance.inputs.some((f:unknown[])=>f.length)?[['created',performance.now(),0]] as Array<[string,number,number]>:undefined;
    if(n08){(globalThis as any).__n08ClientStages??=new Map();(globalThis as any).__n08ClientStages.set(n08Command.request.advance.expected_tick,n08);}
    let frame: string;`);
  add(client, '      this.#queue.push({', '      this.#queue.push({\n        n08,');
  add(client, '    this.#child.stdin.write(next.frame);', "    next.n08?.push(['dispatch',performance.now(),next.bytes]);\n    this.#child.stdin.write(next.frame);");
  add(client, '    this.#work.receivedBytes += chunk.length;', `    if(this.#active?.n08){if(this.#active.n08.length<128)this.#active.n08.push(['chunk',performance.now(),chunk.length]);else (globalThis as any).__n08ClientOverflow=((globalThis as any).__n08ClientOverflow??0)+1;}
    this.#work.receivedBytes += chunk.length;`);
  add(client, '    let rawFrame: string;', "    this.#active?.n08?.push(['parse-start',performance.now(),this.#outputBytes]);\n    let rawFrame: string;");
  add(client, '    const active = this.#active;', "    this.#active?.n08?.push(['parse-end',performance.now(),this.#outputBytes]);\n    const active = this.#active;");
  add(client, '      active.resolve(active.frameOnly ? rawFrame : result);', "      active.n08?.push(['resolved',performance.now(),0]);\n      active.resolve(active.frameOnly ? rawFrame : result);");
  add(client, '      this.#stderrBytes += chunk.length;', `      const n08Trace=(globalThis as any).__n08NativeDiagnostic??=((globalThis as any).__n08NativeDiagnostic={bytes:0,text:'',nativePid:this.#child.pid});
      n08Trace.bytes+=chunk.length;if(n08Trace.bytes<=65536)n08Trace.text+=chunk.toString('utf8');
      this.#stderrBytes += chunk.length;`);
}
