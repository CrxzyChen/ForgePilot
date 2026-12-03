"""Freeze a private renderer copy for pre-8-bit morph scene capture; no product edit."""
import copy
import difflib
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-morph-cpu-texture-decode'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)


binding_path = ROOT / 'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/test-binding.json'
binding = read(binding_path); assert len(binding['sourceHashes']) == 1682
inputs = {**binding['sourceHashes'], str(binding_path): digest(binding_path)}
for p, h in inputs.items(): assert digest(p) == h, p
msaa = ROOT / 'artifacts/engine-functional/r16-gpu-msaa-color-output/capture-60plb_2u'
msaa_audit = read(msaa / 'audit-result.json')
assert msaa_audit['status'] == 'PASS_EXACT_NEUTRAL_MSAA_OUTPUT_CAPTURE_AUDIT_ONLY'
for actor in msaa_audit['actors']:
    f = next(row for row in actor['actualReport']['formatCapabilities'] if row['format'] == 'Rgba32Float')
    assert f['fourSamples'] and f['resolve'] and f['blendable']
for p in [msaa / 'capture-contract.json', msaa / 'audit-result.json']:
    inputs[str(p)] = digest(p)
copies = []; workspace = out / 'diagnostic-workspace'
for source_dir in [ROOT / 'crates/player/src', ROOT / 'schemas', ROOT / 'third-party/noto-sans-sc', ROOT / 'third-party/ai-game-sans-sc']:
    for p in source_dir.rglob('*'):
        if not p.is_file(): continue
        target = workspace / p.relative_to(ROOT); target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, target); h = digest(p); assert digest(target) == h
        inputs[str(p)] = h; copies.append(dict(source=str(p), copy=str(target), sha256=h))
main = workspace / 'crates/player/src/main.rs'; before = main.read_bytes().decode('utf8')
newline = '\r\n' if '\r\n' in before else '\n'
text = before; edits = []


def replace(old, new, label):
    global text
    old, new = old.replace('\n', newline), new.replace('\n', newline)
    assert text.count(old) == 1, label
    text = text.replace(old, new); edits.append(dict(id=label, before=old, after=new))


replace('format: wgpu::TextureFormat::Bgra8UnormSrgb,', 'format: if std::env::var("R16_PRIVATE_FLOAT32").as_deref()==Ok("1") {wgpu::TextureFormat::Rgba32Float} else {wgpu::TextureFormat::Bgra8UnormSrgb},', 'private-offscreen-color-format')
replace('''        };
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {''', '''        } | wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES
          | wgpu::Features::FLOAT32_BLENDABLE\n          | wgpu::Features::FLOAT32_FILTERABLE;
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {''', 'private-required-float-format-features')
replace('let row_bytes = (self.config.width * 4).div_ceil(256) * 256;', 'let stride=if self.config.format==wgpu::TextureFormat::Rgba32Float {16}else{4};\n            let row_bytes = (self.config.width * stride).div_ceil(256) * 256;', 'float-row-pitch')
replace('Vec::with_capacity((self.config.width * self.config.height * 4) as usize);', 'Vec::with_capacity((self.config.width * self.config.height * if self.config.format==wgpu::TextureFormat::Rgba32Float {16}else{4}) as usize);', 'float-readback-capacity')
replace('pixels.extend_from_slice(&row[..(self.config.width * 4) as usize]);', 'pixels.extend_from_slice(&row[..(self.config.width * if self.config.format==wgpu::TextureFormat::Rgba32Float {16}else{4}) as usize]);', 'complete-float-row-readback')
replace('''            let frame_image: RgbaImage =
                ImageBuffer::from_raw(self.config.width, self.config.height, pixels)
                    .ok_or_else(|| "invalid GPU readback dimensions".to_owned())?;
            frame_image
                .save(path)
                .map_err(|error| format!("GPU frame capture failed: {error}"))?;''', '''            if self.config.format==wgpu::TextureFormat::Rgba32Float {
                assert_eq!(pixels.len(), (self.config.width*self.config.height*16) as usize);
                std::fs::write(path, &pixels).map_err(|error|format!("FLOAT_SCENE_READBACK: {error}"))?;
            } else {
                let frame_image: RgbaImage = ImageBuffer::from_raw(self.config.width, self.config.height, pixels)
                    .ok_or_else(|| "invalid GPU readback dimensions".to_owned())?;
                frame_image.save(path).map_err(|error| format!("GPU frame capture failed: {error}"))?;
            }''', 'raw-float-output-no-image-conversion')
