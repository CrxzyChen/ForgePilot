"""Freeze optional GPU information collection diagnostic before running it."""
import hashlib, json, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
assert not (root / 'docs/testing/R16-GPU-INFO-POLICY.json').exists(), 'Frozen contract already exists; do not overwrite it'
base = root / 'artifacts/engine-functional/r16-gpu-info-policy'
base.mkdir(exist_ok=True)
snapshot = Path(tempfile.mkdtemp(prefix='baseline-', dir=base))
main = root / 'studio/electron/main.ts'
(snapshot / main.name).write_bytes(main.read_bytes())
spec = json.loads((root / 'docs/testing/R16-DELAYED-GPU-INFO.json').read_text(encoding='utf8'))
spec.update(identity='r16-gpu-info-policy/1', status='FROZEN_BEFORE_CANDIDATE',
  baselineGate='artifacts/engine-functional/R16/delayed-gpu-info/run-Q7yluf/result.json',
  baselineMain=str(snapshot / main.name), baselineMainSha256=hashlib.sha256(main.read_bytes()).hexdigest(),
  hypothesis='Disable only optional Windows Chromium DirectX/DirectML telemetry info collection. Preserve ordinary GPU rendering and adapter admission; no product consumers of complete GPUInfo were found.',
  procedure='Isolated unchanged current Studio build plus disable-gpu-process-for-dx12-info-collection before ready. Same 112–136 second owned PID/birth command-line sampling and 140-second normal exit. Require baseline full GPU feature map equality, ordinary GPU child present, no info child in observed window, then actual WebGL/WebGL2 red pixel and WebGPU compute readback after sampling. Gaps are explicit, absence limited to observed window. If adopted, original 30-cycle workload and full memory budget still apply.',
  limitations=['Chromium-version-sensitive switch; revalidate on upgrades.', 'Complete getGPUInfo DirectX/DirectML/device-performance metadata may be unavailable; no current product dependency.', 'Does not fix residual Browser/GPU/renderer growth or prove memory qualification.'])
(root / 'docs/testing/R16-GPU-INFO-POLICY.json').write_text(json.dumps(spec,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p = root / 'scripts/engine/check-r16-delayed-gpu-info.ts'
s = p.read_text(encoding='utf8')
s = s.replace("const contract = 'docs/testing/R16-DELAYED-GPU-INFO.json';", "const contract = 'docs/testing/R16-GPU-INFO-POLICY.json';")
s = s.replace("import { hashFile, runEngineGate }", "import { gpuCapabilityProbe } from './r16-gpu-capability-probe.mjs';\nimport { hashFile, runEngineGate }")
s = s.replace("const source = JSON.parse", "const baseline = JSON.parse(readFileSync(spec.baselineGate, 'utf8'));\nfor (const [p,h] of Object.entries({...baseline.hashes,...baseline.artifactHashes})) assert.equal(hashFile(p),h,p);\nconst baselineResult = JSON.parse(readFileSync(baseline.cases[0].details.receipt,'utf8'));\nconst source = JSON.parse",1)
s = s.replace("r16-delayed-gpu-info');", "r16-gpu-info-policy');")
s = s.replace("app.commandLine.appendSwitch('force-device-scale-factor','1');", "app.commandLine.appendSwitch('disable-gpu-process-for-dx12-info-collection');app.commandLine.appendSwitch('force-device-scale-factor','1');")
s = s.replace("setTimeout(()=>{clearInterval(timer);", "setTimeout(async()=>{clearInterval(timer);try{write('gpu-work',await win.webContents.executeJavaScript(${JSON.stringify('('+gpuCapabilityProbe.toString()+')()')}));}catch(e){write('gpu-work',{error:String(e)});}")
s = s.replace("'delayed-gpu-info', 'SAME_BUILD_IDLE_PROCESS_KIND_DIAGNOSTIC_NOT_GAMEPLAY_OR_RSS'", "'gpu-info-policy', 'SAME_BUILD_OPTIONAL_INFO_SWITCH_AND_ACTUAL_GPU_WORK_NOT_RSS'")
s = s.replace("unchanged-Studio-default-delayed-window-owned-metadata", "same-Studio-candidate-delayed-window-owned-metadata")
start = s.index("  { id: 'directly-observed-info-collection-command-line-and-retirement'")
end = s.index("], [process.argv", start)
s = s[:start] + '''  { id: 'optional-info-absent-in-observed-window-ordinary-gpu-retained', run() {
    const late = samples.filter(s=>s.requestedMs>=112000);
    for (const s of late) {
      assert.equal(s.observation.status,'MEASURED');
      assert.deepEqual(s.observation.uncertainAncestry,[]);
      const gpu = s.observation.processes.filter((p:any)=>{
        assert.equal(p.status,'MEASURED');assert.equal(p.diagnosticCommandLine?.status,'MEASURED');
        return p.diagnosticCommandLine.value.includes('--type=gpu-process');
      });
      assert.equal(gpu.length,1);assert(!gpu[0].diagnosticCommandLine.value.includes('--use-gl=disabled'));
    }
    const receipt=join(out,'classification.json');
    writeFileSync(receipt,JSON.stringify({status:'PASS',lateSamples:late.length,firstMs:late[0]?.requestedMs,lastMs:late.at(-1)?.completedMs,maxGapMs:Math.max(...late.slice(1).map((s,i)=>s.requestedMs-late[i]!.completedMs)),scope:'Observed window only; not continuous process event tracing',qualification:'NOT_RUN'},null,2));
    return {receipt};
  } },
  { id: 'complete-feature-map-parity-and-real-webgl-webgl2-webgpu-work', run() {
    const receipt=join(out,'gpu-work.json');const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));
    assert.deepEqual(result.gpuFeatures,baselineResult.gpuFeatures);
    const work=JSON.parse(readFileSync(receipt,'utf8'));assert(!work.error,work.error);
    assert.deepEqual(work.gl.map((r:any)=>r.kind),['webgl','webgl2']);
    for(const row of work.gl){assert.equal(row.error,0);assert.deepEqual(row.pixel,[255,0,0,255]);assert(!/swiftshader|software/i.test(row.renderer));}
    assert.equal(work.webgpu.value,123456789);assert.deepEqual(work.webgpu.errors,[]);
    return {receipt,gpuFeatures:result.gpuFeatures};
  } },
''' + s[end:]
s=s.replace("[process.argv[1]!, contract,", "[process.argv[1]!, 'scripts/engine/r16-gpu-capability-probe.mjs', spec.baselineGate, ...Object.keys(baseline.hashes), ...Object.keys(baseline.artifactHashes), contract,")
(root/'scripts/engine/check-r16-gpu-info-policy.ts').write_text(s,encoding='utf8')
print(json.dumps({'contract':spec['identity'],'snapshot':str(snapshot)}))
