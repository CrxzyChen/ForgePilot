import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const obligations:[string,string,string][]=[
 ['wasi-import-admission','crates/platform/drivers/src/web/wasi.mjs',"typeof imports[item.name]!=='function'"],
 ['wasi-no-files','crates/platform/drivers/src/web/wasi.mjs','path_open: () => 76'],
 ['wasi-real-random','crates/platform/drivers/src/web/wasi.mjs','crypto.getRandomValues'],
 ['wasi-real-clock','crates/platform/drivers/src/web/wasi.mjs','performance.now()'],
 ['actual-commit','crates/platform/drivers/src/web/storage.mjs','tx.oncomplete='],
 ['quota-atomic-abort','crates/platform/drivers/src/web/storage.mjs',"error='WEB_STORAGE_QUOTA';tx.abort();return;"],
 ['bounded-index','crates/platform/drivers/src/web/storage.mjs',"getAll(IDBKeyRange.only(game),MAX_SLOTS+1)"],
 ['real-gesture','crates/platform/drivers/src/web/audio.mjs','!event?.isTrusted'],
 ['authoritative-runtime','crates/engine-application/src/browser.rs','WorldRuntime::open(program, None'],
 ['unsupported-before-vm','crates/engine-application/src/browser.rs','Self::admit(&package.program)?'],
 ['stale-storage','crates/engine-application/src/browser.rs','v["generation"].as_u64()!=Some(self.generation)'],
 ['commit-required','crates/engine-application/src/browser.rs','v["committed"]!=true'],
 ['original-save-codec','crates/engine-application/src/browser.rs','ai_game_storage::container::bytes::decode'],
 ['original-view','crates/engine-application/src/browser.rs','ReadModel::from_observation_profiled'],
 ['original-rectangle-schema','crates/servers/rendering/src/browser.rs','crate::native_shapes_selected::validate_value(value)?'],
 ['bounded-frame','packaging/web/worker.mjs','if(!frameCredit)return'],
 ['bounded-command-queue','packaging/web/player.mjs','if(this.#queued>=32)'],
 ['worker-retirement','packaging/web/player.mjs','this.#worker?.terminate()'],
 ['no-native-feature-in-wasm','crates/player/web-entry/Cargo.toml','default-features = false, features = ["browser"]'],
 ['32bit-abi-value','third-party/recastnavigation-rs/src/utils.h','#if IS_ARCH_64'],
 ['content-integrity-owner','crates/servers/resources/src/browser.mjs',"if(await hash(bytes)!==manifest.files[path])"],
 ['bounded-content-stream','crates/platform/drivers/src/web/content.mjs','if(size>limit)'],
 ['offline-install-integrity','packaging/web/service-worker.mjs',"if(digest!==hash)throw Error('WEB_OFFLINE_INTEGRITY')"],
 ['scope-local-cache-retirement','packaging/web/service-worker.mjs',"name.startsWith(cachePrefix)&&name!==cacheName"],
];
export function validateWebBoundaries(get=read){
  for(const [name,path,needle]of obligations)assert(get(path).includes(needle),'web-'+name);
  for(const name of ['wasi','canvas','storage','input','audio','content'])assert(!/\b(?:WorldRuntime|NativeProgram|ReadModel|rquickjs|checkpointJson)\b/u.test(get(`crates/platform/drivers/src/web/${name}.mjs`)),'web-platform-domain-leak');
  assert(!/\b(?:fetch|document|indexedDB|WorldRuntime)\b/u.test(get('crates/servers/resources/src/browser.mjs')),'web-resource-port-bypass');
  for(const path of ['packaging/web/worker.mjs','packaging/web/player.mjs'])assert(!/\beval\s*\(|\bnew\s+Function\b|node:|child_process/u.test(get(path)),'web-second-runtime-or-native-host');
  const abi=get('crates/player/web-entry/src/abi.rs');assert(!/ai_game_(?:runtime|world|script_quickjs)\b/u.test(abi),'web-entry-bypasses-application');
  const exports=[...abi.matchAll(/#\[allow\(unsafe_code\)\]\s*#\[unsafe\(no_mangle\)\]\s*pub extern "C" fn (web_\w+)/gu)];
  assert.equal(exports.length,8,'web-reviewed-exports');assert(!/unsafe\s*\{|from_raw_parts|transmute/u.test(abi),'web-unsafe-body');
  return {contract:'web-player/1',obligations:obligations.length,ffiExports:exports.length,functional:'ACTUAL_BROWSER_REQUIRED',performance:'NOT_QUALIFIED',devices:'NOT_QUALIFIED'};
}
export function webControls(){
  const rows=[];
  for(const [name,path,needle]of obligations){assert.throws(()=>validateWebBoundaries(p=>p===path?read(p).replace(needle,'REMOVED_WEB_OBLIGATION'):read(p)),new RegExp('web-'+name));rows.push('web-'+name);}
  for(const [name,path,addition]of [['platform-world','crates/platform/drivers/src/web/canvas.mjs','WorldRuntime'],['javascript-vm','packaging/web/worker.mjs','eval(source)'],['entry-world','crates/player/web-entry/src/abi.rs','ai_game_world'],['resource-driver','crates/servers/resources/src/browser.mjs','fetch(address)']]){
    assert.throws(()=>validateWebBoundaries(p=>read(p)+(p===path?'\n'+addition:'')),/web-/u);rows.push('web-'+name);
  }
  return rows;
}
