"""Instrument an isolated Player and pinned Vulkan HAL; no production dependency edits."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib

root=Path(__file__).resolve().parents[2]
parent=Path(sys.argv[1]).resolve()
assert parent.is_relative_to(root/'artifacts/engine-product/N08')
out=Path(tempfile.mkdtemp(prefix='probe-',dir=parent));iso=out/'isolated-root';iso.mkdir()
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
write=lambda p,d:Path(p).write_text(json.dumps(d,indent=2)+'\n',encoding='utf8')
hal=Path.home()/'.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/wgpu-hal-30.0.1'
assert tomllib.loads((hal/'Cargo.toml').read_text(encoding='utf8'))['package']['version']=='30.0.1'
paths=[root/p for p in subprocess.check_output(['rg','--files','crates','third-party'],cwd=root,text=True,encoding='utf8').splitlines()
       if Path(p).suffix in {'.rs','.wgsl','.toml','.lock'}]
paths += [root/'Cargo.toml',root/'Cargo.lock',root/'rust-toolchain.toml',Path(__file__).resolve(),
          root/'scripts/engine-product/present-tail-thread-probe.rs',root/'scripts/engine-product/native-thread-counter.rs',
          root/'scripts/engine-product/present-tail-gpu-breakdown.rs',root/'scripts/engine-product/present-tail-dispatch.rs',root/'docs/development/contracts/N08-PRESENT-TAIL-SAME-RUN.json',root/'docs/development/contracts/N08-DISPLAY-BUSY-RETRY.json',root/'docs/development/contracts/N08-GPU-SUBMIT-ATTRIBUTION.json',
          root/'docs/development/contracts/N08-TRANSIENT-RENDER-ATTACHMENTS.json',root/'docs/development/contracts/N08-LATE-SURFACE-ACQUIRE.json']
hashes={str(p):sha(p) for p in paths};hal_hashes={str(p):sha(p) for p in hal.rglob('*') if p.is_file()}
shutil.copytree(root/'crates/player',iso/'crates/player',ignore=shutil.ignore_patterns('target','artifacts','.git'))
for source in (root/'crates/player/src').rglob('*.rs'):
    for included in re.findall(r'include_(?:str|bytes)!\(\s*"([^"]+)"',source.read_text(encoding='utf8')):
        original=(source.parent/included).resolve();assert original.is_relative_to(root) and original.is_file(),str(original)
        target=iso/original.relative_to(root)
        if not target.exists():target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,target)
        hashes[str(original)]=sha(original)
shutil.copytree(hal,iso/'probes/wgpu-hal');shutil.copytree(root/'.cargo',iso/'.cargo')
for name in ['Cargo.toml','Cargo.lock','rust-toolchain.toml']:shutil.copy2(root/name,iso/name)
edits=[]
def edit(p,before,after):
    s=p.read_text(encoding='utf8');assert s.count(before)==1,(str(p),before[:180]);p.write_text(s.replace(before,after),encoding='utf8')
    edits.append(dict(path=str(p.relative_to(iso)),before=before,after=after))
ws=iso/'Cargo.toml';s=ws.read_text(encoding='utf8');members=re.search(r'members = \[[\s\S]*?\]',s)[0]
edit(ws,members,'members = ["crates/player", "probes/thread-probe"]')
for m in re.finditer(r'path = "(third-party/[^\"]+)"',ws.read_text(encoding='utf8')):
    edit(ws,m[0],'path = '+json.dumps((root/m[1]).as_posix()))
edit(ws,'[patch.crates-io]','[patch.crates-io]\nwgpu-hal = { path = "probes/wgpu-hal" }')
player=iso/'crates/player/Cargo.toml';original=tomllib.loads(player.read_text(encoding='utf8'))
edit(player,'[package]','[package]\nautobins = false')
edit(player,'default-run = "ai-game-player"','default-run = "ai-game-player-gpu-probe"')
for group in ['dependencies','dev-dependencies']:
    for spec in original.get(group,{}).values():
        if isinstance(spec,dict) and 'path' in spec:
            old='path = '+json.dumps(spec['path']);new='path = '+json.dumps((root/'crates/player'/spec['path']).resolve().as_posix())
            edit(player,old,new)
edit(player,'[dependencies]','[[bin]]\nname = "ai-game-player-gpu-probe"\npath = "src/main.rs"\n\n[dependencies]\nn08-gpu-thread-probe = { path = "../../probes/thread-probe" }')
counter=iso/'probes/thread-probe';counter.mkdir()
(counter/'Cargo.toml').write_text('[package]\nname="n08-gpu-thread-probe"\nversion="0.0.0"\nedition="2024"\n[lib]\npath="lib.rs"\n[dependencies]\nserde={version="1.0",features=["derive"]}\nserde_json="1.0"\n',encoding='utf8')
shutil.copyfile(root/'scripts/engine-product/present-tail-thread-probe.rs',counter/'lib.rs')
shutil.copyfile(root/'scripts/engine-product/native-thread-counter.rs',counter/'counter.rs')
shutil.copyfile(root/'scripts/engine-product/present-tail-dispatch.rs',counter/'dispatch.rs')
hal_manifest=iso/'probes/wgpu-hal/Cargo.toml'
with hal_manifest.open('a',encoding='utf8') as f:f.write('\n[dependencies.n08-gpu-thread-probe]\npath = "../thread-probe"\n')
src=iso/'crates/player/src'
edit(src/'render_service_owner.rs','                    self.native_display_schedule.render_ready();','                    crate::render_timeline::point("window.render-ready",self.tick);\n                    self.native_display_schedule.render_ready();')
edit(src/'render_service_owner.rs','                            drop(frame_span);','''                            if state.smoke_ready && state.work.frames%64==0 && std::env::var("N08_HOLD_RENDER_CREDIT").ok().as_deref()==Some("1") {
                                let _hold=crate::render_timeline::scope("probe.controlled-render-credit-hold");
                                std::thread::sleep(Duration::from_millis(12));
                            }
                            drop(frame_span);''')

edit(src/'native_display_schedule.rs','    pub(crate) fn defer_for_render(&mut self) {','    pub(crate) fn defer_for_render(&mut self) {\n        if std::env::var("N08_CONSUME_BUSY_SLOT").ok().as_deref()==Some("1") {self.dirty=true;return;}')
shutil.copyfile(root/'scripts/engine-product/present-tail-gpu-breakdown.rs',src/'gpu_pass_breakdown.rs')
edit(src/'main.rs','mod affine_camera3d;','mod gpu_pass_breakdown;\nmod affine_camera3d;')
edit(src/'render_timeline.rs','#[derive(Default)]\nstruct Trace { tick: u64, rows: Vec<Event>, omitted: u64 }','struct Trace { tick: u64, rows: Vec<Event>, omitted: u64 }\nimpl Default for Trace { fn default()->Self {Self {tick:0,rows:Vec::with_capacity(LIMIT),omitted:0}} }')
edit(src/'render_timeline.rs','EPOCH.get_or_init(Instant::now).elapsed().as_nanos().min(u64::MAX as u128) as u64','n08_gpu_thread_probe::clock()')
edit(src/'render_timeline.rs','pub(crate) fn tick(tick:u64) {','pub(crate) fn tick(tick:u64) { n08_gpu_thread_probe::tick(tick);')
edit(src/'render_timeline.rs',"pub(crate) struct Span { stage:&'static str, started:Option<u64>, tick:u64 }",
     "pub(crate) struct Span { stage:&'static str, started:Option<u64>, tick:u64, _probe:Option<n08_gpu_thread_probe::Span> }")
edit(src/'render_timeline.rs','Span{stage,started,tick}','Span{stage,started,tick,_probe:n08_gpu_thread_probe::scope(stage)}')
edit(src/'native_platform_graphics.rs','adapter.features() & wgpu::Features::TIMESTAMP_QUERY',
     'adapter.features() & (wgpu::Features::TIMESTAMP_QUERY | if std::env::var("N08_GPU_PASS_BREAKDOWN").ok().as_deref()==Some("1") {wgpu::Features::TIMESTAMP_QUERY_INSIDE_PASSES | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS} else {wgpu::Features::empty()})')
profile=src/'window_gpu_profile.rs'
edit(profile,'pub struct WindowGpuProfile {','pub struct WindowGpuProfile {\n    breakdown: Option<crate::gpu_pass_breakdown::Breakdown>,')
edit(profile,'        Ok(Self {\n            queries,','        Ok(Self {\n            breakdown: crate::gpu_pass_breakdown::Breakdown::new(device,limit)?,\n            queries,')
edit(profile,'    pub fn observe(&mut self, observation: Value) {',
     '''    pub fn encoder_start(&self,encoder:&mut wgpu::CommandEncoder)->Result<(),String>{if let Some(b)=&self.breakdown{b.encoder_start(self.frames,encoder)?;}Ok(())}
    pub fn mark(&self,pass:&mut wgpu::RenderPass<'_>,marker:u32)->Result<(),String>{
        if let Some(b)=&self.breakdown{b.mark(self.frames,pass,marker)?;}Ok(())
    }
    pub fn observe(&mut self, observation: Value) {
        if let Some(b)=&self.breakdown{b.reset();}''')
edit(profile,'        self.frames += 1;','        if let Some(b)=&mut self.breakdown{b.submitted();}\n        self.frames += 1;')
edit(profile,'            let samples = decode(&mapped, period, &self.submissions)?;',
     '            let mut samples = decode(&mapped, period, &self.submissions)?;\n            if let Some(b)=&self.breakdown{b.finish(device,queue,deadline,&mut samples)?;}')
edit(profile,'        let mut p = WindowGpuProfile {\n', '        let mut p = WindowGpuProfile {\n            breakdown: None,\n')
render=src/'native_render_service.rs'
edit(render,'        if let Some(settings) = self.shadow_settings {','        if let Some(p)=&self.gpu_profile{p.encoder_start(&mut encoder)?;}\n        if let Some(settings) = self.shadow_settings {')
acquire='''        let acquire_span=crate::render_timeline::scope("render.acquire");
        let frame = match self.graphics.acquire()? {
            native_platform_graphics::Acquired::Frame(frame) => Some(frame),
            native_platform_graphics::Acquired::Offscreen => None,
            native_platform_graphics::Acquired::Skipped => return Ok(false),
        };
        drop(acquire_span);'''
edit(render,acquire,'        let frame = if let Some(frame)=probe_early_frame { frame } else {\n'+acquire+'\n            frame\n        };')
edit(render,'        let prepare_span=crate::render_timeline::scope("render.prepare-command");',
     '        let probe_early_frame=if std::env::var("N08_EARLY_ACQUIRE").ok().as_deref()==Some("1") {\n'+acquire+'\n            Some(frame)\n        } else {None};\n        let prepare_span=crate::render_timeline::scope("render.prepare-command");')
edit(render,'            for (draw_index, &(item, ordered_part, _, _, item_slot)) in ordered.iter().enumerate() {',
     '''            if let Some(p)=&self.gpu_profile{p.mark(&mut pass,0)?;}
            let mut mesh_marker=false;
            for (draw_index, &(item, ordered_part, _, _, item_slot)) in ordered.iter().enumerate() {
                if !mesh_marker && !matches!(item,RenderItem::Mesh3D(_)) {
                    if let Some(p)=&self.gpu_profile{p.mark(&mut pass,1)?;}mesh_marker=true;
                }''')
edit(render,'        }\n        let readback = capture_path.map(|_| {',
     '''            if let Some(p)=&self.gpu_profile{if !mesh_marker{p.mark(&mut pass,1)?;}p.mark(&mut pass,2)?;}
        }
        let readback = capture_path.map(|_| {''')
v=iso/'probes/wgpu-hal/src/vulkan'
edit(v/'swapchain/native.rs','        let mut timeout_ns = match timeout {',
     '        let _acquire_probe=n08_gpu_thread_probe::scope("hal.acquire-complete");\n        let mut timeout_ns = match timeout {')
edit(v/'swapchain/native.rs','        let completed = self.device.wait_for_fence(',
     '        let acquire_wait_probe=n08_gpu_thread_probe::scope("hal.acquire-reuse-fence");\n        let completed = self.device.wait_for_fence(')
edit(v/'swapchain/native.rs','        if !completed {','        drop(acquire_wait_probe);\n        if !completed {')
edit(v/'swapchain/native.rs','            profiling::scope!("vkAcquireNextImageKHR");',
     '            profiling::scope!("vkAcquireNextImageKHR");\n            let _probe=n08_gpu_thread_probe::scope("driver.vkAcquireNextImageKHR");')
edit(v/'swapchain/native.rs','            profiling::scope!("vkQueuePresentKHR");',
     '            profiling::scope!("vkQueuePresentKHR");\n            let _probe=n08_gpu_thread_probe::scope("driver.vkQueuePresentKHR");')
edit(v/'swapchain/native.rs','''                self.device
                    .raw
                    .wait_for_fences(&[fence], true, timeout_ns)
                    .map_err(map_host_device_oom_and_lost_err)?;''',
     '''                let ready_probe=n08_gpu_thread_probe::scope("driver.vkWaitForAcquireFence");
                self.device
                    .raw
                    .wait_for_fences(&[fence], true, timeout_ns)
                    .map_err(map_host_device_oom_and_lost_err)?;
                drop(ready_probe);''')
edit(v/'device.rs','        let raw = unsafe { self.shared.raw.create_image_view(&vk_info, None) }',
     '        let raw = unsafe { let _probe=n08_gpu_thread_probe::scope("driver.vkCreateImageView");self.shared.raw.create_image_view(&vk_info, None) }')
edit(v/'mod.rs','        let mut fence_raw = vk::Fence::null();',
     '        let _probe=n08_gpu_thread_probe::scope("hal.queue-submit");\n        let mut fence_raw = vk::Fence::null();')
edit(v/'mod.rs','        profiling::scope!("vkQueueSubmit");',
     '        profiling::scope!("vkQueueSubmit");\n        let _submit_probe=n08_gpu_thread_probe::scope("driver.vkQueueSubmit");')
edit(v/'device.rs','        profiling::scope!("Device::wait");',
     '        profiling::scope!("Device::wait");\n        let _probe=n08_gpu_thread_probe::scope("driver.vkFenceWait");')
method=dict(identity='gpu-submit-isolated-build/1',status='PREPARED',productionChanged=False,sourceHashes=hashes,halSourceHashes=hal_hashes,edits=edits,runs=[])
write(out/'method.json',method);print(json.dumps(dict(out=str(out),status='PREPARED')),flush=True)
def run(name,args):
    cmd=['cargo',*args,'--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target')]
    with (out/(name+'.log')).open('xb') as log:r=subprocess.run(cmd,cwd=root,stdout=log,stderr=subprocess.STDOUT,timeout=1500,creationflags=subprocess.CREATE_NO_WINDOW)
    method['runs'].append(dict(name=name,command=cmd,exit=r.returncode,log=str(out/(name+'.log')),sha256=sha(out/(name+'.log'))));write(out/'method.json',method)
    assert r.returncode==0,(name,str(out/(name+'.log')))
try:
    run('dependency-check',['check','--offline','-p','n08-gpu-thread-probe'])
    old={p['name']+'@'+p['version']:p for p in tomllib.loads((root/'Cargo.lock').read_text(encoding='utf8'))['package']}
    new={p['name']+'@'+p['version']:p for p in tomllib.loads((iso/'Cargo.lock').read_text(encoding='utf8'))['package']}
    assert set(new)-set(old)=={'n08-gpu-thread-probe@0.0.0'}
    for key,value in new.items():
        if key=='n08-gpu-thread-probe@0.0.0':continue
        normalized=json.loads(json.dumps(value))
        expected=json.loads(json.dumps(old[key]))
        if key=='wgpu-hal@30.0.1':expected.pop('source');expected.pop('checksum')
        # Lockfiles cover optional features of the entire workspace, not only
        # the selected Player. Verify versions/checksums here and the actual
        # selected normal/build feature graph below.
        normalized.pop('dependencies',None);expected.pop('dependencies',None)
        assert normalized==expected,key
    graphs=[]
    for label,manifest in [('ordinary',root/'Cargo.toml'),('probe',iso/'Cargo.toml')]:
        cmd=['cargo','tree','--locked','--offline','--manifest-path',str(manifest),'-p','ai-game-player',
             '--edges','normal,build','--prefix','none','--format','{p}|{f}']
        text=subprocess.check_output(cmd,cwd=root,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
        (out/(label+'-features.txt')).write_text(text,encoding='utf8')
        graph={}
        for line in text.splitlines():
            package,features=line.split('|',1);key=' '.join(package.split()[:2])
            features=features.removesuffix(' (*)');graph.setdefault(key,set()).add(features)
        graphs.append(graph)
    graphs[1].pop('n08-gpu-thread-probe v0.0.0')
    assert graphs[0]==graphs[1],'SELECTED_FEATURE_GRAPH_CHANGED'
    run('dispatch-tests',['test','--locked','--offline','-p','n08-gpu-thread-probe'])
    run('probe-check',['check','--locked','--offline','-p','ai-game-player','--bin','ai-game-player-gpu-probe'])
    run('release',['build','--locked','--offline','--release','-p','ai-game-player','--bin','ai-game-player-gpu-probe'])
    for p,h in {**hashes,**hal_hashes}.items():assert sha(p)==h,p
    binary=out/'ai-game-player-gpu-probe.exe';shutil.copyfile(root/'target/release/ai-game-player-gpu-probe.exe',binary)
    method.update(status='BUILT_NOT_RUN',executable=str(binary),executableSha256=sha(binary),
        isolatedHashes={str(p):sha(p) for p in iso.rglob('*') if p.is_file()})
except Exception as error:method.update(status='FAIL',error=str(error))
finally:write(out/'method.json',method);print(json.dumps(dict(out=str(out),status=method['status'],error=method.get('error'))),flush=True)
if method['status']=='FAIL':sys.exit(1)
