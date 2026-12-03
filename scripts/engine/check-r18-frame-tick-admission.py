"""Version2 display/commit alignment controls; no captured performance claims."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

from r18_qualification_preflight import ROOT, evaluate


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    original = ROOT/'artifacts/engine-functional/r18-qualification-rejection/checks-cv9cvnkr/control-input.json'
    prior = ROOT/'artifacts/engine-functional/r18-qualification-rejection/verified-r9rkm_de/record.json'
    assert sha(original) == json.loads(prior.read_text())['bindings'][str(original)]
    source = json.loads(original.read_text())
    source['identity'] = 'r18-qualification-preflight-input/2'
    profiles = {}
    for name, factor in [('repeated-display', 0.5), ('coalesced-display', 2)]:
        profile = copy.deepcopy(source)
        for cell in profile['cells']:
            def state(index):
                return {'ordinal': index+1, 'tick': 100+int(index*factor),
                        'committedThrough': 100+int(index*factor), 'presentId': 'frame-'+str(index+1)}
            cell['warmupFrames'] = [state(i) for i in range(600)]
            for index, frame in enumerate(cell['frames'], 600):
                frame.update(state(index));frame.pop('simulationMs')
                frame['gpu']['presentId'] = frame['presentId']
            boundary = cell['warmupFrames'][-1]['committedThrough']
            end = cell['frames'][-1]['committedThrough']
            cell['simulation'] = {'beforeTick':100, 'measurementStartTick':boundary, 'afterTick':end,
                'commits':[{'tick':tick,'simulationMs':8} for tick in range(101,end+1)]}
            cell['inputs'][0]['presentId'] = cell['frames'][0]['presentId']
        profiles[name] = profile
    base = ROOT/'artifacts/engine-functional/r18-frame-tick-admission';base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='checks-',dir=base))
    for name, profile in profiles.items():
        (out/(name+'.json')).write_text(json.dumps(profile,separators=(',',':')),encoding='utf-8')
    cases = []

    def run(name, changes=(), expected=None, template='repeated-display'):
        profile=copy.deepcopy(profiles[template])
        for path,value in changes:
            target=profile
            parts=path.strip('/').split('/')
            for part in parts[:-1]:target=target[int(part)] if isinstance(target,list) else target[part]
            key=int(parts[-1]) if isinstance(target,list) else parts[-1]
            target[key]=value
        result=evaluate(profile)
        codes={i['code'] for i in result['issues']}
        ok=(result['status']=='REJECTED' and expected in codes) if expected else (result['status']=='READY_FOR_DOMAIN_REVIEW' and not codes)
        ok=ok and result['qualification']=='NOT_RUN' and result['formalAdmission'] is False
        if not expected and ok:
            simulations=[r for r in result['reductions'] if r['metric']=='simulationP99Ms']
            wanted=1800 if template=='repeated-display' else 7200
            ok=len(simulations)==18 and all(r['samples']==wanted and r['value']==8 for r in simulations)
        row={'id':name,'status':'PASS' if ok else 'FAIL','template':template,'changes':changes,
             'expectedIssue':expected,'result':result}
        path=out/(name+'-result.json');path.write_text(json.dumps(row,indent=2),encoding='utf-8')
        cases.append({'id':name,'status':row['status'],'path':str(path),'sha256':sha(path)})

    run('repeated-presentations-preserve-complete-ticks')
    run('coalesced-presentations-preserve-complete-ticks',template='coalesced-display')
    run('display-may-lag-committed-frontier',[('/cells/0/frames/0/tick',399)])
    negatives=[
        ('missing-warmup','/cells/0/warmupFrames',[],'MISSING_WARMUP_FRAMES'),
        ('missing-commit','/cells/0/simulation/commits',profiles['repeated-display']['cells'][0]['simulation']['commits'][1:],'INCOMPLETE_COMMIT_LEDGER'),
        ('duplicate-commit','/cells/0/simulation/commits/1/tick',101,'DROPPED_OR_REORDERED_TICK'),
        ('wrong-frame-ordinal','/cells/0/frames/0/ordinal',602,'DROPPED_OR_REORDERED_FRAME'),
        ('warm-present-reused','/cells/0/frames/0/presentId','frame-600','MISSING_OR_DUPLICATE_PRESENT'),
        ('retrograde-display','/cells/0/frames/2/tick',399,'RETROGRADE_DISPLAY_TICK'),
        ('future-display','/cells/0/frames/0/tick',2200,'FRAME_OUTSIDE_COMMIT_LEDGER'),
        ('display-ahead-of-frontier','/cells/0/frames/0/tick',401,'FRAME_AHEAD_OF_COMMIT_FRONTIER'),
        ('retrograde-frontier','/cells/0/frames/2/committedThrough',399,'RETROGRADE_COMMIT_FRONTIER'),
        ('wrong-warm-boundary','/cells/0/simulation/measurementStartTick',400,'COMMIT_BOUNDARY_MISMATCH'),
        ('wrong-end-boundary','/cells/0/simulation/afterTick',2200,'COMMIT_BOUNDARY_MISMATCH'),
        ('boolean-tick','/cells/0/frames/0/tick',True,'INVALID_FRAME_TICK'),
        ('unsafe-tick','/cells/0/simulation/beforeTick',2**53,'INVALID_COMMIT_BOUNDARIES'),
        ('nonfinite-simulation','/cells/0/simulation/commits/0/simulationMs',float('nan'),'INVALID_RAW_SIMULATION'),
        ('missing-simulation','/cells/0/simulation',None,'MISSING_SIMULATION_LEDGER'),
    ]
    for name,path,value,code in negatives:run(name,[(path,value)],code)
    run('slow-independent-simulation-tail',[(f'/cells/0/simulation/commits/{i}/simulationMs',20) for i in range(299,339)],'BUDGET_EXCEEDED')
    paths=[Path(__file__),ROOT/'scripts/engine/r18_qualification_preflight.py',ROOT/'docs/testing/R18-FRAME-TICK-ADMISSION-v2.json',original,prior]
    helper=ROOT/'scripts/engine/r18_frame_tick_admission.py'
    if helper.exists():paths.append(helper)
    bindings={str(p.resolve()):sha(p) for p in paths}
    for index,p in enumerate(paths):(out/(str(index)+'-'+p.name)).write_bytes(p.read_bytes())
    failures=[c for c in cases if c['status']=='FAIL']
    result={'identity':'r18-frame-tick-admission-checks/2','status':'FAIL' if failures else 'PASS_PREFLIGHT_SCOPE',
            'cases':cases,'failures':failures,'skips':[],'bindings':bindings,'qualification':'NOT_RUN','formalAdmission':False,
            'controls':{name:{'path':str(out/(name+'.json')),'sha256':sha(out/(name+'.json'))} for name in profiles}}
    path=out/'result.json';path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'path':str(path),'passed':len(cases)-len(failures),'total':len(cases),'status':result['status']}))
    return bool(failures)


if __name__=='__main__':
    raise SystemExit(main())