replace('fn main() -> ExitCode {', 'fn original_player_main() -> ExitCode {', 'private-diagnostic-entrypoint')
replace("""        // Meshes may have uploaded while CPU decoding was in flight. Re-admit
        // against live residency before creating any GPU texture or binding.
        let required = u64::from(dimensions[0]) * u64::from(dimensions[1]) * 4;""", """        let cpu_decode = !linear_data && std::env::var("R16_PRIVATE_TEXTURE_DECODE").as_deref()==Ok("cpu-float32");
        let source_stride=if cpu_decode {16} else {4};
        let decoded=if cpu_decode {private_decode_color_texture(&decoded)}else{decoded};
        // Meshes may have uploaded while CPU decoding was in flight. Re-admit
        // against live residency before creating any GPU texture or binding.
        let required = u64::from(dimensions[0]) * u64::from(dimensions[1]) * u64::from(source_stride);""", 'private-once-per-resource-standard-color-decode-and-actual-admission-bytes')
replace('format: if linear_data{wgpu::TextureFormat::Rgba8Unorm}else{wgpu::TextureFormat::Rgba8UnormSrgb},',
        'format: if cpu_decode {wgpu::TextureFormat::Rgba32Float}else if linear_data{wgpu::TextureFormat::Rgba8Unorm}else{wgpu::TextureFormat::Rgba8UnormSrgb},', 'private-float-color-source-texture')
replace('bytes_per_row: Some(4 * dimensions[0]),', 'bytes_per_row: Some(source_stride * dimensions[0]),', 'private-complete-color-source-row-upload')
replace('u64::from(binding.dimensions[0]) * u64::from(binding.dimensions[1]) * 4',
        'u64::from(binding.dimensions[0]) * u64::from(binding.dimensions[1]) * if binding._texture.format()==wgpu::TextureFormat::Rgba32Float {16}else{4}', 'private-source-format-actual-residency-byte-accounting')
