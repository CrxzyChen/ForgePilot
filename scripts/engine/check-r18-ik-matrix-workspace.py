"""Bounded non-test-build comparison with the frozen pre-fix admitted solver."""
import hashlib
import json
from pathlib import Path
import statistics
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-ik-matrix-workspace'
BASELINE = BASE / 'baseline-16168c73'


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def write(p, value):
    with p.open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


def main():
    assert read(BASELINE / 'result.json')['exitCode'] == 101
    assert 'IK_MATRIX_WORK original=48 admitted=48' in (BASELINE / 'test.txt').read_text(encoding='utf-8-sig')
    checks = [('animation-release.txt', 59), ('headless.txt', 2), ('native-pose.txt', 8), ('native-deformation.txt', 5)]
    for name, count in checks:
        log = (BASE / name).read_text(encoding='utf-8-sig')
        assert f'test result: ok. {count} passed; 0 failed; 0 ignored;' in log, name
    assert 'IK_MATRIX_WORK original=48 admitted=18' in (BASE / 'animation-release.txt').read_text(encoding='utf-8-sig')
    out = Path(tempfile.mkdtemp(prefix='review-', dir=BASE))
    release = ROOT / 'artifacts/engine-functional/r18-current-release/prepared-kyssva'
    build = read(release / 'build-binding.json')
    assert subprocess.check_output(['rustc', '-Vv'], text=True).strip() == build['versions']['rustc']
    cargo = [json.loads(s) for s in (release / 'cargo.jsonl').read_text().splitlines()]
    paths = [Path(__file__).resolve(), ROOT / 'Cargo.toml', ROOT / 'Cargo.lock', ROOT / 'docs/testing/R18-IK-MATRIX-WORKSPACE-v1.json', release / 'cargo.jsonl', release / 'build-binding.json', ROOT / 'artifacts/r10-animation-core-input-v1.json']
    paths += list((ROOT / 'crates/animation').rglob('*.rs'))
    paths.append(ROOT / 'crates/animation/Cargo.toml')
    paths += list((ROOT / 'crates/engine-runtime/src').rglob('*.rs'))
    paths += [p for p in BASELINE.iterdir() if p.is_file()]
    paths += [BASE / name for name, _ in checks]
    paths += [BASE / 'animation-first.txt', BASE / 'dependency-guard.txt', ROOT / 'artifacts/r10-architecture/P68-01/run-PWH2QQ/result.json']
    source = r'''
use animation_hierarchy::{Node,Pose,AdmittedHierarchy};
use std::{collections::BTreeMap,hint::black_box,time::Instant};
use serde_json::json;
fn bits(p:&BTreeMap<String,Pose>)->Vec<(&str,Vec<u64>)>{p.iter().map(|(id,p)|(id.as_str(),p.translation.iter().chain(&p.rotation).chain(&p.scale).map(|n|n.to_bits()).collect())).collect()}
fn main(){
 let n:Vec<Node>=(0..16).map(|i|Node{id:format!("bone:{i}"),parent_id:match i{0=>None,2=>Some("bone:1".into()),_=>Some("bone:0".into())},pose:Pose{translation:[0.,1.,-0.],rotation:[0.,0.,0.,1.],scale:[1.;3]}}).collect();
 let plan=AdmittedHierarchy::new(n).unwrap();let sampled=BTreeMap::new();let mut rows=Vec::new();let mut compared=0;
 for repetition in 0..3 {for group in 0..144 {
  let value=json!({"rootBoneId":"bone:0","jointBoneId":"bone:1","tipBoneId":"bone:2","target":[0.5+group as f64*0.005,2.,0.],"pole":[0.,0.,1.],"minBend":0.,"maxBend":std::f64::consts::PI,"weight":0.75});
  let c:animation_ik::Constraint=serde_json::from_value(value.clone()).unwrap();
  let old:old_ik::Constraint=serde_json::from_value(value).unwrap();
  let mut times=[0.;2];let mut results=Vec::new();
  for pass in 0..2 {let candidate=(pass+group+repetition)%2;let start=Instant::now();
   let output:Vec<_>=(0..32).map(|_|if candidate==1{animation_ik::solve_pose_admitted(black_box(&plan),black_box(&sampled),black_box(&c)).unwrap()}else{old_ik::solve_pose_admitted(black_box(&plan),black_box(&sampled),black_box(&old)).unwrap()}).collect();
   times[candidate]=start.elapsed().as_secs_f64()*1000.;results.push(output);
  }
  for(a,b)in results[0].iter().zip(&results[1]){assert_eq!(bits(a),bits(b));compared+=1;}
  if group>=24{rows.push(json!({"repetition":repetition,"group":group,"oldAdmittedMs":times[0],"workspaceMs":times[1]}));}
 }}
 assert_eq!(compared,13824);assert_eq!(rows.len(),360);
 std::fs::write(std::env::args().nth(1).unwrap(),serde_json::to_vec(&json!({"rows":rows,"fullPoseComparisons":compared,"cfgTest":cfg!(test)})).unwrap()).unwrap();
}
'''
    hierarchy_source = (ROOT / 'crates/animation/src/animation_hierarchy.rs').read_text(encoding='utf8')
    assert hierarchy_source.count('mod admitted;') == 1
    hierarchy_copy = out / 'animation_hierarchy.rs'
    hierarchy_copy.write_text(hierarchy_source.replace('mod admitted;', '#[path=' + json.dumps((ROOT / 'crates/animation/src/animation_hierarchy/admitted.rs').as_posix()) + '] mod admitted;'), encoding='utf8')
    paths.append(hierarchy_copy)
    modules = [('animation_hierarchy', hierarchy_copy), ('animation_sampling', ROOT / 'crates/animation/src/animation_sampling.rs'), ('animation_ik', ROOT / 'crates/animation/src/animation_ik.rs'), ('old_ik', BASELINE / 'animation_ik.rs')]
    source = '\n'.join(f'#[path={json.dumps(p.as_posix())}] mod {name};' for name, p in modules) + '\n' + source
    harness = out / 'main.rs'
    harness.write_text(source, encoding='utf8')
    paths.append(harness)
    command = ['rustc', '--edition=2024', str(harness), '-C', 'opt-level=3', '-C', 'codegen-units=1', '-C', 'lto=thin', '-L', 'dependency=' + str(release / 'cargo-target/release/deps'), '-o', str(out / 'comparison.exe')]
    for name in ['glam', 'serde', 'serde_json']:
        found = [r for r in cargo if r.get('reason') == 'compiler-artifact' and r['target']['name'] == name]
        if name == 'glam':
            assert 'glam = "=0.33.11"' in (ROOT / 'crates/animation/Cargo.toml').read_text()
            found = [r for r in found if r['package_id'].endswith('#glam@0.33.11')]
        assert len(found) == 1, name
        libraries = [p for p in found[0]['filenames'] if p.endswith('.rlib')]
        assert len(libraries) == 1
        command += ['--extern', name + '=' + libraries[0]]
    paths += [p for p in (release / 'cargo-target/release/deps').iterdir() if p.suffix in ['.rlib', '.rmeta', '.lib']]
    bindings = {str(p): sha(p) for p in paths}
    write(out / 'contract.json', dict(identity='r18-ik-matrix-workspace-diagnostic/1', bindings=bindings, command=command, repetitions=3, warmGroups=24, measuredGroups=120, solvesPerGroup=32, order='Alternating original/candidate; comparisons outside timing; default cfg(test)=false.', scope='Solver-only neutral16bone diagnostic; no runtime/stdio/window/frame/memory qualification.', qualification='NOT_RUN', formalAdmission=False))
    print(json.dumps(dict(status='COMPILING_NON_TEST_COMPARISON', path=str(out))), flush=True)
    for name, cmd in [('compile', command), ('compare', [str(out / 'comparison.exe'), str(out / 'timing.json')])]:
        with (out / (name + '.txt')).open('wb') as log:
            code = subprocess.call(cmd, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        write(out / (name + '-exit.json'), dict(command=cmd, exitCode=code))
        assert code == 0, name
    raw = read(out / 'timing.json')
    assert raw['fullPoseComparisons'] == 13824 and raw['cfgTest'] is False and len(raw['rows']) == 360
    summary = []
    for repetition in range(3):
        rows = [r for r in raw['rows'] if r['repetition'] == repetition]
        assert len(rows) == 120
        item = dict(repetition=repetition)
        for key in ['oldAdmittedMs', 'workspaceMs']:
            values = sorted(r[key] for r in rows)
            item[key] = dict(p50=statistics.median(values), p95=values[113], maximum=values[-1])
        summary.append(item)
    for p, h in bindings.items():
        assert sha(p) == h, p
    write(out / 'record.json', dict(status='PASS_IK_WORK_VALUES_FAILURES_AND_NATIVE_REGRESSION', bindings=bindings, artifacts={str(p): sha(p) for p in out.iterdir() if p.is_file()}, tests=dict(animationLibrary=59, originalHeadless=2, nativePose=8, nativeDeformation=5, dependencyGuard=4), work=dict(localMatricesBefore=48, localMatricesAfter=18, residentCacheBytes=0), numericParity=dict(extendedPoseComparisons=8160, timingFullSolveComparisons=13824, dynamicFailureControls=14, lateUpdateFailureControls=4), diagnostic=summary, qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48', limitations=['Solver-only non-test-build timing; not whole native pose or application gain.', 'The earlier library timing ran with test counters and concurrent unit cases; use the separate non-test comparison for this diagnostic.', 'The initial default headless run retained one explicit ignore; headless.txt subsequently executed both original tests with the original fixture.']))
    print(json.dumps(dict(path=str(out / 'record.json'), sha256=sha(out / 'record.json'), summary=summary)), flush=True)


if __name__ == '__main__':
    main()
