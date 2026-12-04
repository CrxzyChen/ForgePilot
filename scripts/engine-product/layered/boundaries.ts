import {validateAccessibilityBoundaries,accessibilityControls} from '../accessibility/boundaries.ts';
import {validateExtensionBoundaries,extensionControls} from '../extensions/boundaries.ts';
import {validateRestrictedBoundaries,restrictedControls} from '../restricted-platforms/boundaries.ts';
import {validateMediaBoundaries,mediaControls} from '../media-devices/boundaries.ts';
import {validateRegionalBoundaries,regionalControls} from '../navigation-world/boundaries.ts';
import {validateAssemblyBoundaries,assemblyControls} from '../physics-advanced/boundaries.ts';
import {validateAdvancedBoundaries,advancedControls} from '../advanced-imaging/boundaries.ts';
import {validateMobileBoundaries,mobileControls} from '../mobile/boundaries.ts';
import {validateWebBoundaries,webControls} from '../web/boundaries.ts';
import {validateDesktopBoundaries,desktopControls} from '../desktop-platforms/boundaries.ts';
import {validateNetworkBoundaries,networkControls} from '../network/boundaries.ts';
import {validateRenderingFeatureBoundaries,renderingFeatureControls} from '../rendering-features/boundaries.ts';
import {validateNavigationBoundaries,navigationControls} from '../navigation/boundaries.ts';
import {validateAudioRoutingBoundaries,audioRoutingControls} from '../audio/boundaries.ts';
import {validatePhysicsBoundaries,physicsControls} from '../physics/boundaries.ts';
import {validateAtlasBoundaries,atlasControls} from '../atlas/boundaries.ts';
import {validateInputBoundaries,inputControls} from '../input/boundaries.ts';
import {validateFontBoundaries,fontControls} from '../fonts/boundaries.ts';
import { validateWindowBoundaries, windowControls } from '../window/boundaries.ts';
import { validateProviderBoundaries, providerControls } from '../providers/boundaries.ts';
import { validateTestFixtures, testFixtureControls } from './test-fixtures.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { cargoPackages, validateCargo, validateFrameworkSourceDependencies } from '../../r10/architecture-guard.ts';
import { validateDependency, validateDomainGraph } from '../../r10/architecture-boundaries.ts';
import { validateSourceBoundary } from '../../r10/architecture-source-imports.ts';
import { assignOwnership, walk } from '../../r10/architecture-inventory.ts';
import { renderingApiPolicy, validateRenderingApi, renderingApiControls } from './rendering-api.ts';