entry = r'''
fn private_decode_color_texture(encoded:&[u8])->Vec<u8>{
    assert_eq!(encoded.len()%4,0);
    let mut out=Vec::with_capacity(encoded.len()*4);
    for pixel in encoded.chunks_exact(4){
        for (channel,byte) in pixel.iter().enumerate(){
            let v=f64::from(*byte)/255.0;
            let linear=if channel==3 {v}else if v<=0.04045 {v/12.92}else{((v+0.055)/1.055).powf(2.4)};
            out.extend_from_slice(&(linear as f32).to_le_bytes());
        }
    }
    use sha2::Digest;
    eprintln!("private-color-texture-decode {}",serde_json::json!({"sourceBytes":encoded.len(),"linearBytes":out.len(),"sourceSha256":format!("{:x}",sha2::Sha256::digest(encoded)),"linearSha256":format!("{:x}",sha2::Sha256::digest(&out)),"sourceStride":4,"outputStride":16}));
    out
}
fn main() -> ExitCode {
    let capture = || -> Result<Value,String> {
        let args:Vec<_>=std::env::args_os().collect();
        if args.len()!=3{return Err("FLOAT_SCENE_ARGUMENTS".into());}
        let fixture:Value=serde_json::from_slice(&std::fs::read(&args[1]).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let root=Path::new(fixture["root"].as_str().ok_or("FLOAT_SCENE_ROOT")?);
        let output=Path::new(&args[2]);
        let frames=fixture["frames"].as_array().ok_or("FLOAT_SCENE_FRAMES")?;
        let mut results=Vec::new();
        let float_mode=std::env::var("R16_PRIVATE_FLOAT32").as_deref()==Ok("1");
        for frame in frames {
            let name=frame["name"].as_str().ok_or("FLOAT_SCENE_NAME")?;
            if !["rest","morph-motion","expression-blink","expression-smile","expression-jaw-open"].contains(&name){return Err("FLOAT_SCENE_NAME_INVALID".into());}
            let file=output.join(if float_mode {format!("{name}.rgba32float.raw")}else{format!("{name}.png")});
            render_snapshot_png(&frame["snapshot"],root,&file,640,480)?;
            let raw_bytes=std::fs::metadata(&file).map_err(|e|e.to_string())?.len();
            if float_mode && raw_bytes!=640*480*16{return Err("FLOAT_SCENE_READBACK_INCOMPLETE".into());}
            results.push(json!({"name":name,"width":640,"height":480,"sampleCount":multisample_target::SAMPLE_COUNT,
                "format":if float_mode {"Rgba32Float"}else{"Bgra8UnormSrgb"},"fileBytes":raw_bytes}));
        }
        Ok(json!({"identity":"r16-private-morph-cpu-texture-decode/1","status":"PASS_PRIVATE_CPU_TEXTURE_DECODE_CAPTURE_ONLY","frames":results,
            "originalTestExecutions":0,"publicProjectSdkAdmission":false,"productRebuilt":false,
            "scope":"Current renderer source copied privately;only offscreen format/required-format-features/raw-readback/entrypoint instrumented. Original scene resources,camera,mesh,deformation,lighting,shader,blending and4sample pipeline retained. Optional CPUstandard sRGBdecode once per admitted color resource toFloat32 source;actual16Bpertexel admission/residency charge;linear data images unchanged. Diagnostic source allocation4times byte texture;not a product recommendation. Float32 attachment alters per-sample storage precision and resolve arithmetic;not an ordinary8bit frame or qualification."}))
    };
    match capture(){Ok(value)=>{println!("{value}");ExitCode::SUCCESS},Err(error)=>{eprintln!("FLOAT_SCENE_FAILURE: {error}");ExitCode::FAILURE}}
}
'''
text += entry.replace('\n', newline); main.write_bytes(text.encode('utf8'))
before_file = out / 'main-before.rs'; before_file.write_bytes(before.encode('utf8'))
diff = ''.join(difflib.unified_diff(before.splitlines(True), text.splitlines(True), fromfile='unchanged-current-product-main', tofile='private-float-scene-diagnostic-main'))
(out / 'private-source-change.diff').write_text(diff, encoding='utf8')
gpu_main = workspace / 'crates/player/src/static_mesh_gpu.rs'
gpu_before = gpu_main.read_bytes().decode('utf8'); gpu_text = gpu_before; gpu_edits = []
def gpu_replace(old, new, label):
    global gpu_text
    old, new = old.replace('\n', newline), new.replace('\n', newline)
    assert gpu_text.count(old) == 1, label
    gpu_text = gpu_text.replace(old, new); gpu_edits.append(dict(id=label, before=old, after=new))
gpu_replace("""    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("static-glb-texture"),""", """    let cpu_decode=srgb && std::env::var("R16_PRIVATE_TEXTURE_DECODE").as_deref()==Ok("cpu-float32");
    let source_stride=if cpu_decode {16} else {4};
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("static-glb-texture"),""", 'actual-glb-color-source-mode')
gpu_replace('format: if srgb { wgpu::TextureFormat::Rgba8UnormSrgb } else { wgpu::TextureFormat::Rgba8Unorm },',
    'format: if cpu_decode {wgpu::TextureFormat::Rgba32Float} else if srgb { wgpu::TextureFormat::Rgba8UnormSrgb } else { wgpu::TextureFormat::Rgba8Unorm },', 'actual-glb-float-color-source-format')
