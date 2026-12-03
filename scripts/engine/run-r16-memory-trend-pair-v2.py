"""Collect a complete version-2 reference pair using unchanged active workload."""
import argparse
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('control_v2',ROOT/'scripts/engine/run-r16-memory-trend-control-v2.py')
v2=importlib.util.module_from_spec(spec);spec.loader.exec_module(v2)
base=v2.base
read,write,sha=base.read,base.write,base.sha


def prepare(arm,mode,kind,schedule):
    generated=base.prepare(arm,mode,kind) if kind=='active' else v2.prepare(arm,mode,schedule)
    source=generated.read_text(encoding='utf8');old='const inputs = ['
    assert source.count(old)==1
    additional=[Path(__file__).resolve(),Path(v2.__file__),v2.CONTRACT]
    new=old+'\n'+''.join('  '+json.dumps(str(p))+',\n' for p in additional)
    source=source.replace(old,new);generated.write_text(source,encoding='utf8')
    manifest=generated.with_name('method.json');data=read(manifest)
    data['calibrationPatches'].append({'original':old,'replacement':new,'occurrences':1})
    data.update(generatedSha256=sha(generated),calibrationIdentity=read(v2.CONTRACT)['identity'])
    data['hashes'].update({str(p):sha(p) for p in additional});write(manifest,data)
    return generated


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pair',type=int,choices=(2,3))
    args=parser.parse_args()
    cfg=read(base.CONTRACT);args.repetition=args.pair
    args.delivery=ROOT/cfg['inputs']['delivery'];args.build=ROOT/cfg['inputs']['build']
    inputs=[Path(__file__).resolve(),Path(v2.__file__),v2.CONTRACT,Path(base.__file__),base.CONTRACT,base.IDLE,*base.life.inputs()]
    hashes={str(p):sha(p) for p in inputs}
    for receipt in [args.delivery,args.build]:
        data=read(receipt)
        assert data['status']=='PASS' and not data['changedInputs']
        for p,h in (data['hashes']|data['artifactHashes']).items():assert sha(ROOT/p)==h,p
        hashes[str(receipt)]=sha(receipt)
    directory=ROOT/'artifacts/engine-functional/r16-memory-trend-calibration'
    out=Path(tempfile.mkdtemp(prefix='pair-'+str(args.pair)+'-v2-',dir=directory))
    print(json.dumps({'output':str(out),'pair':args.pair,'roundsPerArm':39}),flush=True)
    arms=[];artifacts=[];failure=None;schedule=None;first_environment=None
    try:
        for kind in ['active','idle']:
            target=out/kind;target.mkdir()
            runner=base.life.controller(target)
            runner.__globals__['prepare']=lambda arm,mode,kind=kind:prepare(arm,mode,kind,schedule)
            before=base.environment(target/'environment-before.json')
            if first_environment is None:first_environment=before
            assert before==first_environment
            arm=runner(target,'on',args)
            after=base.environment(target/'environment-after.json')
            assert before==after
            row={'arm':kind,**arm,'environmentBefore':str(target/'environment-before.json'),'environmentAfter':str(target/'environment-after.json')}
            arms.append(row)
            artifacts.extend([Path(arm['gate']),Path(arm['timeline']),target/'environment-before.json',target/'environment-after.json',target/'on/collector.ts',target/'on/method.json',Path(arm['raw'])/'cycles.json'])
            timeline=read(arm['timeline'])
            assert timeline['status']=='PASS' and timeline['coverage']=='COMPLETE_SAMPLED_WINDOW'
            assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
            assert timeline['sampledTreeRssPeak']['bytes']<=1536*1048576
            if kind=='active':
                assert base.life.assess(arm)['status']=='REVIEW_REQUIRED'
                schedule=out/'schedule.json';write(schedule,base.schedule_from(read(Path(arm['raw'])/'cycles.json')))
                artifacts.append(schedule)
            else:assert (arms[0]['rootPid'],arms[0]['rootBirth'])!=(arm['rootPid'],arm['rootBirth'])
            write(out/'progress.json',{'arms':arms,'qualification':'NOT_RUN'})
    except Exception:failure=traceback.format_exc()
    changed=[p for p,h in hashes.items() if sha(ROOT/p)!=h]
    result={'identity':read(v2.CONTRACT)['identity'],'status':'FAIL' if failure or changed else 'COLLECTED_PENDING_CALIBRATION',
            'pair':args.pair,'arms':arms,'failure':failure,'changedInputs':changed,'hashes':hashes,
            'artifactHashes':{str(p):sha(p) for p in artifacts},'qualification':'NOT_RUN','scope':read(v2.CONTRACT)['limits']}
    write(out/'result.json',result)
    print(json.dumps({'output':str(out),'status':result['status'],'failure':failure}),flush=True)
    return int(result['status']=='FAIL')


if __name__=='__main__':raise SystemExit(main())
