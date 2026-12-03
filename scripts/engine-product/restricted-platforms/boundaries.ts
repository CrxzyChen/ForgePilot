import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p: string) => readFileSync(p, 'utf8'), clean = (s: string) => s.replace(/\s+/gu, '');
const api = 'crates/platform/api/src/restricted.rs', driver = 'crates/platform/drivers/src/restricted.rs';
const compiler = 'studio/compiler/restricted-platform.ts', host = 'studio/workspace/restricted-platform-preflight.ts';
const build = 'studio/workspace/studio-game-build-service.ts', entry = 'crates/player/src/entry.rs';
const rules = [
  ['wire-exact', api, '#[serde(deny_unknown_fields)]'],
  ['port-budget', api, 'bytes.len()>64'],
  ['request-budget', entry, 'text.len()>ai_game_platform_api::restricted::MAX_REQUEST_BYTES'],
  ['argument-count', entry, 'arguments.len()!=2||arguments[0]!="--restricted-platform-preflight"'],
  ['driver-validation', driver, 'request.validate()?;'],
  ['not-implemented', driver, 'port:"NOT_IMPLEMENTED"'],
  ['not-licensed', driver, 'sdk_license:"NOT_PROVIDED"'],
  ['not-running', driver, 'runtime_created:false'],
  ['not-qualified', driver, 'ordinary:"NOT_RUN"'],
  ['identity', compiler, 'JSON.stringify(request)!==JSON.stringify(parseRestrictedRequest(expected))'],
  ['no-fake-support', compiler, "value.admission!=='REJECTED'"],
  ['host-match', compiler, 'value.compiledHost.os!==host.os||value.compiledHost.arch!==host.arch'],
  ['bounded-probe', host, 'timeout:5000,maxBuffer:64*1024'],
  ['probe-failure', host, 'result.error||result.status!==0||result.signal'],
  ['ordinary-selection', build, "if(Object.hasOwn(input,'target'))rejectRestrictedBuild(this.#runtimeExecutablePath,input.target);"],
  ['mcp-selection', 'studio/server/engine-mcp-service.ts', "...(Object.hasOwn(args,'target')?{target:args.target}:{})"],
  ['export-denial', 'packaging/restricted/preflight.mjs', 'process.exitCode=2;'],
  ['bounded-file', 'packaging/restricted/preflight.mjs', 'Buffer.alloc(RESTRICTED_REQUEST_BYTES+1)'],
  ['stdio-posix-selection', 'studio/server/mcp-output-stream.ts', "process.platform!=='win32'"],
  ['stdio-pipe-readiness', 'studio/server/mcp-output-stream.ts', 'descriptor.isFIFO()||descriptor.isSocket()'],
  ['stdio-fixed-descriptor', 'studio/server/mcp-output-stream.ts', 'newSocket({fd:1,readable:false,writable:true})'],
  ['stdio-windows-writer', 'studio/server/mcp-output-stream.ts', "createWriteStream('',{fd:1,autoClose:false})"],
  ['stdio-ordinary-owner', 'studio/server/engine-mcp-service.ts', 'conststdout=createMcpOutputStream();'],
];
export function validateRestrictedBoundaries(get = read) {
  for (const [name, path, needle] of rules) assert(clean(get(path)).includes(needle), 'restricted-' + name);
  const source = clean(get(build));
  assert(source.indexOf('rejectRestrictedBuild(this.#runtimeExecutablePath,input.target)') < source.indexOf('returnthis.build(profile)'), 'restricted admission before build');
  const player = clean(get(entry));
  assert(player.indexOf('restricted::preflight(request)') < player.indexOf('resource_decode_live::selected(&arguments)'), 'restricted query before runtime');
  for (const path of [api, driver]) assert(!/\bai_game_(?:runtime|world|rendering|application|audio|resources)\s*::|std::(?:fs|process)|libloading/u.test(get(path)), 'restricted platform owns upper/runtime state');
  assert(!/node:(?:fs|child_process|net)|\b(?:eval|require)\s*\(|import\s*\(/u.test(get(compiler)), 'restricted compiler owns devices');
  return { implementation: 'REFUSAL_ONLY', targetRuntime: 'NOT_RUN', license: 'NOT_PROVIDED' };
}
export function restrictedControls() {
  const rows: string[] = [];
  for (const [name, path, needle] of rules) {
    assert.throws(() => validateRestrictedBoundaries(p => p === path ? clean(read(p)).replaceAll(needle, 'REMOVED_RESTRICTED_GUARD') : read(p)));
    rows.push('restricted-' + name);
  }
  for (const [path, addition] of [[driver, 'use ai_game_world::World;'], [api, 'use std::process::Command;'], [compiler, "import fs from 'node:fs';"]]) {
    assert.throws(() => validateRestrictedBoundaries(p => read(p) + (p === path ? addition : '')));
    rows.push('restricted-owner-' + path);
  }
  return rows;
}
