"""Run exact existing GPU MSAA identity and the isolated counter/decoder tests."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2];probe=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
method=read(probe/'method.json');assert method['status']=='BUILT_NOT_RUN'
out=Path(tempfile.mkdtemp(prefix='gpu-tests-',dir=probe.parent));iso=probe/'isolated-root'
hashes={**method['sourceHashes'],str(Path(__file__).resolve()):sha(__file__)}
report=dict(identity='gpu-submit-probe-tests/1',status='RUNNING',cases=[],failures=[],skips=[],sourceHashes=hashes)
# Preserve the measured workspace exactly. A copied cfg(test) fixture needs
# initialization for the diagnostic-only field, without changing assertions.
test_iso=out/'isolated-test-root';shutil.copytree(iso,test_iso)
fixture=test_iso/'crates/player/src/window_gpu_profile.rs'
original=fixture.read_text(encoding='utf8');old='        let mut p = WindowGpuProfile {\n            queries: vec![],'
new='        let mut p = WindowGpuProfile {\n            breakdown: None,\n            queries: vec![],'
assert original.count(old)==1 and original.index(old)>original.index('#[cfg(test)]')
fixture.write_text(original.replace(old,new),encoding='utf8')
report['testOnlyPatch']=dict(source=str(iso/'crates/player/src/window_gpu_profile.rs'),sourceSha256=sha(iso/'crates/player/src/window_gpu_profile.rs'),path=str(fixture),before=old,after=new,sha256=sha(fixture))
report['isolatedTestHashes']={str(p):sha(p) for p in test_iso.rglob('*') if p.is_file()}
reuse=read(sys.argv[2]) if len(sys.argv)>2 else None
specs=[
    ('actual_thread_counters_are_monotonic',['--manifest-path',str(iso/'Cargo.toml'),'-p','n08-gpu-thread-probe','--lib'],'tests::actual_thread_counters_are_monotonic',[]),
    ('alignment_and_exact_interval_reconstruction',['--manifest-path',str(test_iso/'Cargo.toml'),'-p','ai-game-player','--bin','ai-game-player-gpu-probe'],'gpu_pass_breakdown::tests::alignment_and_exact_interval_reconstruction',[]),
    ('multisample_resize_capture_and_mixed_pipelines',['-p','ai-game-player','--bin','ai-game-player'],'multisample_tests::multisample_resize_capture_and_mixed_pipelines',['--ignored'])]
try:
    for p,h in hashes.items():assert sha(p)==h,p
    for name,args,identity,extra in specs:
        if reuse is not None and name=='actual_thread_counters_are_monotonic':
            for p,h in method['sourceHashes'].items():assert reuse['sourceHashes'][p]==h,p
            prior=next(c for c in reuse['cases'] if c['identity']==identity)
            assert prior['passed']==1 and prior['failed']==prior['ignored']==prior['exit']==0 and sha(prior['log'])==prior['sha256']
            report['cases'].append(dict(prior,reusedFrom=str(Path(sys.argv[2]).resolve())));continue
        command=['cargo','test','--locked','--offline','--target-dir',str(root/'target'),*args,identity,'--','--exact','--nocapture','--test-threads=1',*extra]
        print(json.dumps(dict(starting=name,out=str(out))),flush=True)
        log=out/(name+'.log')
        with log.open('xb') as f:r=subprocess.run(command,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=900,creationflags=subprocess.CREATE_NO_WINDOW)
        text=log.read_text(encoding='utf8');summaries=re.findall(r'test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored;',text)
        assert len(summaries)==1,(name,'MISSING_EXACT_SUMMARY')
        status,passed,failed,ignored=summaries[0]
        case=dict(name=name,identity=identity,command=command,exit=r.returncode,passed=int(passed),failed=int(failed),ignored=int(ignored),log=str(log),sha256=sha(log))
        report['cases'].append(case)
        assert status=='ok' and case['passed']==1 and case['failed']==case['ignored']==case['exit']==0,case
        assert 'test '+identity+' ... ' in text,identity
    for p,h in hashes.items():assert sha(p)==h,p
    for p,h in report['isolatedTestHashes'].items():assert sha(p)==h,p
    report['status']='PASS_ACTUAL_GPU_AND_PROBE_TESTS'
except Exception as error:report.update(status='FAIL');report['failures'].append(str(error))
finally:
    path=out/'result.json';path.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(path=str(path),status=report['status'],cases=report['cases'],failures=report['failures'])),flush=True)
if report['status']=='FAIL':sys.exit(1)
