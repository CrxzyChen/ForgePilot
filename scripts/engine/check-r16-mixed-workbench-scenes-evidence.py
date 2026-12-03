"""Audit ordinary mixed-scene raw evidence; device sound/performance remain separate."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base = Path('artifacts/engine-functional/r16-mixed-workbench-scenes-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
cases, samples, inputs = [], [], [Path(__file__), Path('docs/testing/R16-MIXED-WORKBENCH-SCENES.json')]
def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))
def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def case(name, run):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': run()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})
def identity(row):
    return row['pid'], row['birthFileTime100ns']
def verify_hashes(receipt, snapshots=None):
    assert not receipt['changedInputs']
    for path, expected in (receipt['hashes'] | receipt['artifactHashes']).items():
        target = (snapshots or {}).get(path, path)
        assert sha(target) == expected, path
def audio_fold(events, closed=False):
    live, started, stopped, contexts = set(), set(), set(), set()
    last = -1
    for e in events:
        assert e['at'] >= last
        last = e['at']
        context = e['context']
        if e['op'] == 'context':
            assert context not in contexts
            contexts.add(context)
        elif e['op'] == 'close':
            assert not any(c == context for c, _ in live)
            contexts.remove(context)
        elif e['op'] == 'start':
            key = context, e['source']
            assert context in contexts and key not in started
            live.add(key)
            started.add(key)
        elif e['op'] == 'stop':
            key = context, e['source']
            assert key in live and key not in stopped
            live.remove(key)
            stopped.add(key)
        else:
            raise AssertionError('unknown audio event')
    if closed:
        assert not contexts and not live and started == stopped
    return live, started, stopped

def journey(path):
    receipt = read(path)
    assert receipt['status'] == 'PASS'
    verify_hashes(receipt)
    for required in ['scripts/engine/prepare-r16-mixed-scene-fixture.ts', 'scripts/engine/owned-process-observer-source.ts',
                     'scripts/engine/owned-process-tree.py', 'scripts/fixtures/model-png.ts', 'docs/testing/R16-MIXED-WORKBENCH-SCENES.json']:
        assert required in receipt['hashes'], 'Missing evidence dependency: '+required
    build_path = receipt['cases'][0]['details'].get('buildReceipt', 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')
    assert build_path in receipt['hashes']
    build = read(build_path)
    for dependency, expected in (build['hashes'] | build['artifactHashes']).items():
        assert receipt['hashes'].get(dependency) == expected, 'Unbound reused build dependency: '+dependency
    inputs.append(path)
    root = Path(receipt['cases'][0]['details']['receipt']).parent
    result, transitions, audio = (read(root/n) for n in ['workbench-result.json', 'transitions.json', 'audio-retirement.json'])
    assert result['status'] == 'PASS' and len(result['cases']) == 11
    assert all(c['status'] == 'PASS' for c in result['cases']) and not result['errors']
    by_id = {c['id']: c for c in result['cases']}
    assert len(by_id) == 11 and len(transitions) == 4
    initial = result['cases'][0]['initial']
    dpi = initial['dpi']
    assert dpi in [1, 1.5, 2] and initial['viewport'] == [1280, 720] and initial['nodes'] == 24
    main = read(root/'project/scripts/runtime.json')
    assert main['version'] == 'game-project/10' and main['audio']['version'] == 'native-scene-audio/2'
    assert len(read(root/'project/audio/voices.json')['voices']) == 32
    for name in ['main', 'next']:
        document = read(root/f'project/ui/{name}.ui.json')
        assert len([n for n in document['nodes'] if n['id'].startswith('row-')]) == 200
    token_set = set()
    for index, t in enumerate(transitions):
        assert t['previous']['token'] != t['current']['token']
        token_set.update([t['previous']['token'], t['current']['token']])
        assert (t['before']['runtime']['sessionId'], t['before']['runtime']['generation']) != (t['after']['runtime']['sessionId'], t['after']['runtime']['generation'])
        assert t['before']['focus'] == 'row-000' and t['after']['focus'] is None
        assert not t['after']['uiErrors'] and t['after']['fonts'] == 1 and t['after']['dpi'] == dpi
        for n in ['stale', 'oldInput']:
            assert not t[n]['ok'] and t[n]['error']['code'] == 'NATIVE_UI_SESSION_STALE'
        before, after = t['audioBefore'], t['audioAfter']
        old_live, _, _ = audio_fold(before['events'])
        new_live, _, _ = audio_fold(after['events'])
        assert len(old_live) == len(new_live) == 32 and old_live.isdisjoint(new_live)
        assert after['events'][:len(before['events'])] == before['events']
        delta = after['events'][len(before['events']):]
        stops = [e for e in delta if e['op'] == 'stop']
        starts = [e for e in delta if e['op'] == 'start']
        assert {(e['context'], e['source']) for e in stops} == old_live
        assert {(e['context'], e['source']) for e in starts} == new_live
        assert max(delta.index(e) for e in stops) < min(delta.index(e) for e in starts)
        assert before['liveCursors'] == after['liveCursors'] == 32
        assert after['decodes'] == before['decodes']+4
        for name, should_persist in [('game-runtime.exe', True), ('ui-runtime-v2.exe', False)]:
            a = [identity(p) for p in t['treeBefore']['processes'] if p['name'] == name]
            b = [identity(p) for p in t['treeAfter']['processes'] if p['name'] == name]
            assert len(a) == len(b) == 1 and ((a == b) == should_persist)
        if index < 3:
            key = ['old-captured-pointer-release-does-not-reach-new-scene', 'old-held-enter-release-does-not-reach-new-scene', 'old-held-space-release-does-not-reach-new-scene'][index]
            released = by_id[key]['state']
            assert released['text'] == t['after']['text'] and released['game'] == t['after']['game']
    assert len(token_set) == 5
    assert by_id['new-owner-Tab-ShiftTab-Enter-activates-once']['state']['text'] == '新场触发2'
    _, started, stopped = audio_fold(audio['events'], closed=True)
    assert len(started) == len(stopped) == audio['starts'] == audio['stops'] == 192
    assert audio['decodes'] == 20 and not audio['contexts'] and audio['liveCursors'] == 0
    trees = read(root/'final-process-trees.json')
    assert len([p for p in trees['live']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']]) == 2
    assert not [p for p in trees['closed']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']]
    observations = read(root/'process-observations.json')
    assert len(observations) == 11
    parents = set()
    for o in observations:
        assert 1 <= len(o['attempts']) <= 3
        assert all(a['error'] for a in o['attempts'][:-1]) and not o['attempts'][-1]['error']
        tree = json.loads(o['attempts'][-1]['stdout'])
        assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        parents.add((tree['rootPid'], tree['rootBirth']))
    assert len(parents) == 1
    # Declared neutral layout: menu at40,40; image child16,548 to40,572.
    docs = read(root/'project/ui/main.ui.json')['nodes']
    menu, icon = ([n for n in docs if n['id'] == key][0] for key in ['menu', 'image'])
    assert menu['offsets'][:2] == [40, 40] and icon['offsets'] == [16, 548, 40, 572]
    four = [(255, 0, 0, 255), (0, 255, 0, 255), (0, 0, 255, 255), (255, 255, 255, 255)]
    for name in ['initial', 'pointer-main-to-next', 'enter-next-to-main', 'space-main-to-next', 'return-main', 'final']:
        with Image.open(root/(name+'.png')) as im:
            assert im.size == (1280*dpi, 720*dpi)
            rgba = im.convert('RGBA')
            actual = [rgba.getpixel((round((56+x)*dpi), round((588+y)*dpi))) for x, y in [(6,6), (18,6), (6,18), (18,18)]]
            expected = [(255,0,255,255)]*4 if name in ['pointer-main-to-next', 'space-main-to-next'] else four
            assert all(max(abs(a-b) for a,b in zip(p,q)) <= 2 for p,q in zip(actual,expected)), name
    sample = {'dpi': dpi, 'root': str(root), 'cases': 11, 'transitions': 4, 'audioStarts': len(started), 'audioStops': len(stopped), 'observations': len(observations), 'parent': list(parents)[0]}
    samples.append(sample)
    return sample

for path in map(Path, sys.argv[1:]):
    case(str(path), lambda path=path: journey(path))
def matrix():
    assert sorted(s['dpi'] for s in samples) == [1,1.5,2]
    assert len({tuple(s['parent']) for s in samples}) == 3
    return {'independentParents': 3, 'transitions': 12}
case('complete-three-DPR-independent-parent-matrix', matrix)
def original_failure():
    path = Path('artifacts/engine-functional/R16/mixed-workbench-scenes-dpi-1/run-SPRD2C/result.json')
    root = Path('artifacts/engine-functional/r16-mixed-workbench-scenes/run-CXrNox')
    receipt = read(path)
    mappings = {'scripts/engine/check-r16-mixed-workbench-scenes.ts': root/'runner-before-owner-boundary.ts', 'docs/testing/R16-MIXED-WORKBENCH-SCENES.json': root/'contract-before-owner-boundary.json'}
    verify_hashes(receipt, mappings)
    assert receipt['status'] == 'FAIL' and len(receipt['failures']) == 1
    assert 'strictly unequal' in read(root/'workbench-result.json')['failure']
    inputs.extend([path, *mappings.values()])
    return {'failedCases': 1, 'reason': 'Measurement wrongly required device recreation for scene replacement; snapshots retained.'}
case('original-owner-boundary-failure-and-source-preserved', original_failure)
if samples:
    original = read(Path(samples[0]['root'])/'audio-retirement.json')['events']
    for mutation in ['duplicate-start', 'missing-stop', 'close-with-live-source']:
        def negative(mutation=mutation):
            events = deepcopy(original)
            if mutation == 'duplicate-start':
                i = next(i for i,e in enumerate(events) if e['op']=='start')
                events.insert(i+1,deepcopy(events[i]))
            elif mutation == 'missing-stop':
                events.pop(next(i for i,e in enumerate(events) if e['op']=='stop'))
            else:
                i = next(i for i,e in enumerate(events) if e['op']=='start')
                events.insert(i+1, {'op':'close','context':events[i]['context'],'at':events[i]['at']})
            try:
                audio_fold(events, closed=True)
            except (AssertionError, KeyError):
                return {'corruptionRejected': mutation, 'scope': 'offline auditor negative only'}
            raise AssertionError('Corruption accepted')
        case(mutation, negative)
report = {'identity':'r16-mixed-workbench-scenes-evidence/1', 'status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
          'qualification':'NOT_RUN', 'scope':'Current mixed Workbench scene/input/audio-control ownership only; endpoint, full UI matrix, performance and30cycles remain separate.',
          'cases':cases,'samples':samples,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