gpu_replace("""        queue.write_texture(
            destination,
            mip.as_raw(),""", """        let converted=if cpu_decode {Some(crate::private_decode_color_texture(mip.as_raw()))}else{None};
        let upload=converted.as_deref().unwrap_or(mip.as_raw());
        eprintln!("private-glb-source-upload {}",serde_json::json!({"cpuDecode":cpu_decode,"srgb":srgb,"sourceFormat":format!("{:?}",texture.format()),"level":level,"width":mip.width(),"height":mip.height(),"sourceStride":source_stride,"uploadedBytes":upload.len()}));
        queue.write_texture(
            destination,
            upload,""", 'actual-glb-per-mip-decode-and-upload-proof')
gpu_replace('bytes_per_row: Some(mip.width() * 4),', 'bytes_per_row: Some(mip.width() * source_stride),', 'actual-glb-complete-float-source-row-upload')
gpu_replace('add(u64::from(width) * u64::from(height) * 4)?;', 'add(u64::from(width) * u64::from(height) * if srgb && std::env::var("R16_PRIVATE_TEXTURE_DECODE").as_deref()==Ok("cpu-float32") {16}else{4})?;', 'actual-glb-per-mip-admission-and-residency-charge')
gpu_replace('if gpu_bytes > STATIC_MESH_GPU_BUDGET { return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into()); }',
    'eprintln!("private-glb-owned-charge {}",serde_json::json!({"geometryShared":geometry.is_some(),"ownedBytes":gpu_bytes,"limitBytes":STATIC_MESH_GPU_BUDGET})); if gpu_bytes > STATIC_MESH_GPU_BUDGET { return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into()); }', 'actual-glb-owned-resource-admission-charge-proof')
gpu_main.write_bytes(gpu_text.encode('utf8'))
gpu_before_file=out / 'static-mesh-gpu-before.rs';gpu_before_file.write_bytes(gpu_before.encode('utf8'));inputs[str(gpu_before_file)]=digest(gpu_before_file)
write(out / 'private-glb-source-change.json',dict(originalSource=str(ROOT/'crates/player/src/static_mesh_gpu.rs'),originalSourceSha256=digest(gpu_before_file),beforeSnapshot=str(gpu_before_file),diagnosticSource=str(gpu_main),diagnosticSourceSha256=digest(gpu_main),edits=gpu_edits,productSourceChanged=False))
inputs[str(out/'private-glb-source-change.json')]=digest(out/'private-glb-source-change.json')
for item in copies:
    target = Path(item['copy']); item['copySha256'] = digest(target); inputs[str(target)] = item['copySha256']
    assert target in [main,gpu_main] or item['copySha256'] == item['sha256']
write(out / 'private-source-change.json', dict(identity='r16-private-float-scene-source-change/1', productSourceChanged=False,
    originalMain=str(ROOT / 'crates/player/src/main.rs'), originalMainSha256=digest(before_file), beforeSnapshot=str(before_file),
    diagnosticMain=str(main), diagnosticMainSha256=digest(main), edits=edits, appendedEntrypoint=entry.replace('\n', newline),
    modifiedAdditionalCopiedSource=str(out/'private-glb-source-change.json'), unchangedShaderAndOtherUninstrumentedCopiedFiles=True, originalTestExecutions=0, historicalProjectSdkAdmission=False))
old = ROOT / 'artifacts/engine-functional/r16-original-player-animation-modes-tests/prepared-ff1493rz/case-1'
original_fixture = read(old / 'fixture.json'); resource_root = out / 'resources'; resource_root.mkdir(); neutral_copies = []
for p in (old / 'resources').rglob('*'):
    if not p.is_file(): continue
    target = resource_root / p.relative_to(old / 'resources'); target.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(p, target)
    h = digest(p); assert digest(target) == h; inputs[str(p)] = inputs[str(target)] = h
    neutral_copies.append(dict(source=str(p), copy=str(target), sha256=h))
snapshot = copy.deepcopy(original_fixture['snapshot']); moved = copy.deepcopy(snapshot); moved['tick'] = original_fixture['peakTick']
frames = [dict(name='rest', snapshot=snapshot), dict(name='morph-motion', snapshot=moved)]
path = snapshot['payload']['drawables'][0]['morph']['morphPath']; morph = read(resource_root / path)
for target in morph['targets']:
    frame = copy.deepcopy(snapshot); frame['payload']['drawables'][0]['morph']['weights'] = {target['id']: 1}
    frames.append(dict(name='expression-' + target['name'].replace(' ', '-').lower(), snapshot=frame))
