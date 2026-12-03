"""Complete a new idle control without repeating a valid active calibration arm."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
CONTRACT=ROOT/'docs/testing/R16-MEMORY-TREND-CALIBRATION-V2.json'
spec=importlib.util.spec_from_file_location('calibration',ROOT/'scripts/engine/run-r16-memory-trend-calibration.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
read,write,sha=base.read,base.write,base.sha


def prepare(arm,mode,schedule):
    generated=base.prepare(arm,mode,'idle',schedule)
    manifest=generated.with_name('method.json');record=read(manifest)
    source=generated.read_text(encoding='utf8');patches=[]
    def replace(old,new):
        nonlocal source
        assert source.count(old)==1,(old[:100],source.count(old))
        source=source.replace(old,new)
        patches.append({'original':old,'replacement':new,'occurrences':1})
    replace('const inputs = [','const inputs = [\n'+''.join('  '+json.dumps(str(p))+',\n' for p in [Path(__file__).resolve(),CONTRACT]))
    replace('"memory-trend-calibration-idle-repetition-"','"memory-trend-calibration-idle-v2-repetition-"')
    replace('const closedAt=performance.now();maximumStartLatenessMs=Math.max(maximumStartLatenessMs,closedAt-openedAt-planned.closedOffsetMs);',
            'const closedAt=performance.now(),postQueryBoundaryLatenessMs=closedAt-openedAt-planned.closedOffsetMs;')
    replace("const row={calibrationArm:'idle',", "const beforeCloseObserver=processObservations.find(o=>o.label==='before-close-'+cycle);const beforeCloseObserverElapsedMs=beforeCloseObserver.attempts.at(-1).completedAt-beforeCloseObserver.attempts[0].startedAt;\n const row={schedulingVersion:2,postQueryBoundaryLatenessMs,beforeCloseObserverElapsedMs,calibrationArm:'idle',")
    replace('same-real-Workbench-parent-39-idle-calibration-rounds-with-frozen-capture-schedule',
            'same-real-Workbench-parent-39-idle-calibration-rounds-with-workload-and-observer-timing-separated')
    generated.write_text(source,encoding='utf8')
    record['calibrationPatches'].extend(patches)
    record.update(generatedSha256=sha(generated),calibrationIdentity=read(CONTRACT)['identity'],schedulingVersion=2)
    record['hashes'].update({str(p):sha(p) for p in [Path(__file__).resolve(),CONTRACT]})
    write(manifest,record)
    return generated


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('active_pair',type=Path)
    args=parser.parse_args()
    previous=read(args.active_pair)
    assert len(previous['arms'])==1 and previous['arms'][0]['arm']=='active'
    assert previous['status']=='FAIL' and previous['qualification']=='NOT_RUN'
    # Preserve and bind the original source version and complete successful arm.
    hashes={str(p):sha(p) for p in [Path(__file__).resolve(),CONTRACT,Path(base.__file__),base.IDLE,base.CONTRACT]}
    for p,h in (previous['hashes']|previous['artifactHashes']).items():
        assert sha(ROOT/p)==h,p
        hashes[p]=h
    active=previous['arms'][0];gate=read(active['gate'])
    assert gate['status']=='PASS' and not gate['changedInputs'] and not gate['failures']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(ROOT/p)==h,p
    rows=read(Path(active['raw'])/'cycles.json')
    frozen_schedule=args.active_pair.parent/'schedule.json'
    assert read(frozen_schedule)==base.schedule_from(rows)
    assert base.life.assess(active)['status']=='REVIEW_REQUIRED'
    cfg=read(base.CONTRACT)
    args.repetition=previous['pair'];args.delivery=ROOT/cfg['inputs']['delivery'];args.build=ROOT/cfg['inputs']['build']
    folder=ROOT/'artifacts/engine-functional/r16-memory-trend-calibration'
    out=Path(tempfile.mkdtemp(prefix='pair-'+str(args.repetition)+'-v2-',dir=folder))
    schedule=out/'schedule.json';schedule.write_bytes(frozen_schedule.read_bytes())
    target=out/'idle';target.mkdir()
    runner=base.life.controller(target)
    runner.__globals__['prepare']=lambda arm,mode:prepare(arm,mode,schedule)
    print(json.dumps({'output':str(out),'reusedActive':active['gate'],'newIdleRounds':39}),flush=True)
    arms=[active];failure=None
    artifacts=[args.active_pair,schedule,Path(active['gate']),Path(active['timeline']),Path(active['environmentBefore']),Path(active['environmentAfter'])]
    try:
        before=base.environment(target/'environment-before.json')
        assert before==read(active['environmentBefore'])==read(active['environmentAfter'])
        arm=runner(target,'on',args)
        after=base.environment(target/'environment-after.json')
        assert before==after
        row={'arm':'idle',**arm,'environmentBefore':str(target/'environment-before.json'),'environmentAfter':str(target/'environment-after.json')}
        arms.append(row)
        assert (active['rootPid'],active['rootBirth'])!=(arm['rootPid'],arm['rootBirth'])
        timeline=read(arm['timeline'])
        assert timeline['status']=='PASS' and timeline['coverage']=='COMPLETE_SAMPLED_WINDOW'
        assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
        assert timeline['sampledTreeRssPeak']['bytes']<=1536*1048576
        artifacts.extend([Path(arm['gate']),Path(arm['timeline']),target/'environment-before.json',target/'environment-after.json',target/'on/collector.ts',target/'on/method.json',Path(arm['raw'])/'cycles.json'])
    except Exception:failure=traceback.format_exc()
    changed=[p for p,h in hashes.items() if sha(ROOT/p)!=h]
    result={'identity':read(CONTRACT)['identity'],'status':'FAIL' if failure or changed else 'COLLECTED_PENDING_CALIBRATION',
            'pair':args.repetition,'arms':arms,'failure':failure,'changedInputs':changed,'hashes':hashes,
            'artifactHashes':{str(p):sha(p) for p in artifacts},'qualification':'NOT_RUN',
            'preservedFailedControl':str(args.active_pair),'scope':read(CONTRACT)['limits']}
    write(out/'result.json',result)
    print(json.dumps({'output':str(out),'status':result['status'],'failure':failure}),flush=True)
    return int(result['status']=='FAIL')


if __name__=='__main__':raise SystemExit(main())
