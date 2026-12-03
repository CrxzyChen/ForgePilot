"""Independent closure, raw-wire mutations and conservative clock inequalities."""
import copy
import hashlib
import json
from pathlib import Path
import statistics
import tempfile
from studio_audio_precommit import check_wire

paths = {
 'capture': 'artifacts/engine-functional/R16/studio-audio-precommit-capture/run-ZX2t4j/result.json',
 'stable': 'artifacts/engine-functional/r16-studio-audio-signal-analysis/run-tyvc2_34/result.json',
 'controls': 'artifacts/engine-functional/r16-studio-audio-control-clocks/run-lju6o32b/result.json',
 'analysis': 'artifacts/engine-functional/r16-studio-audio-precommit-analysis/run-_kodsqev/result.json',
 'observer': 'artifacts/engine-functional/R16/native-precommit-observer/run-HvYqdD/result.json',
 'baseline': 'artifacts/engine-functional/r16-studio-precommit-baseline/run-1c2wt5bs/result.json',
}
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
reports = {k: read(p) for k, p in paths.items()}
root = Path(reports['capture']['cases'][0]['details']['destination'])
wire = read(root/'native-precommit.json'); capture = read(root/'result.json')
analysis = reports['analysis']; bound = {str(Path(__file__)): digest(__file__)}; cases = []

def case(name, fn):
    try: cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as e: cases.append({'id': name, 'status': 'FAIL', 'error': repr(e)})

def closure():
    expected = {'capture':1,'stable':15,'controls':7,'analysis':11,'observer':4}
    for key, count in expected.items():
        r = reports[key]
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert all(c['status']=='PASS' for c in r['cases'])
        assert not r.get('changedInputs') and not r.get('skips') and not r.get('failures')
    for key, r in reports.items():
        for path, h in (r.get('hashes',{}) | r.get('artifactHashes',{})).items():
            assert digest(path) == h, path
            bound[path] = h
        bound[paths[key]] = digest(paths[key])
    assert reports['baseline']['baseline'] == 'EXPECTED_MISSING_PRECOMMIT_BOUND_REPRODUCED'
    assert [c['status'] for c in reports['baseline']['cases']] == ['PASS','FAIL']
    return {'currentCases':expected,'baseline':'Historical missing-bound FAIL retained','productChange':False}
case('current-complete-source-build-fixture-observer-and-endpoint-closure', closure)

def raw_bounds():
    b = check_wire(wire,capture)
    assert len(b) == 701 and len(wire[0]['requests']) == 702
    for w in analysis['windows']: assert w['nativeBound'] == b[w['actionTick']]
    assert capture['final']['starts']==capture['final']['stops']==96
    assert capture['final']['decodes']==4 and capture['final']['contexts'][0]['state']=='closed'
    return {'nativeProcess':wire[0]['pid'],'requestsAndReplies':702,'committedTicks':701,
            'wireBytes':wire[0]['bytes'],'audioSourcePairs':96,'nativeClose':wire[0]['signal']}
case('raw-native-commits-match-publications-and-actual-audio-retirement', raw_bounds)