assert [f['name'] for f in frames] == ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']
write(out / 'fixture.json', dict(root=str(resource_root), frames=frames))
inputs[str(old / 'fixture.json')] = digest(old / 'fixture.json')
for p in [out / 'fixture.json', out / 'main-before.rs', out / 'private-source-change.diff', out / 'private-source-change.json']:
    inputs[str(p)] = digest(p)
for name in ['prepare-r16-morph-cpu-texture-decode-v2.py', 'run-r16-morph-cpu-texture-decode.py', 'check-r16-morph-cpu-texture-decode-v3.py']:
    p = ROOT / 'scripts/engine' / name; inputs[str(p)] = digest(p)
player_fp = ROOT / 'target/debug/.fingerprint/ai-game-player-892f807d1a20105e/test-bin-ai-game-player.json'
fp = read(player_fp); inputs[str(player_fp)] = digest(player_fp)
library_map = {}
for folder in (ROOT / 'target/debug/.fingerprint').iterdir():
    if not folder.is_dir(): continue
    for item in folder.glob('lib-*'):
        if item.suffix or not item.with_name(item.name + '.json').is_file(): continue
        value = item.read_text(encoding='ascii')
        if len(value) == 16: library_map[(item.name[4:], int.from_bytes(bytes.fromhex(value), 'little'))] = item
selected = []; visited = set()


def library(name, hash_value):
    if (name, hash_value) in visited: return
    visited.add((name, hash_value)); marker = library_map[(name, hash_value)]; metadata = marker.with_name(marker.name + '.json')
    suffix = marker.parent.name.rsplit('-', 1)[1]
    candidates = [ROOT / 'target/debug/deps' / f'lib{name}-{suffix}.rlib', ROOT / 'target/debug/deps' / f'{name}-{suffix}.dll']
    files = [p for p in candidates if p.is_file()]; assert len(files) == 1, (name, files)
    for p in [marker, metadata, files[0]]: inputs[str(p)] = digest(p)
    selected.append(dict(crate=name, cargoFingerprint=hash_value, library=str(files[0]), sha256=digest(files[0])))
    for dep in read(metadata)['deps']:
        if (dep[1], dep[3]) in library_map: library(dep[1], dep[3])


externs = {}
for _, name, _, n in fp['deps']:
    library(name, n); externs[name] = next(row['library'] for row in selected if row['crate'] == name and row['cargoFingerprint'] == n)
native_markers = {}
for folder in (ROOT / 'target/debug/.fingerprint').iterdir():
    if not folder.is_dir(): continue
    for marker in folder.glob('run-build-script-*'):
        if marker.suffix: continue
        value = marker.read_text(encoding='ascii')
        if len(value) != 16: continue
        key = int.from_bytes(bytes.fromhex(value), 'little')
        assert key not in native_markers
        native_markers[key] = marker
native_inputs = []; native_dirs = set()
for row in selected:
    suffix = Path(row['library']).stem.rsplit('-', 1)[1]
    metadata_files = list((ROOT / 'target/debug/.fingerprint').glob(f"*-{suffix}/lib-{row['crate']}.json"))
    assert len(metadata_files) == 1
    for dep in read(metadata_files[0])['deps']:
        if dep[1] != 'build_script_build': continue
        marker = native_markers[dep[3]]
        output = ROOT / 'target/debug/build' / marker.parent.name / 'output'
        paths = [marker, marker.with_name(marker.name + '.json'), output]
        searches = []
        for line in output.read_text(encoding='utf8').splitlines():
            prefix = next((p for p in ['cargo:rustc-link-search=native=', 'cargo::rustc-link-search=native='] if line.startswith(p)), None)
            if prefix is None: continue
            directory = Path(line[len(prefix):]).resolve(); assert directory.is_dir()
            searches.append(str(directory)); native_dirs.add(str(directory))
            paths.extend(p for p in directory.rglob('*.lib') if p.is_file())
        for p in paths: inputs[str(p)] = digest(p)
        native_inputs.append(dict(crate=row['crate'], fingerprint=dep[3], marker=str(marker), output=str(output), nativeSearchDirectories=searches, files={str(p): digest(p) for p in paths}))