export const policyPath = 'docs/development/contracts/N11-LAYER-BOUNDARIES.json';
export const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const local = (path: string) => relative(process.cwd(), resolve(path)).replaceAll('\\', '/');
export function packageRecord(pkg: any) {
  return { name: pkg.name, manifest: local(pkg.manifest_path),
    dependencies: pkg.dependencies.map((d: any) => ({
      name: d.name, kind: d.kind ?? 'normal', path: d.path ? local(d.path) : null,
      requirement: d.req, target: d.target, optional: d.optional,
      defaultFeatures: d.uses_default_features, features: [...d.features].sort(),
    })).sort((a: any,b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b))) };
}
export function validateRegisteredCargo(packages: any[], policy: any) {
  const byName = new Map(policy.packages.map((p: any) => [p.name,p]));
  assert.equal(packages.length, byName.size, 'Undeclared or missing workspace package');
  for (const pkg of packages) {
    assert(byName.has(pkg.name), 'Undeclared workspace package: ' + pkg.name);
    assert.deepEqual(packageRecord(pkg), byName.get(pkg.name),
      'Unreviewed package path/dependency: ' + pkg.name);
  }
  // Existing domain rules still decide authority; the registry cannot override them.
  return validateCargo(packages);
}
export function rustBoundaryReferences(source: string) {
  // Conservative lexical guard, not macro expansion or Rust type resolution.
  const clean = source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ')
    .replace(/"(?:\\.|[^"\\])*"/gu,'""');
  const references: Record<string,number> = {};
  for (const match of clean.matchAll(/\bcrate\s*::\s*(?:\w+|\*|\{)/gu)) {
    const key=match[0].replace(/\s+/gu,'');
    references[key]=(references[key]??0)+1;
  }
  for (const match of clean.matchAll(/\buse\s+([^;]+);/gu)) {
    const imported=match[1]!.replace(/\s+/gu,'');
    if (imported.includes('*') || (imported.startsWith('crate::') && imported.includes('{'))) {
      const key='import:'+imported;
      references[key]=(references[key]??0)+1;
    }
  }
  return {references, rootGlob: /\buse\s+[^;]*\*/u.test(clean)};
}
export function validateModuleSource(path: string, source: string, debt: any) {
  const actual=rustBoundaryReferences(source), frozen=debt[path];
  if (Object.keys(actual.references).length || actual.rootGlob) {
    assert(frozen,'Unregistered cross-domain module references: '+path);
    for (const [name,count] of Object.entries(actual.references))
      assert(count <= (frozen.references[name]??0),'New module boundary debt: '+path+' '+name);
    // A root glob hides type dependencies. Its containing file is frozen until
    // the import is made explicit; edits cannot silently grow concealed edges.
    if(actual.rootGlob) assert.equal(sha(source),frozen.sha256,'Resolve root glob before editing: '+path);
  }
  return actual;
}
export function validateRetiredPaths(paths: string[], exists = existsSync) {
  for(const path of paths) assert(!exists(path), 'Retired layered implementation returned: '+path);
}
export function validateServerSource(path: string, source: string, root: string) {
  // Conservative lexical supplement to actual Cargo edges, not a Rust parser.
  const clean=source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ');
  const code=clean.replace(/"(?:\\.|[^"\\])*"/gu,'""');
  const normalized=path.replaceAll('\\','/');
  const rendering=root.replaceAll('\\','/')==='crates/servers/rendering';
  const audio=root.replaceAll('\\','/')==='crates/servers/audio';
  const storage=root.replaceAll('\\','/')==='crates/servers/storage';
  const resources=root.replaceAll('\\','/')==='crates/servers/resources';
  const privateGpu=normalized.startsWith('crates/servers/rendering/src/gpu_wgpu/');
  if(root.replaceAll('\\','/')==='crates/servers/text') {
    assert(!/\b(?:ai_game_(?:ui|rendering|platform\w*)|winit|wgpu)\s*::/u.test(code), 'Text imports UI/GPU/Platform: '+path);
    assert(!/\bstd\s*::\s*(?:fs|io|net|process|thread|time)\b/u.test(code), 'Text imports OS service: '+path);
  }
  assert(!/\b(?:ai_game_(?:world|runtime|script_quickjs|player)|rquickjs)\s*::/u.test(code),
    'Server imports upper-layer implementation: '+path);
  // Rendering consumes existing Platform capabilities; other Servers remain headless.
  let capabilities=code;
  // N12-10 cold policy may read neutral facts, never a device or a driver.
  if(rendering && normalized==='crates/servers/rendering/src/features.rs') capabilities=capabilities
    .replace(/\buse\s+ai_game_platform_api::graphics::Facts\s*;/gu,'');
  if(rendering && normalized.includes('/content/')) capabilities=capabilities
    .replace(/\bai_game_platform_api::files::Files\b/gu,'')
    .replace(/\bai_game_platform_drivers::files::(?:NativeFiles|NativePackageFiles|NativeRead|NativeWrite)\b/gu,'');
  if(rendering && normalized==='crates/servers/rendering/src/render_timeline.rs') capabilities=capabilities
    .replace(/\bpub\(crate\) use ai_game_platform_wait::device_section;/gu,'')
    .replace(/\bai_game_platform_wait::(?:current_thread_cycles|current_thread_cpu_time_ns|scheduling_clock)\b/gu,'');
  if(audio || storage || resources) capabilities=capabilities.replace(/\bai_game_platform_api\s*::/gu,'');
  if(root.replaceAll('\\','/')==='crates/servers/media') capabilities=capabilities.replace(/\bai_game_platform_api\s*::\s*camera\b/gu,'');
  if(root.replaceAll('\\','/')==='crates/servers/networking') capabilities=capabilities.replace(/\bai_game_platform_api\s*::\s*network\b/gu,'');
  if((audio || storage) && normalized.endsWith('/test_context.rs')) capabilities=capabilities.replace(/\bai_game_platform_drivers::files::NativeFiles\b/gu,'');
  assert(privateGpu || !/\b(?:ai_game_platform\w*|winit)\s*::/u.test(capabilities),
    'Server imports device capability outside declared boundary: '+path);
  if(audio) {
    assert(!/\bai_game_rendering\s*::/u.test(code),'Audio imports Rendering: '+path);
    assert(!/\bpub\s+(?:fn|struct|type)[^{;]*\b(?:rodio|cpal|Sink|MixerSource)\b/u.test(code),'Audio public backend type: '+path);
    assert(!/\bpub\s+mod\s+backend\b/u.test(code),'Audio backend must stay private: '+path);
  }
  if(storage) {
    assert(!/\bai_game_(?:rendering|audio|text|ui)\s*::/u.test(code),'Storage imports presentation service: '+path);
    if(!normalized.endsWith('/inspection.rs') && !/\/(?:tests|transport_tests|wrapped_tests)\.rs$/u.test(normalized))
      assert(!/\b(?:(?:std\s*::\s*)?fs\s*::\s*(?:read\w*|write|rename|remove\w*|create\w*|OpenOptions)|File\s*::\s*(?:open|create))\b/u.test(code),'Storage bypasses Platform Files: '+path);
  }
  // CPU draw inputs retain the existing numeric clear/filter enums, never handles.
  const valuesOnly=rendering && /\/(?:content\/static_texture_source|visual\/(?:draw|snapshot))\.rs$/u.test(normalized)
    ? code.replace(/\bwgpu::(?:Color|FilterMode)\b/gu,'') : code;
  assert(privateGpu || !/\bwgpu\s*::/u.test(valuesOnly), 'Server GPU implementation outside private Rendering backend: '+path);
  if(rendering) assert(!/\bpub\s+(?:\([^)]*\)\s+)?mod\s+gpu_wgpu\b/u.test(code),
    'Rendering backend module must be private: '+path);
  const withinPackage=(included: string) => {
    const target=relative(resolve(root),resolve(dirname(path),included));
    assert(!isAbsolute(target) && target!=='..' && !target.startsWith('..\\') && !target.startsWith('../'),
      'Server source path escapes package: '+path);
    assert(existsSync(resolve(dirname(path),included)),'Missing Server source include: '+path);
  };
  const literalIncludes=[...clean.matchAll(/\binclude\s*!\s*\(\s*"([^"\\]+)"\s*\)/gu)];
  assert.equal([...code.matchAll(/\binclude\s*!/gu)].length,literalIncludes.length,
    'Server source include bypass: '+path);
  for(const match of literalIncludes) withinPackage(match[1]!);
  for(const match of clean.matchAll(/#\s*\[\s*path\s*=\s*"([^"]+)"\s*\]/gu)) {
    withinPackage(match[1]!);
  }
}
export function validateAudioCallback(source: string) {
  const callback=source.slice(source.indexOf('impl Iterator for Output'),source.indexOf('impl Source for Output')).replace(/\/\/[^\n]*/gu,' ');
  assert(callback && !/\b(?:Vec::|Box::new|reserve|reserve_exact|std::fs|decode|World|serde_json)/u.test(callback),'Audio callback allocates/decodes/imports World');
  assert(callback.includes('self.scratch.len() < self.scratch.capacity()') && callback.includes('self.current.capacity() >= self.current.len() + pending.sources.len()'),'Audio callback storage is not checked against owner reservation');
}
export function validateAudioDriver(path: string, source: string) {
  const code=source.replace(/\/\/[^\n]*/gu,' ').replace(/"(?:\\.|[^"\\])*"/gu,'""');
  assert(!/\b(?:ai_game_(?:audio|runtime|world|rendering)|Sink|Voices|PcmClip|PcmSource|Decoder)\b/u.test(code),'Audio driver contains domain playback ownership: '+path);
}
export function validateSystemSource(path: string, source: string) {
  const clean=source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ')
    .replace(/"(?:\\.|[^"\\])*"/gu,'""');
  assert(!/\b(?:struct|enum|type)\s+\w*Driver\w*\b/u.test(clean),
    'World System must not be named a device Driver: '+path);
}
export function validateResourceOwners(cpu: string, gpu: string, recovery: string) {
  const fields=(source: string,name: string) => {
    const body=source.match(new RegExp('struct\\s+'+name+'\\s*\\{([\\s\\S]*?)\\n\\}'))?.[1];
    assert(body,'Missing resource state owner: '+name);
    return body;
  };
  const content=fields(cpu,'CpuContent'), device=fields(gpu,'DeviceResources');
  for(const name of ['mesh_reads','texture_reads','animation_sources','animation_models',
    'selected_animation_resources','animation_content_version','light_probes','reflection_probes']) {
    assert(new RegExp('\\b'+name+'\\s*:').test(content),'Missing CPU content state: '+name);
    assert(!new RegExp('\\b'+name+'\\s*:').test(device),'GPU owner contains CPU content: '+name);
  }
  assert(!/\b(?:wgpu|GpuCache|TextureBinding|MeshBindings)\b/u.test(content),'CPU owner contains GPU allocation');
  assert(!/\b(?:ReadLane|SourceCache|ModelCache|CpuContent)\b/u.test(device),'GPU owner contains CPU lifetime service');
  const cancel=recovery.indexOf('previous.scene.resources.cancel_device_requests()');
  const take=recovery.indexOf('std::mem::take(&mut previous.scene.resources.content)');
  const release=recovery.indexOf('previous.release_presentation_resources()');
  const install=recovery.indexOf('next.scene.resources.content = content');
  const wake=recovery.indexOf('next.set_wake(wake)');
  assert(cancel>=0 && take>cancel && release>take && install>release && wake>install,
    'Device recovery must cancel GPU requests, transfer CPU owner before release and retarget wakes after installation');
}
export function validateRenderingOwner(source: string) {
  for(const name of ['renderer','rendering','device_recovery','scene_items','sprite_restore_probe'])
    assert(!new RegExp('\\bpub\\s+'+name+'\\s*:').test(source),'Rendering owner field exposed: '+name);
}
export function validatePresentationSource(path: string, source: string) {
  const clean=source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ');
  assert(!/\.server\s*\.\s*(?:renderer|rendering|device_recovery|scene_items|sprite_restore_probe)\s*(?![\w(])/u.test(clean),
    'Presentation traverses Rendering owner: '+path);
}
export function validateNativePresentationSource(path: string, source: string) {
  const code=source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ').replace(/"(?:\\.|[^"\\])*"/gu,'""');
  assert(!/\b(?:ai_game_(?:world|script_quickjs|player|platform\w*)|winit|wgpu|rquickjs)\s*::/u.test(code), 'Presentation imports live World/Host/device: '+path);
  assert(!/\b(?:WorldRuntime|NativeExecution|GuestVm)\b/u.test(code), 'Presentation owns live execution: '+path);
  assert(!/\bai_game_rendering\s*::\s*(?:Renderer|RenderingServer)\b|\b(?:struct|type)\s+RenderScene\b/u.test(code), 'Presentation owns Rendering implementation: '+path);
  assert(!/\b(?:(?:std\s*::\s*)?fs\s*::\s*(?:read\w*|write|rename|remove\w*|create\w*|OpenOptions)|File\s*::\s*(?:open|create))\b/u.test(code), 'Presentation performs physical file I/O: '+path);
  assert(!/\bstd\s*::\s*(?:fs|net|process|thread)\b/u.test(code), 'Presentation implements Platform service: '+path);
}
export function validateApplicationSource(path: string, source: string) {
  let code=source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ').replace(/"(?:\\.|[^"\\])*"/gu,'""');
  // N13-01 composition accepts exactly the neutral byte port, never a driver.
  if(path.replaceAll('\\','/')==='crates/engine-application/src/execution/network.rs') code=code.replace(/\bai_game_platform_api::network::NetworkPort\b/gu,'NetworkPort');
  assert(!/\b(?:ai_game_(?:world|script_quickjs|player|platform\w*)|winit|wgpu|rquickjs)\s*::/u.test(code), 'Application imports World/Host/device: '+path);
  assert(!/\bstd\s*::\s*(?:fs|net|process|thread|env)\b/u.test(code), 'Application implements Platform service: '+path);
  assert(!/\buse\s+crate\s*::\s*\*/u.test(code), 'Application conceals root dependencies: '+path);
  assert(!/\b(?:struct|type)\s+(?:NativePlayer|RenderScene|WorldRuntime|Mixer)\b/u.test(code), 'Application recreates a domain owner: '+path);
  if(path.endsWith('/session.rs')) assert(!/\b(?:WorldRuntime|ExecutionOwner|RenderScene|Mixer|CommittedFrame|ProjectionPorts|ReadModel)\b/u.test(code), 'GameSession contains execution/device ownership: '+path);
}
export function validateUpperSource(path: string, source: string) {
  const code=source.replace(/\/\*[\s\S]*?\*\//gu,' ').replace(/\/\/[^\n]*/gu,' ');
  assert(!/\b(?:struct|type|enum)\s+GameSession\b/u.test(code),'Runtime GameSession synonym returned: '+path);
  if(path.includes('/scene/')) {
    assert(!/\bGuestVm\b|ResidentComponents\s*::\s*open|\bWorldRuntime\s*[,>]/u.test(code),'Scene owns a second execution or VM: '+path);
    assert(!/\b(?:struct|type)\s+SceneInstance\b/u.test(code),'Scene membership belongs to World: '+path);
  }
}
export function checkCurrent() {
  validateMediaBoundaries();
  validateAccessibilityBoundaries();
  validateExtensionBoundaries();
  validateRestrictedBoundaries();
  validateWebBoundaries();
  validateAdvancedBoundaries();
  validateAssemblyBoundaries();
  validateRegionalBoundaries();
  validateNetworkBoundaries();
  const policy=JSON.parse(readFileSync(policyPath,'utf8'));
  const renderingApi=validateRenderingApi(JSON.parse(readFileSync(renderingApiPolicy,'utf8')));
  const applicationFiles=walk('crates/engine-application');
  for(const path of applicationFiles.filter(p=>p.endsWith('.rs'))) validateApplicationSource(path,readFileSync(path,'utf8'));
  const presentationFiles=walk('crates/engine-presentation');
  for(const path of presentationFiles.filter(p=>p.endsWith('.rs') && !p.endsWith('_tests.rs') && !p.endsWith('/test_files.rs'))) validateNativePresentationSource(path,readFileSync(path,'utf8'));
  for(const path of walk('crates/engine-runtime/src').filter(p=>p.endsWith('.rs') && !p.includes('/tests') && !p.endsWith('_tests.rs')))
    validateUpperSource(path,readFileSync(path,'utf8'));
  validateAudioCallback(readFileSync('crates/servers/audio/src/backend/mixer.rs','utf8'));
  for(const path of walk('crates/platform/drivers/src/audio').filter(p=>p.endsWith('.rs'))) validateAudioDriver(path,readFileSync(path,'utf8'));
  const resourceSources=['crates/servers/rendering/src/content/owner.rs','crates/servers/rendering/src/gpu_wgpu/render_resources/gpu.rs','crates/servers/rendering/src/gpu_wgpu/device_recovery.rs'].map(p=>readFileSync(p,'utf8'));
  validateResourceOwners(resourceSources[0]!,resourceSources[1]!,resourceSources[2]!);
  validateRenderingOwner(readFileSync('crates/servers/rendering/src/gpu_wgpu/service.rs','utf8'));
  for(const path of policy.presentationSources ?? []) validatePresentationSource(path,readFileSync(path,'utf8'));
  for(const pkg of cargoPackages().filter(p=>p.name==='ai-game-player'))
    for(const dep of (pkg as any).dependencies.filter((d:any)=>['ai-game-rendering','ai-game-audio','ai-game-storage','ai-game-presentation','ai-game-application'].includes(d.name) && d.kind!=='dev'))
      assert(!dep.features.includes('inspection'),'Ordinary Host enables Server test inspection');
  validateDomainGraph(policy.domains);
  validateRetiredPaths(policy.retiredPaths ?? []);
  const packages=cargoPackages();
  const cargo=validateRegisteredCargo(packages,policy);
  const ts=validateFrameworkSourceDependencies();
  const ownedPlatform=assignOwnership(walk('crates/platform'),
    JSON.parse(readFileSync('docs/design/R10-ARCHITECTURE-OWNERSHIP.json','utf8')));
  const serverFiles=walk('crates/servers');
  const ownedServers=assignOwnership(serverFiles,
    JSON.parse(readFileSync('docs/design/R10-ARCHITECTURE-OWNERSHIP.json','utf8')));
  for(const path of serverFiles.filter(p=>p.endsWith('.rs'))) {
    const root=path.replaceAll('\\','/').split('/').slice(0,3).join('/');
    validateServerSource(path,readFileSync(path,'utf8'),root);
  }
  const systemFiles=walk('crates/engine-runtime/src/systems').filter(p=>p.endsWith('.rs'));
  for(const path of systemFiles) validateSystemSource(path,readFileSync(path,'utf8'));
  for(const pkg of packages.filter(p=>local(p.manifest_path).startsWith('crates/servers/'))) {
    const root=dirname(pkg.manifest_path);
    for(const target of (pkg as any).targets) {
      const path=relative(root,target.src_path);
      assert(!isAbsolute(path) && path!=='..' && !path.startsWith('..\\') && !path.startsWith('../'),
        'Server Cargo target escapes package: '+pkg.name);
    }
  }
  for(const [path] of Object.entries(policy.moduleDebt))
    if(existsSync(path)) validateModuleSource(path,readFileSync(path,'utf8'),policy.moduleDebt);
  // New platform files cannot silently acquire old Player globals.
  for(const path of walk('crates/player/src/platform')) {
    if(path.endsWith('.rs')) validateModuleSource(path,readFileSync(path,'utf8'),policy.moduleDebt);
  }
  return {cargo,ts,renderingApi,mobileBoundaries:validateMobileBoundaries(),desktopBoundaries:validateDesktopBoundaries(),atlasBoundaries:validateAtlasBoundaries(),inputBoundaries:validateInputBoundaries(),physicsBoundaries:validatePhysicsBoundaries(),navigationBoundaries:validateNavigationBoundaries(),audioRoutingBoundaries:validateAudioRoutingBoundaries(),renderingFeatureBoundaries:validateRenderingFeatureBoundaries(),fontBoundaries:validateFontBoundaries(),providerBoundaries:validateProviderBoundaries(),windowBoundaries:validateWindowBoundaries(),testOnlyFixtures:validateTestFixtures(policy),registeredPackages:policy.packages.length,ownedPlatformFiles:ownedPlatform.length,ownedServerFiles:ownedServers.length,
    serverAndSystemSources:Object.fromEntries([...serverFiles,...systemFiles,...presentationFiles,...applicationFiles].map(p=>[p,sha(readFileSync(p,'utf8'))])),
    frozenModuleDebtCount:Object.keys(policy.moduleDebt).length,
    legacyModuleDebts:Object.keys(policy.moduleDebt).filter(existsSync).length,
    retiredPaths:policy.retiredPaths ?? [],
    scope:'Actual Cargo registry/domain edges, Server containment/public export declarations and TS AST edges. Frozen module-debt records are historical; legacyModuleDebts counts surviving paths. Release compiler probes verify visibility independently.'};
}
export function negativeControls() {
  const policy=JSON.parse(readFileSync(policyPath,'utf8')), packages=cargoPackages();
  const rows:string[]=[];
  function rejects(name:string,run:()=>unknown,pattern:RegExp) {
    assert.throws(run,pattern,name); rows.push(name);
  }
  for(const source of ['use ai_game_world::World;', 'use winit::window::Window;', 'struct State { live: WorldRuntime }', 'use std::fs;', 'use ai_game_rendering::RenderingServer;', 'std::fs::read("asset");'])
    rejects('presentation-source-'+source,()=>validateNativePresentationSource('presentation.rs',source),/Presentation/u);
  rejects('runtime-session-synonym',()=>validateUpperSource('execution/mod.rs','type GameSession = WorldRuntime;'),/synonym/u);
  rejects('scene-second-vm',()=>validateUpperSource('runtime/scene/mod.rs','struct Scene { vm: GuestVm }'),/second execution/u);
  rejects('scene-duplicate-membership',()=>validateUpperSource('runtime/scene/mod.rs','struct SceneInstance {}'),/belongs to World/u);
  for(const [from,to] of [['runtime','platform-drivers'],['physics','world'],['rendering','runtime'],
      ['platform-api','audio'],['platform-drivers','rendering'],['navigation','physics'],
      ['text','ui'],['text','rendering'],['text','platform-api'],['ui','text']])
    rejects(from+'->'+to,()=>validateDependency(from,to,policy.domains),/Forbidden dependency/u);
  validateCargo(packages); // A mutation must fail on its own edge.
  for (const mutation of [{target:null}, {features:['api-level-24']}, {uses_default_features:true}]) {
    const changed = structuredClone(packages);
    const driver = changed.find(pkg => pkg.name === 'ai-game-platform-wait')!;
    Object.assign(driver.dependencies.find(dep => dep.name === 'ndk')!, mutation);
    rejects('android-ndk-' + Object.keys(mutation)[0], () => validateCargo(changed), /platform-wait Android NDK configuration/u);
  }
  const injected=structuredClone(packages);
  injected.push({...injected[0],name:'unreviewed-server'});
  rejects('unknown-package',()=>validateRegisteredCargo(injected,policy),/Undeclared/u);
  for(const [owner,target,path] of [
    ['ai-game-platform-drivers','ai-game-runtime','crates/engine-runtime'],
    ['ai-game-platform-api','ai-game-platform-drivers','crates/platform/drivers'],
  ]) {
    const changed=structuredClone(packages),pkg=changed.find((p:any)=>p.name===owner)!;
    pkg.dependencies.push({name:target,kind:'dev',path:resolve(path)});
    rejects(owner+'->'+target+' (actual dev edge)',()=>validateCargo(changed),/Forbidden dependency/u);
  }
  rejects('retired-platform-forwarder',()=>validateRetiredPaths(policy.retiredPaths,()=>true),/Retired layered/u);
  for(const [owner,target,path,kind] of [
    ['ai-game-application','ai-game-world','crates/engine-world','dev'],
    ['ai-game-application','ai-game-platform-drivers','crates/platform/drivers',null],
    ['ai-game-runtime','ai-game-application','crates/engine-application',null],
    ['ai-game-application','ai-game-player','crates/player',null],
    ['ai-game-presentation','ai-game-world','crates/engine-world','dev'],
    ['ai-game-presentation','ai-game-script-quickjs','crates/engine-script-quickjs',null],
    ['ai-game-presentation','ai-game-platform-drivers','crates/platform/drivers',null],
    ['ai-game-rendering','ai-game-presentation','crates/engine-presentation',null],
    ['ai-game-physics','ai-game-world','crates/engine-world','dev'],
    ['ai-game-animation','ai-game-runtime','crates/engine-runtime','dev'],
    ['ai-game-navigation','ai-game-physics','crates/servers/physics',null],
    ['ai-game-resources','ai-game-animation','crates/servers/animation',null],
    ['ai-game-resources','ai-game-player','crates/player','dev'],
    ['ai-game-rendering','ai-game-runtime','crates/engine-runtime',null],
    ['ai-game-rendering','ai-game-player','crates/player','dev'],
    ['ai-game-platform-drivers','ai-game-rendering','crates/servers/rendering',null],
    ['ai-game-resources','ai-game-rendering','crates/servers/rendering',null],
    ['ai-game-ui','ai-game-text','crates/servers/text',null],
    ['ai-game-text','ai-game-ui','crates/ui','dev'],
  ]) {
    const changed=structuredClone(packages),pkg=changed.find(p=>p.name===owner)!;
    pkg.dependencies.push({name:target!,kind:kind as any,path:resolve(path!)});
    rejects(owner+'->'+target+' (actual '+(kind??'production')+' edge)',()=>validateCargo(changed),/Forbidden dependency/u);
  }
  for(const [name,source] of [
    ['audio-world','use ai_game_world::World;'],
    ['audio-rendering','use ai_game_rendering::Renderer;'],
    ['audio-concrete-driver','use ai_game_platform_drivers::audio::DefaultStream;'],
    ['audio-public-sink','pub fn output() -> rodio::Sink { todo!() }'],
    ['audio-public-backend','pub mod backend;'],
  ]) rejects(name,()=>validateServerSource('crates/servers/audio/src/lib.rs',source,'crates/servers/audio'),/Audio|Server/u);
  for(const [name,source] of [
    ['storage-world','use ai_game_world::World;'],
    ['storage-runtime','use ai_game_runtime::session::GameSession;'],
    ['storage-presentation','use ai_game_rendering::Renderer;'],
    ['storage-native-files','use ai_game_platform_drivers::files::NativeFiles;'],
    ['storage-direct-io','fn bypass() { std::fs::write("save", "data"); }'],
  ]) rejects(name,()=>validateServerSource('crates/servers/storage/src/lib.rs',source,'crates/servers/storage'),/Storage|Server/u);
  for(const [name,path] of [['ai-game-runtime','crates/engine-runtime'],['ai-game-platform-drivers','crates/platform/drivers']]) {
    const changed=structuredClone(packages),storage=changed.find(p=>p.name==='ai-game-storage')!;
    storage.dependencies.push({name,kind:null,path:resolve(path!)});
    rejects('storage-production-'+name,()=>validateCargo(changed),new RegExp('Forbidden dependency: storage -> '+name!.slice('ai-game-'.length)+'$','u'));
  }
  const concrete=structuredClone(packages),audio=concrete.find(p=>p.name==='ai-game-audio')!;
  audio.dependencies.push({name:'ai-game-platform-drivers',kind:null,path:resolve('crates/platform/drivers')});
  rejects('audio-production-native-driver',()=>validateCargo(concrete),/Forbidden dependency/u);
  rejects('audio-driver-voice-owner',()=>validateAudioDriver('audio.rs','struct Driver { voices: ai_game_audio::Voices }'),/Audio driver/u);
  rejects('audio-driver-sink-owner',()=>validateAudioDriver('audio.rs','use rodio::Sink;'),/Audio driver/u);
  const mixer=readFileSync('crates/servers/audio/src/backend/mixer.rs','utf8');
  rejects('audio-callback-decode',()=>validateAudioCallback(mixer.replace('let mut sum = 0.0;', 'let mut sum = decode();')),/Audio callback/u);
  rejects('audio-callback-vector-growth',()=>validateAudioCallback(mixer.replace('let mut sum = 0.0;', 'let mut sum = Vec::new();')),/Audio callback/u);
  const serverRoot='crates/servers/physics' ,serverFile=serverRoot+'/src/test.rs';
  rejects('server-upper-layer-import',()=>validateServerSource(serverFile,'use ai_game_world::World;',serverRoot),/Server imports/u);
  const textRoot='crates/servers/text';
  for(const source of ['use ai_game_ui::Rect;', 'use wgpu::Device;', 'use std::fs::read;', 'use ai_game_rendering::Renderer;'])
    rejects('text-source-'+source,()=>validateServerSource(textRoot+'/src/lib.rs',source,textRoot),/Text imports/u);
  const renderingRoot='crates/servers/rendering';
  rejects('rendering-runtime-source',()=>validateServerSource(renderingRoot+'/src/lib.rs','use ai_game_runtime::Session;',renderingRoot),/Server imports/u);
  rejects('rendering-gpu-outside-private-backend',()=>validateServerSource(renderingRoot+'/src/visibility.rs','use wgpu::Device;',renderingRoot),/outside private Rendering/u);
  rejects('rendering-public-backend-module',()=>validateServerSource(renderingRoot+'/src/lib.rs','pub mod gpu_wgpu;',renderingRoot),/must be private/u);
  rejects('rendering-private-backend-reverse-import',()=>validateServerSource(renderingRoot+'/src/gpu_wgpu/renderer.rs','use ai_game_world::World;',renderingRoot),/Server imports/u);
  rejects('rendering-cpu-device-capability',()=>validateServerSource(renderingRoot+'/src/content/owner.rs','use ai_game_platform_drivers::graphics::Graphics;',renderingRoot),/outside declared boundary/u);
  rejects('rendering-cpu-value-does-not-admit-device',()=>validateServerSource(renderingRoot+'/src/visual/draw.rs','use wgpu::Device;',renderingRoot),/outside private Rendering/u);
  const featureFile=renderingRoot+'/src/features.rs';
  assert.doesNotThrow(()=>validateServerSource(featureFile,'use ai_game_platform_api::graphics::Facts;',renderingRoot));
  for(const [name,source] of [
    ['driver','use ai_game_platform_drivers::graphics::Graphics;'],
    ['gpu','use wgpu::Device;'],
    ['other-api','use ai_game_platform_api::files::Files;'],
    ['group','use ai_game_platform_api::graphics::{Facts, Device};'],
    ['glob','use ai_game_platform_api::graphics::*;'],
  ]) rejects('render-features-facts-reject-'+name,()=>validateServerSource(featureFile,source!,renderingRoot),/outside (?:declared boundary|private Rendering)/u);
  rejects('render-features-facts-wrong-owner',()=>validateServerSource(renderingRoot+'/src/content/owner.rs','use ai_game_platform_api::graphics::Facts;',renderingRoot),/outside declared boundary/u);
  rejects('rendering-owner-public-field',()=>validateRenderingOwner('pub renderer: Option<Renderer>,'),/owner field exposed/u);
  for(const source of ['use ai_game_world::World;', 'use ai_game_platform_drivers::files;', 'use std::process::Command;', 'use std::env::var;', 'use crate::*;', 'struct RenderScene {}']) rejects('application-source-'+source,()=>validateApplicationSource('application.rs',source),/Application/u);
  rejects('application-session-owner',()=>validateApplicationSource('src/session.rs','struct GameSession { world: WorldRuntime }'),/GameSession/u);
  rejects('presentation-owner-traversal',()=>validatePresentationSource('render.rs','self.output.server.renderer.as_mut()'),/traverses Rendering/u);
  rejects('server-path-forwarder',()=>validateServerSource(serverFile,'#[path="../../../engine-runtime/src/lib.rs"] mod hidden;',serverRoot),/Server source path/u);
  rejects('server-include-forwarder',()=>validateServerSource(serverFile,'include!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../engine-runtime/src/lib.rs"));',serverRoot),/Server source include/u);
  rejects('runtime-system-driver-name',()=>validateSystemSource('systems/physics.rs','struct PhysicsDriver {}'),/must not be named/u);
  const cpu=readFileSync('crates/servers/rendering/src/content/owner.rs','utf8');
  const gpu=readFileSync('crates/servers/rendering/src/gpu_wgpu/render_resources/gpu.rs','utf8');
  const recovery=readFileSync('crates/servers/rendering/src/gpu_wgpu/device_recovery.rs','utf8');
  rejects('gpu-reabsorbs-cpu-cache',()=>validateResourceOwners(cpu,gpu.replace('struct DeviceResources {','struct DeviceResources {\n    animation_sources: SourceCache,'),recovery),/GPU owner contains/u);
  rejects('cpu-reabsorbs-device',()=>validateResourceOwners(cpu.replace('struct CpuContent {','struct CpuContent {\n    device: wgpu::Device,'),gpu,recovery),/CPU owner contains/u);
  rejects('recovery-clears-cpu-before-handoff',()=>validateResourceOwners(cpu,gpu,recovery.replace('std::mem::take(&mut previous.scene.resources.content)','Default::default()')),/Device recovery must/u);
  for(const [owner,dep] of [['ai-game-runtime','wgpu'],['ai-game-platform-wait','ai-game-runtime'],['ai-game-world','ai-game-script-quickjs']]) {
    const changed=structuredClone(packages),pkg=changed.find((p:any)=>p.name===owner)!;
    const dependency={name:dep,kind:null,req:'*',target:null,optional:false,uses_default_features:true,features:[]};
    pkg.dependencies.push(dependency);
    rejects(owner+'->'+dep,()=>validateRegisteredCargo(changed,policy),/Unreviewed package/u);
  }
  rejects('new-driver-world-reference',()=>validateModuleSource('new.rs','use crate::world::World;',{}),/Unregistered/u);
  rejects('new-driver-parent-glob',()=>validateModuleSource('new.rs','use super::*;',{}),/Unregistered/u);
  rejects('grouped-import-growth',()=>validateModuleSource('group.rs','use crate::{graphics,world};',{
    'group.rs':{references:{'crate::{':1,'import:crate::{graphics}':1},rootGlob:false}
  }),/New module boundary debt/u);
  const p=Object.keys(policy.moduleDebt).find((p)=>policy.moduleDebt[p].rootGlob)!;
  assert(p);
  // Keep the original negative control even after its implementation is retired.
  rejects('hidden-glob-growth',()=>validateModuleSource(p,'use super::*;\nfn hidden_growth() {}\n',policy.moduleDebt),/Resolve root glob/u);
  // Test the existing AST scanner too, including imports erased by TS.
  rejects('TS erased compiler->editor import',()=>validateSourceBoundary('studio/compiler/test.ts',
    ['studio/compiler/'], "type X = import('../electron/renderer/App.tsx').App;"),/Forbidden source dependency/u);
  rows.push(...Object.keys(renderingApiControls(JSON.parse(readFileSync(renderingApiPolicy,'utf8')))).map(name=>'rendering-api-'+name));
  rows.push(...testFixtureControls(policy));
  rows.push(...providerControls());
  rows.push(...windowControls());
  rows.push(...fontControls().map(name=>"fonts-"+name));
  rows.push(...atlasControls());
  rows.push(...inputControls());
  rows.push(...physicsControls());
  rows.push(...navigationControls());
  rows.push(...audioRoutingControls());
  validateAdvancedAudioBoundaries();
  rows.push(...advancedAudioControls());
  rows.push(...renderingFeatureControls());
  rows.push(...desktopControls());
  rows.push(...mobileControls());
  rows.push(...webControls());
  rows.push(...advancedControls());
  rows.push(...assemblyControls());
  rows.push(...regionalControls());
  rows.push(...networkControls());
  rows.push(...mediaControls());
  rows.push(...accessibilityControls());
  rows.push(...extensionControls());
  rows.push(...restrictedControls());
  return rows;
}
import {validateAdvancedAudioBoundaries,advancedAudioControls} from '../audio-advanced/boundaries.ts';