def inequalities():
    offsets = [(int(b['unixBeforeNs'])+int(b['unixAfterNs']))//2-b['qpc100ns']*100 for b in capture['clockBridges']]
    widths = [int(b['unixAfterNs'])-int(b['unixBeforeNs']) for b in capture['clockBridges']]
    offset = statistics.median_low(offsets)
    error = max(abs(v-offset) for v in offsets)+max(widths)
    assert max(offsets)-min(offsets)<=1_000_000 and 0<=min(widths)<=max(widths)<=1_000_000
    assert error==analysis['clockAlignment']['independentUncertaintyNs']
    assert [w['actionTick'] for w in analysis['windows']]==[120,180,240,300,360,420,480,510,600,660]
    upper=[]
    for w in analysis['windows']:
        request=w['nativeBound']['requestClock']; reply=w['nativeBound']['responseClock']
        low=int(request['unixBeforeNs'])-offset; high=int(request['unixAfterNs'])-offset
        start=int(w['windowStartQpcNs']); end=int(w['windowEndQpcNs'])
        center=(low+high)//2
        assert int(w['targetQpcNs'])==center+177_000_000
        assert 0<=start-(center+177_000_000)<=1_000_000
        assert 19_000_000<=end-start<=21_000_000
        assert start >= int(reply['unixAfterNs'])-offset+error, 'WINDOW_BEFORE_COMMIT_UPPER_BOUND'
        conservative=end-center+(high-low)+error
        assert end-low+error <= conservative <= 200_000_000
        assert w['observedEndpointTargetUpperBoundMs']==conservative/1e6
        upper.append(conservative/1e6)
    return {'tenWindowsMs':[min(upper),max(upper)],'exactCommit':'NOT_MEASURED',
            'proof':'earlier original write lower bound + successful native receipt + later endpoint window'}
case('independent-earliest-write-and-latest-reply-clock-inequalities', inequalities)

def negatives():
    def frame_change(value, group, index, fn):
        row=value[0][group][index]; data=json.loads(row['frame']); fn(data); row['frame']=json.dumps(data)+'\n'
    mutations=[
      ('sequence-retry',lambda v:frame_change(v,'requests',121,lambda x:x['command']['request'].__setitem__('sequence',119))),
      ('missing-committed-receipt',lambda v:frame_change(v,'replies',121,lambda x:x['result'].__setitem__('failure',{'code':'FAILED'}))),
      ('wrong-session',lambda v:frame_change(v,'replies',121,lambda x:x['result'].__setitem__('session','session:other'))),
      ('wrong-end-tick',lambda v:frame_change(v,'replies',121,lambda x:x['result'].__setitem__('next_tick',120))),
      ('wrong-native-gain',lambda v:frame_change(v,'replies',121,lambda x:next(r for r in x['result']['ticks'][0]['world']['components'] if r[0]=='fixture:effects')[4].__setitem__('volume',.25))),
      ('timestamp-after-response',lambda v:v[0]['requests'][121].__setitem__('clock',copy.deepcopy(v[0]['requests'][124]['clock']))),
      ('observer-overflow',lambda v:v[0].__setitem__('overflow',True)),
      ('second-native-process',lambda v:v.append(copy.deepcopy(v[0]))),
    ]
    rejected=[]
    for name,change in mutations:
        value=copy.deepcopy(wire);change(value)
        for observer in value:observer['bytes']=sum(len(r['frame'].encode('utf8')) for r in observer['requests']+observer['replies'])
        try:check_wire(value,capture)
        except (AssertionError,KeyError):rejected.append(name)
        else:raise AssertionError('NEGATIVE_ACCEPTED: '+name)
    return {'rejected':rejected,'scope':'Offline corrupted evidence, not additional device runs'}
case('eight-corrupted-wire-identity-state-and-clock-records-rejected',negatives)

def historical_failures():
    rows=[('run-631bvxm4','wire-check-before-open-state.py'),('run-9tco1nf5','wire-check-before-clock-publication.py'),('run-528quxfr','wire-check-before-reuse-tag.py')]
    for name,snapshot in rows:
        directory=Path('artifacts/engine-functional/r16-studio-audio-precommit-analysis')/name
        report=read(directory/'result.json');assert report['status']=='FAIL' and not report['cases'] and report['error']
        old_hash=next(h for p,h in report['hashes'].items() if p.replace('\\','/').endswith('/studio_audio_precommit.py'))
        assert digest(directory/snapshot)==old_hash
        for p in [directory/'result.json',directory/snapshot]:bound[str(p)]=digest(p)
    return {'analysisFailuresRetained':3,'reason':'Open initial values and reuse publications were not handled by initial analyzer. Same raw capture retained.'}
case('initial-analysis-failures-and-exact-checker-snapshots-preserved',historical_failures)

base=Path('artifacts/engine-functional/r16-studio-precommit-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'identity':'r16-studio-precommit-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'scope':'Current Studio conservative target deadline evidence; no all-dropout/RSS/device-switch qualification.',
        'qualification':'NOT_RUN','cases':cases,'hashes':bound}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
raise SystemExit(0 if report['status']=='PASS' else 1)