assert len(native_dirs) == 5, native_dirs
assert any((Path(p) / 'windows.0.52.0.lib').is_file() for p in native_dirs)
rustc_path = subprocess.run(['rustup', 'which', 'rustc'], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True).stdout.strip()
inputs[rustc_path] = digest(rustc_path)
policy = dict(identity='r16-private-morph-float-scene-build/1', inputs=inputs, copiedCurrentSource=copies, neutralResourceCopies=neutral_copies,
    main=str(main), fixture=str(out / 'fixture.json'), originalMorphFixture=str(old / 'fixture.json'), originalTestExecutable=binding['snapshot'],
    currentProductTestBinding=str(binding_path), currentProductSourceInputCount=1682, existingDependencies=selected, externs=externs, existingNativeBuildInputs=native_inputs, nativeSearchDirectories=sorted(native_dirs),
    compilerProfile=dict(optLevel=3, debugAssertions=True, overflowChecks=True, debuginfo=0),
    privateGlbSourceChange=str(out/'private-glb-source-change.json'), productSourceChanged=False, originalOraclesTolerancesAndBudgetsChanged=False, originalTestExecutions=0,
    sourceTextureDecodeModes=['hardware','cpu-float32'], sourceByteTextureStride=4, alternativeColorSourceStride=16, sourceFormatCostQualified=False, actualEngineSceneColorStageCause='NOT_PROVEN', qualification='NOT_RUN', formalAdmission=False)
write(out / 'precompile-contract.json', policy)
exe = out / 'private-float-renderer.exe'
command = [rustc_path, str(main), '--edition=2024', '--crate-name', 'private_float_renderer', '-C', 'opt-level=3', '-C', 'debuginfo=0',
           '-C', 'debug-assertions=yes', '-C', 'overflow-checks=yes', '-A', 'dead_code', '-L', 'dependency=' + str(ROOT / 'target/debug/deps')]
for directory in sorted(native_dirs): command.extend(['-L', 'native=' + directory])
for name, path in externs.items(): command.extend(['--extern', name + '=' + path])
command.extend(['-o', str(exe)])
with (out / 'compiler-stdout.txt').open('xb') as stdout, (out / 'compiler-stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(command, cwd=ROOT, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / 'compiler-started.json', dict(pid=child.pid, command=command)); timed_out = False
    try: code = child.wait(timeout=240)
    except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
write(out / 'compiler-outcome.json', dict(pid=child.pid, exitCode=code, timedOut=timed_out))
assert code == 0 and not timed_out, str(out / 'compiler-stderr.txt')
inputs[str(exe)] = digest(exe)
for name in ['precompile-contract.json', 'compiler-started.json', 'compiler-outcome.json', 'compiler-stdout.txt', 'compiler-stderr.txt']:
    inputs[str(out / name)] = digest(out / name)
driver = Path(r'C:\WINDOWS\System32\DriverStore\FileRepository\iigd_dch.inf_amd64_38e51a298b862feb\igvk64.json')
inputs[str(driver)] = digest(driver)
policy.update(inputs=inputs, executable=str(exe), executableSha256=digest(exe), actors=[
    dict(name='nvidia', expectedAdapter='NVIDIA GeForce RTX 3060 Laptop GPU', environment={}),
    dict(name='iris', expectedAdapter='Intel(R) Iris(R) Xe Graphics', environment={'VK_DRIVER_FILES': str(driver)}),
], removedEnvironment=['VK_DRIVER_FILES', 'VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE'])
write(out / 'capture-contract.json', policy)
print(json.dumps(dict(root=str(out), contract=str(out / 'capture-contract.json'), copiedSourceFiles=len(copies), neutralResources=len(neutral_copies))))
