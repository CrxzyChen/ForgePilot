"""Bounded diagnostic linked to the existing, explicitly admitted Release library."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as f:
        json.dump(value, f, indent=2)


def main():
    capture = Path(sys.argv[1]).resolve()
    assert capture.is_relative_to(ROOT / 'artifacts/engine-functional/r18-native-pose-stages')
    spec = read(capture / 'capture.json')
    assert spec['status'] == 'CAPTURED_ORDINARY_WIRE' and spec['closed'] and spec['rows'] == 145
    bindings = dict(spec['bindings'])
    for p, h in bindings.items():
        assert sha(p) == h, p
    release_dir = ROOT / 'artifacts/engine-functional/r18-current-release/prepared-kyssva'
    release = read(release_dir / 'build-binding.json')
    assert subprocess.check_output(['rustc', '-Vv'], text=True).strip() == release['versions']['rustc']
    cargo = [json.loads(s) for s in (release_dir / 'cargo.jsonl').read_text().splitlines()]
    out = Path(tempfile.mkdtemp(prefix='measure-', dir=capture.parent))
    encoder = ROOT / 'crates/engine-runtime/src/native_session/animation_pose_wire.rs'
    code = encoder.read_text(encoding='utf8')
    edits = [
        ('    if pose.version !=', '    let stage_start=std::time::Instant::now();\n    if pose.version !='),
        ('    let mut values = Vec::with_capacity(bytes);', '    let validated=std::time::Instant::now();\n    let mut values = Vec::with_capacity(bytes);'),
        ('    use std::io::Write;', '    let packed=std::time::Instant::now();\n    use std::io::Write;'),
        ('    Ok(DeflateAnimationPoseObservation {', '    let deflated=std::time::Instant::now();\n    let values_base64=STANDARD.encode(compressed);\n    let encoded=std::time::Instant::now();\n    STAGES.with(|s| *s.borrow_mut()=Some([validated.duration_since(stage_start).as_secs_f64()*1000.,packed.duration_since(validated).as_secs_f64()*1000.,deflated.duration_since(packed).as_secs_f64()*1000.,encoded.duration_since(deflated).as_secs_f64()*1000.]));\n    Ok(DeflateAnimationPoseObservation {'),
        ('        values_base64: STANDARD.encode(compressed),', '        values_base64,'),
    ]
    for before, after in edits:
        assert code.count(before) == 1, before
        code = code.replace(before, after)
    code += '\nthread_local! { static STAGES:std::cell::RefCell<Option<[f64;4]>>=const {std::cell::RefCell::new(None)}; }\npub fn take_stages()->[f64;4] { STAGES.with(|s|s.borrow_mut().take().unwrap()) }\n'
    (out / 'instrumented_encoder.rs').write_text(code, encoding='utf8')
    harness = r'''
use ai_game_runtime::native_program::NativeProgram;
use ai_game_runtime::native_session::{NativeSession,AdvanceRequest,AnimationPoseObservation,AnimationPoseObservationRequest,encode_deflate_animation_pose,PROTOCOL};
use serde_json::{Value,json};
use std::{fs,path::PathBuf,time::{Duration,Instant}};
mod instrumented_encoder;
fn main(){
 let args:Vec<String>=std::env::args().collect();let input=PathBuf::from(&args[1]);
 let program=fs::read(input.join("program.json")).unwrap();
 let capture:Vec<Value>=serde_json::from_slice(&fs::read(input.join("observations.json")).unwrap()).unwrap();
 assert_eq!(capture.len(),145);let mut rows=Vec::with_capacity(435);
 for repetition in 0..3 {
  let p:NativeProgram=serde_json::from_slice(&program).unwrap();let execution=p.open(Duration::from_secs(1)).unwrap();
  let id=capture[0]["request"]["session"].as_str().unwrap().to_string();
  let revision=execution.revision().to_string();assert_eq!(revision,capture[0]["request"]["revision"].as_str().unwrap());
  let mut session=NativeSession::new(id.clone(),execution).unwrap();
  for (tick,record) in capture.iter().enumerate(){
   if tick>0 {let result=session.advance(AdvanceRequest{persistence_boundary:None,persistence_inputs:vec![],protocol:PROTOCOL.into(),session:id.clone(),revision:revision.clone(),sequence:(tick-1)as u64,expected_tick:(tick-1)as u64,ticks:1,inputs:vec![vec![]]}).unwrap();assert!(result.failure.is_none());assert_eq!(result.next_tick,tick as u64);}
   let request:AnimationPoseObservationRequest=serde_json::from_value(record["request"].clone()).unwrap();
   let start=Instant::now();let pose=session.observe_animation_poses(&request).unwrap();let observe_ms=start.elapsed().as_secs_f64()*1000.;
   let start=Instant::now();let original=encode_deflate_animation_pose(&pose).unwrap();let encode_ms=start.elapsed().as_secs_f64()*1000.;
   let start=Instant::now();let bytes=serde_json::to_vec(&original).unwrap();let serialize_ms=start.elapsed().as_secs_f64()*1000.;
   let original_value:Value=serde_json::from_slice(&bytes).unwrap();
   assert_eq!(original_value,record["wire"],"Ordinary executable wire mismatch at repetition{repetition} tick{tick}");
   let instrumented=instrumented_encoder::encode_deflate_animation_pose(&pose).unwrap();
   let stages=instrumented_encoder::take_stages();
   assert_eq!(serde_json::to_vec(&instrumented).unwrap(),bytes,"Private encoder differs");
   rows.push(json!({"repetition":repetition,"tick":tick,"actors":pose.actors.len(),"wireBytes":bytes.len(),"observeMs":observe_ms,"encodeMs":encode_ms,"serializeMs":serialize_ms,"validateMs":stages[0],"packMs":stages[1],"deflateMs":stages[2],"base64Ms":stages[3]}));
  }
  session.close();let request:AnimationPoseObservationRequest=serde_json::from_value(capture[144]["request"].clone()).unwrap();assert!(session.observe_animation_poses(&request).is_err());
 }
 fs::write(&args[2],serde_json::to_vec(&json!({"status":"PASS_DIAGNOSTIC_ONLY","normalCloses":3,"ordinaryWireParity":435,"instrumentedEncoderByteParity":435,"rows":rows,"qualification":"NOT_RUN"})).unwrap()).unwrap();
}
'''
    (out / 'main.rs').write_text(harness, encoding='utf8')
    command = ['rustc', '--edition=2024', str(out / 'main.rs'), '-C', 'opt-level=3', '-C', 'codegen-units=1', '-C', 'lto=thin', '-L', 'dependency='+str(release_dir / 'cargo-target/release/deps'), '-o', str(out / 'diagnostic.exe')]
    for name in ['ai_game_runtime', 'serde_json', 'serde', 'base64', 'flate2']:
        matched = [r for r in cargo if r.get('reason') == 'compiler-artifact' and r['target']['name'] == name]
        assert len(matched) == 1
        libraries = [p for p in matched[0]['filenames'] if p.endswith('.rlib')]
        assert len(libraries) == 1
        command += ['--extern', name+'='+libraries[0]]
    for r in cargo:
        if r.get('reason') == 'build-script-executed':
            for p in r['linked_paths']:
                command += ['-L', p]
    # Bind all candidate link inputs, including transitive Rust and native archives.
    for p in (release_dir / 'cargo-target/release').rglob('*'):
        if p.is_file() and p.suffix in ['.rlib', '.rmeta', '.lib']:
            bindings[str(p)] = sha(p)
    for p in [Path(__file__).resolve(), encoder, out/'main.rs', out/'instrumented_encoder.rs', capture/'capture.json', release_dir/'cargo.jsonl']:
        bindings[str(p)] = sha(p)
    write(out/'contract.json', dict(identity='r18-native-pose-stage-replay/1',capture=str(capture),bindings=bindings,command=command,edits=edits,repetitions=3,warmupTicks=24,measuredTicks=120,qualification='NOT_RUN',formalAdmission=False,scope=spec['scope'],ordering='Original encoder then instrumented copy; instrumented copy is warm and stage figures are diagnostic, not an optimization comparison.'))
    print(json.dumps(dict(out=str(out),status='COMPILING_PRIVATE_DIAGNOSTIC')),flush=True)
    with (out/'compile.txt').open('w',encoding='utf8') as log:
        code = subprocess.call(command,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
    write(out/'compile-exit.json',dict(exitCode=code));assert code==0,str(out/'compile.txt')
    with (out/'replay.txt').open('w',encoding='utf8') as log:
        code = subprocess.call([str(out/'diagnostic.exe'),str(capture),str(out/'observations.json')],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
    write(out/'replay-exit.json',dict(exitCode=code));assert code==0,str(out/'replay.txt')
    raw=read(out/'observations.json');assert raw['normalCloses']==3 and raw['ordinaryWireParity']==435 and raw['instrumentedEncoderByteParity']==435
    summary=[]
    for repetition in range(3):
        rows=[r for r in raw['rows'] if r['repetition']==repetition and r['tick']>24];assert len(rows)==120
        item=dict(repetition=repetition)
        for k in ['observeMs','encodeMs','serializeMs','validateMs','packMs','deflateMs','base64Ms']:
            values=sorted(r[k] for r in rows);item[k]=dict(p50=(values[59]+values[60])/2,p95=values[113],maximum=values[-1])
        summary.append(item)
    for p,h in bindings.items():assert sha(p)==h,p
    write(out/'review.json',dict(status='VERIFIED_NATIVE_STAGE_DIAGNOSTIC',summary=summary,ordinaryWireParity=435,instrumentedEncoderByteParity=435,normalCloses=3,bindings=bindings,artifacts={str(p):sha(p)for p in out.iterdir()if p.is_file()},qualification='NOT_RUN',formalAdmission=False,limitations=spec['scope']))
    print(json.dumps(dict(path=str(out/'review.json'),sha256=sha(out/'review.json'),summary=summary)),flush=True)


if __name__=='__main__':
    main()
