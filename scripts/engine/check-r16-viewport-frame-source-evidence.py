"""Bind click reuse to current product behavior and preserve lifecycle budgets."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT/'artifacts/engine-functional/r16-viewport-frame-source'))
bindings = {}
cases = []


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or sha == expected, str(path)
    bindings[str(path)] = sha
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def gate(path, count, historical=False):
    g = read(path)
    assert len(g['cases']) == count and g['changedInputs'] == g['skips'] == []
    assert g['failures'] == [c for c in g['cases'] if c['status'] == 'FAIL']
    for source, sha in g['hashes'].items():
        actual = Path(path).parent / g['sourceSnapshots'][source] if historical else source
        bind(actual, sha)
    for source, sha in g['artifactHashes'].items():
        bind(source, sha)
    return g


def component():
    before = gate('artifacts/engine-functional/R16/viewport-frame-source/run-iKXcth/result.json', 2, True)
    after = gate('artifacts/engine-functional/R16/viewport-frame-source/run-6TlWEq/result.json', 2)
    assert before['status'] == 'FAIL' and after['status'] == 'PASS'
    assert before['cases'][0]['status'] == 'PASS' and '1199 !== 0' in before['cases'][1]['error']
    for path in ['scripts/engine/check-r16-viewport-frame-source.ts', 'scripts/engine/r16-viewport-frame-source-probe.tsx']:
        assert before['hashes'][path] == after['hashes'][path]
    a,b = [g['cases'][0]['details'] for g in [before,after]]
    assert a['probe']['repeatedContentRenders'] == 1199 and b['probe']['repeatedContentRenders'] == 0
    for key in ['inputs','picks','snapshots','presentedTicks','refreshes','dpi','pixel','sameCallbackAcrossSnapshots','decoders']:
        assert a['probe'][key] == b['probe'][key], key
    assert a['probe']['presentedTicks'] == 600
    assert a['retirement'] == b['retirement'] == {'retired':8,'staleDraws':0}
    images=[]
    for row in [a,b]:
        directory=Path(row['receipt']).parent
        manifest=read(directory/'counter-manifest.json')
        source=bind(manifest['original'],manifest['originalSha256']).read_text(encoding='utf-8')
        assert source.count(manifest['marker']) == 1 and manifest['productChange'] is False
        instrumented=bind(directory/'viewport-observer-source.tsx').read_text(encoding='utf-8')
        assert instrumented == source.replace(manifest['marker'],manifest['counter']+manifest['marker'])
        with Image.open(bind(directory/'viewport.png')) as image:
            images.append((image.size,image.convert('RGBA').tobytes()))
    assert images[0] == images[1]
    spec=read('docs/testing/R16-VIEWPORT-FRAME-SOURCE.json')
    old=bind(spec['source'],spec['sha256']).read_text(encoding='utf-8')
    current=bind('studio/electron/renderer/EngineViewport.tsx').read_text(encoding='utf-8')
    start='      const pending = snapshot.payload.drawables'
    end='    let pendingDraw: number | undefined;'
    assert old[old.index(start):old.index(end)] == current[current.index(start):current.index(end)]
    marker='  // A Tick changes the parent receiver'
    assert old[old.index(marker):].removesuffix('}\n') == current[current.index(marker):].removesuffix('});\n')
    unit=gate('artifacts/engine-functional/R16/viewport-frame-source-unit/run-96vWjt/result.json',3)
    assert unit['status']=='PASS'
    callback_before=gate('artifacts/engine-functional/R16/viewport-callback-owners/run-T0HJOY/result.json',1,True)
    callback_after=gate('artifacts/engine-functional/R16/viewport-callback-owners/run-5U5Duy/result.json',1)
    assert callback_before['status']=='FAIL' and 'Promise return preserved' in callback_before['cases'][0]['error']
    assert callback_after['status']=='PASS' and callback_after['cases'][0]['details']['events']==102
    assert callback_after['cases'][0]['details']['ownerChanges']==5
    assert callback_before['hashes']['scripts/engine/check-r16-viewport-callback-owners.ts']==callback_after['hashes']['scripts/engine/check-r16-viewport-callback-owners.ts']
    return {'ticks':600,'contentRendersBefore':1199,'contentRendersAfter':0,'allTicksPresented':True,
            'fullPixelsEqual':True,'drawingAndInputBodyUnchanged':True,'unitCases':3,'callbackOwners':callback_after['cases'][0]['details'],
            'scope':'Frozen immutable content only; mutable content re-renders conservatively. Not RSS qualification.'}

def workbench():
    g=gate('artifacts/engine-functional/R16/ui2-workbench-dpi-2/run-KQEkGg/result.json',1)
    raw=read(g['cases'][0]['details']['receipt'])
    assert g['status']==raw['status']=='PASS' and len(raw['cases'])==4 and raw['errors']==[]
    assert all(c['status']=='PASS' for c in raw['cases']) and raw['cases'][0]['initial']['dpi']==2
    return {'dpi':2,'cases':[c['id'] for c in raw['cases']]}

def three_d():
    old=gate('artifacts/engine-functional/R15/frame-source-3d-baseline/run-vNhv5z/result.json',2,True)
    after=gate(sys.argv[1],2)
    assert old['status']=='FAIL' and '6 !== 18' in old['cases'][1]['error']
    assert after['status']=='PASS' and after['cases'][0]['status']=='PASS'
    reports=after['cases'][1]['details']['reports']
    assert len(reports)==2
    for r in reports:
        assert r['statusOnlyUpdates']==12 and r['currentRedundantPresentations']==0
        assert r['wholeImageBefore']==r['wholeImageAfter']
        assert r['clonedPayloadPresented'] and r['realDeviceRestored'] and r['trackedAfterClose']==0
    # Keep the original assertion block byte-for-byte; only input freeze/source binding differs.
    original=bind('scripts/engine/check-r15-studio-viewport-reuse-identity.ts').read_text(encoding='utf-8')
    derived=bind('artifacts/engine-functional/r16-viewport-frame-source/immutable-3d-check.ts').read_text(encoding='utf-8')
    marker=" {id:'two-context-twelve-sequence-updates"
    assert original[original.index(marker):original.index('\n],')] == derived[derived.index(marker):derived.index('\n],')]
    return {'originalMutableFixture':'FAIL before and initial candidate; preserved and not accepted',
            'immutablePayloadFixture':'PASS on both real contexts with original assertions',
            'scope':'Deep freeze is explicit fixture admission, not a replacement of the original mutable-input gate.',
            'reports':reports,'originalAsyncOverlap':after['cases'][0]['details']}

def lifecycle(path, count):
    g = gate(path, 2)
    assert g['cases'][0]['status'] == 'PASS'
    folder = Path(g['cases'][0]['details']['receipt']).parent
    rows = read(folder/'cycles.json')
    budget = read(folder/'cycle-budgets.json')
    assert len(rows) == count and budget['postCycleGrowthBudgetMiB'] == 32 and budget['closeBudgetMs'] == 2000
    growth = []
    warm = rows[0]['afterCloseTree']
    for i, row in enumerate(rows):
        assert row['cycle'] == i and row['completedFrames'] == len(row['frames']) == 120
        assert len({f['captureSha256'] for f in row['frames']}) == 120
        assert row['committedTicks'] == row['lastTick'] - row['firstTick'] >= 120
        assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == (i+1)*32
        assert row['audioClosed']['contexts'] == [] and row['audioClosed']['liveCursors'] == 0
        tree = row['afterCloseTree']
        assert tree['status'] == 'MEASURED' and (tree['rootPid'], tree['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        growth.append((tree['rssBytes'] - warm['rssBytes'])/1048576)
        assert budget['measurements'][i]['growthMiB'] == growth[-1]
        assert budget['measurements'][i]['closeMs'] == row['closeMs']
    passed = max(growth) <= 32 and max(r['closeMs'] for r in rows) <= 2000
    assert (g['status'] == 'PASS') == passed
    # OS RSS owns totals; Electron metrics supply only a birth-checked role label.
    def roles(row):
        labels = {p['pid']: p for p in row['afterClose']}
        totals = {}
        for process in row['afterCloseTree']['processes']:
            label = labels.get(process['pid'])
            if label:
                unix_ms = int(process['birthFileTime100ns']) / 10000 - 11644473600000
                assert abs(unix_ms - label['creationTime']) < 2
                role = label['type'] + (':' + label['serviceName'] if label.get('serviceName') else '')
            else:
                role = 'unmapped:' + process['name']
            totals[role] = totals.get(role, 0) + process['rssBytes']
        assert sum(totals.values()) == row['afterCloseTree']['rssBytes']
        return totals
    initial_roles = roles(rows[0])
    stages = []
    for index in dict.fromkeys([0, growth.index(max(growth)), len(rows)-1]):
        current = roles(rows[index])
        delta = {key: (current.get(key, 0)-initial_roles.get(key, 0))/1048576
                 for key in sorted(current.keys() | initial_roles.keys())}
        assert abs(sum(delta.values()) - growth[index]) < 1e-9
        stages.append({'cycle': index+1, 'dpi': rows[index]['dpi'], 'growthMiB': growth[index],
                       'roleGrowthMiB': delta, 'mainHeap': rows[index]['afterCloseMain']})
    return {'receipt': path, 'status': g['status'], 'cycles': count, 'frames': count*120,
            'ticks': sum(r['committedTicks'] for r in rows), 'audioPairs': count*32,
            'growthMiB': growth, 'maxGrowthMiB': max(growth), 'maxCloseMs': max(r['closeMs'] for r in rows),
            'firstOverBudgetCycle': next((i+1 for i, v in enumerate(growth) if v > 32), None),
            'processRoleStages': stages,
            'attributionScope': 'Birth-checked process-role attribution only; V8 heap fields are not additive RSS or allocator causality.'}


actions=[('actual-component-counter-and-pixels',component),('full-workbench-200',workbench),('original-3d-scope-and-immutable-admission',three_d)]
if len(sys.argv)>2:actions.append(('current-six-cycle-original-budgets',lambda:lifecycle(sys.argv[2],6)))
if len(sys.argv)>3:actions.append(('current-thirty-cycle-original-budgets',lambda:lifecycle(sys.argv[3],30)))
for name, action in actions:
    try: cases.append({'id':name,'status':'PASS','details':action()})
    except Exception as error:cases.append({'id':name,'status':'FAIL','error':str(error),'traceback':traceback.format_exc()})
bind(Path(__file__).resolve())
result={'identity':'r16-viewport-frame-source-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'bindings':bindings,'qualification':'NOT_RUN'}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:result[k] for k in ['status','cases']},ensure_ascii=False))
print(OUT/'result.json')
sys.exit(0 if result['status']=='PASS' else 1)
