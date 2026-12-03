"""Assemble all three audited calibration pairs; never invent a growth allowance."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
CASE_IDS=[
    'current-sources-independent-parents-and-recorded-environment',
    'original-active-work-resource-and-immediate-close-assertions',
    'every-idle-capture-and-boundary-replays-frozen-active-schedule',
    'sampled-lifecycle-windows-and-all-unqualified-trend-series',
]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('audits',nargs=3,type=Path)
    args=parser.parse_args()
    hashes={};cache={}

    def bind(path,expected=None):
        path=(ROOT/path).resolve()
        if path not in cache:cache[path]=hashlib.sha256(path.read_bytes()).hexdigest()
        digest=cache[path]
        if expected is not None:assert digest==expected,str(path)
        hashes[str(path)]=digest
        return path

    for path in [Path(__file__).resolve(),ROOT/'docs/testing/R16-MEMORY-TREND-CALIBRATION.json',
                 ROOT/'docs/testing/R16-MEMORY-TREND-CALIBRATION-V2.json',ROOT/'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']:
        bind(path)
    pairs=[];parents=set();environments=[];versions=[];table=[]
    totals={'pairs':3,'independentParents':6,'activeCycles':0,'idleRounds':0,'activeFrames':0,
            'idleCaptures':0,'audioPairs':0,'sampledTimelinePoints':0,'maximumCloseMs':0}
    for audit_path in args.audits:
        audit_path=bind(audit_path);audit=read(audit_path)
        assert audit['status']=='PASS' and audit['qualification']=='NOT_RUN'
        assert [c['id'] for c in audit['cases']]==CASE_IDS
        assert all(c['status']=='PASS' for c in audit['cases'])
        for p,h in audit['hashes'].items():bind(Path(p),h)
        driver_path=audit_path.parent.parent/'result.json'
        driver=read(bind(driver_path))
        assert driver['identity']=='r16-memory-trend-calibration/2'
        assert driver['status']=='COLLECTED_PENDING_CALIBRATION' and driver['qualification']=='NOT_RUN'
        assert driver['failure'] is None and not driver['changedInputs']
        assert [a['arm'] for a in driver['arms']]==['active','idle']
        assert driver['pair'] not in [p['pair'] for p in pairs]
        active_details=audit['cases'][1]['details'];schedule=audit['cases'][2]['details']
        timelines=audit['cases'][3]['details']['arms']
        assert active_details['cycles']==39 and active_details['warmup']==9 and active_details['measured']==30
        assert schedule['roundsPerParent']==39 and schedule['logicalCapturesPerParent']==4680
        totals['activeCycles']+=39;totals['idleRounds']+=39
        totals['activeFrames']+=active_details['frames'];totals['idleCaptures']+=schedule['logicalCapturesPerParent']
        totals['audioPairs']+=active_details['audioPairs']
        totals['maximumCloseMs']=max(totals['maximumCloseMs'],active_details['maximumCloseMs'])
        for arm,timeline_summary in zip(driver['arms'],timelines):
            assert arm['arm']==timeline_summary['arm']
            parent=(arm['rootPid'],arm['rootBirth']);assert parent not in parents;parents.add(parent)
            env=read(arm['environmentBefore']);assert env==read(arm['environmentAfter']);environments.append(env)
            versions.append(read(Path(arm['raw'])/'workbench-result.json')['versions'])
            trends=read(bind(Path(timeline_summary['trends'])))
            totals['sampledTimelinePoints']+=timeline_summary['samples']
            for dpi in [1,1.5,2]:
                for metric in ['rss','privateCommit','mainHeapUsed','mainHeapCapacity']:
                    trend=trends[f'dpi:{dpi}:{metric}'];assert trend['count']==len(trend['samples'])==10
                    assert trend['verdict']=='REVIEW_REQUIRED'
                    table.append({'pair':driver['pair'],'arm':arm['arm'],'dpi':dpi,'metric':metric,
                                  'slopeMiBPerReopen':trend['slopeMiBPerReopen'],
                                  'firstThreeMedianMiB':trend['firstThreeMedianMiB'],
                                  'lastThreeMedianMiB':trend['lastThreeMedianMiB'],
                                  'medianGrowthMiB':trend['medianGrowthMiB'],'samples':trend['samples']})
        pairs.append({'pair':driver['pair'],'receipt':str(driver_path),'audit':str(audit_path),
                      'activeWork':active_details,'schedule':schedule,'timelines':timelines})
    assert sorted(p['pair'] for p in pairs)==[1,2,3] and len(parents)==6
    assert all(x==environments[0] for x in environments) and all(x==versions[0] for x in versions)
    assert totals['activeFrames']==totals['idleCaptures']==14040 and totals['audioPairs']==3744
    base=ROOT/'artifacts/engine-functional/r16-memory-trend-calibration'
    out=Path(tempfile.mkdtemp(prefix='matrix-',dir=base))
    csv_path=out/'trends.csv'
    with csv_path.open('w',encoding='utf8',newline='') as stream:
        fields=[k for k in table[0] if k!='samples'];writer=csv.DictWriter(stream,fieldnames=fields)
        writer.writeheader();writer.writerows({k:row[k] for k in fields} for row in table)
    overview={}
    for arm in ['active','idle']:
        overview[arm]={}
        for metric in ['rss','privateCommit','mainHeapUsed','mainHeapCapacity']:
            rows=[r for r in table if r['arm']==arm and r['metric']==metric]
            overview[arm][metric]={'sameDpiSeries':len(rows),
                'slopeRangeMiBPerReopen':[min(r['slopeMiBPerReopen'] for r in rows),max(r['slopeMiBPerReopen'] for r in rows)],
                'medianGrowthRangeMiB':[min(r['medianGrowthMiB'] for r in rows),max(r['medianGrowthMiB'] for r in rows)]}
    result={'identity':'r16-memory-trend-calibration-matrix/2',
            'status':'THREE_PAIRS_VERIFIED_NUMERIC_CALIBRATION_UNRESOLVED','qualification':'NOT_RUN',
            'pairs':sorted(pairs,key=lambda p:p['pair']),'totals':totals,'overview':overview,'series':table,
            'hardware':environments[0],'versions':versions[0],'numericTolerance':None,
            'interpretation':'All scheduled active/idle pairs and every post-warmup same-DPI sample are present. '
                'Observed positive slopes are measurements, not acceptable allowances. Idle controls cannot '
                'bound legitimate active allocation alone; differences are not leaked bytes or exact causal attribution. '
                'No tail-only replacement of the thirty measured cycles, old FAIL relabelling or qualification follows.',
            'next':'Review the complete per-owner/heap-capacity and active/idle trajectories to decide whether a '
                'zero-centred tolerance has an engineering basis. Freeze a justified numeric policy separately '
                'before separate qualification; unresolved reference drift must remain explicit.',
            'hashes':hashes,'artifactHashes':{str(csv_path):hashlib.sha256(csv_path.read_bytes()).hexdigest()}}
    (out/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps({'output':str(out/'result.json'),'status':result['status'],'totals':totals,'overview':overview,'bindings':len(hashes)},ensure_ascii=False))


if __name__=='__main__':main()
