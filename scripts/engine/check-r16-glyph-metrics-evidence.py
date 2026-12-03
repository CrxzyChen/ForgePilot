"""Bind click reuse to current product behavior and preserve lifecycle budgets."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT/'artifacts/engine-functional/r16-glyph-metrics'))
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


def metrics():
    before=gate('artifacts/engine-functional/R16/glyph-metrics/run-g8iAXu/result.json',3,True)
    after=gate('artifacts/engine-functional/R16/glyph-metrics/run-OKPEEn/result.json',3)
    assert before['status']=='FAIL' and len(before['failures'])==2 and before['cases'][0]['status']=='PASS'
    assert after['status']=='PASS'
    for p in ['scripts/engine/check-r16-glyph-metrics.ts','scripts/engine/r16-glyph-metrics-probe.ts']:
        assert before['hashes'][p]==after['hashes'][p]
    a,b=[g['cases'][0]['details'] for g in [before,after]]
    assert a['repeatedMeasures']==3000 and a['changingMeasures']==2290
    assert b['repeatedMeasures']==b['changingMeasures']==0 and a['comparisons']==b['comparisons']==18
    for aa,bb in zip(a['pictures'],b['pictures']):
        assert aa['dpi']==bb['dpi']
        pixels=[]
        for p in [aa['original'],aa['candidate'],bb['original'],bb['candidate']]:
            with Image.open(bind(p)) as image:pixels.append((image.size,image.convert('RGBA').tobytes()))
        assert all(v==pixels[0] for v in pixels)
    assert b['pressure']['metricPairs']==512 and b['pressure']['metricContexts']==1
    assert b['recentMeasures']==0 and b['evictedMeasures']==1
    assert b['closed']['metricPairs']==b['closed']['metricContexts']==b['closed']['measurementPixels']==0
    spec=read('docs/testing/R16-GLYPH-METRICS.json');bind(spec['source'],spec['sha256'])
    return {'repeatedLayouts':600,'changingLayouts':600,'beforeMeasures':[3000,2290],'afterMeasures':[0,0],
            'exactMetricComparisons':18,'exactFullPixelsDpi':[1,1.5,2],'pairBound':512,'postClosePairs':0,
            'scope':'Actual pinned Chromium font metrics and pixels; no RSS inference.'}

def integration():
    paint=gate('artifacts/engine-functional/R16/ui2-studio-paint-dpi-1.5/run-npFZhO/result.json',1)
    workbench=gate('artifacts/engine-functional/R16/ui2-workbench-dpi-2/run-QB0t4l/result.json',1)
    reports=[]
    for g,count in [(paint,7),(workbench,4)]:
        raw=read(g['cases'][0]['details']['receipt'])
        assert g['status']==raw['status']=='PASS' and len(raw['cases'])==count
        assert all(c['status']=='PASS' for c in raw['cases'])
        reports.append({'receipt':g['cases'][0]['details']['receipt'],'cases':[c['id'] for c in raw['cases']]})
    pressure=read(paint['cases'][0]['details']['receipt'])['cases'][4]['pressure']
    assert pressure['maximum']==2048 and pressure['warm']==pressure['repeated']==3071
    assert pressure['capacity']=='NATIVE_UI_GLYPH_CAPACITY'
    assert pressure['closed']['entries']==pressure['closed']['leases']==pressure['closed']['metricPairs']==0
    # Reconstruct the preserved original driver; no original assertion changed.
    source=bind('scripts/engine/check-r16-ui2-studio-paint.ts').read_text(encoding='utf-8')
    source=source.replace("    // The UI crate and binary still match the original fixture. Workspace\n    // membership/lock changes are bound to the current verified Rust regression.\n    assert.equal(hashFile(path),\n      path === 'Cargo.toml' || path === 'Cargo.lock' ? rust.hashes[path] : hash,\n      path);",'    assert.equal(hashFile(path), hash, path);')
    source=source.replace("  'Cargo.toml',\n  'Cargo.lock',\n",'')
    source=source.replace('dispatchNativeUiResource,dispatchNativeUiFontVerification','dispatchNativeUiResource')
    source=source.replace("bind(IPC_CHANNELS.workspaceNativeUiFontVerification,(project,token,id)=>dispatchNativeUiFontVerification(registry,root,project,token,id,()=>true));\n",'')
    source=source.replace("['ui2-game.png', 'ui2-document.png', 'failed-state.json']","['ui2-game.png', 'ui2-document.png']")
    original=bind('artifacts/engine-functional/r16-glyph-metrics/original-studio-paint-driver.ts').read_text(encoding='utf-8')
    assert source==original,'Only verified workspace binding and missing ordinary fixture port may change'
    failed=read('artifacts/engine-functional/R16/ui2-studio-paint-dpi-1.5/run-93iuAK/result.json')
    bind('artifacts/engine-functional/r16-glyph-metrics/paint-driver-before-font-verification.ts',failed['hashes']['scripts/engine/check-r16-ui2-studio-paint.ts'])
    state=read('artifacts/engine-functional/r16-ui2-studio-paint/run-naAuyJ/failed-state.json')
    assert 'No handler registered' in state['errors'][0]
    guard=read('artifacts/r10-architecture/P68-01/run-8pnj8r/result.json')
    assert guard['status']=='PASS' and len(guard['cases'])==4
    return {'reports':reports,'originalAssertionsPreserved':True,'pressureGlyphs':3072,
            'oldFixtureMissingFontVerification':'FAIL preserved, ordinary production handler wired',
            'dependencyGuard':'PASS4/4','scope':'Functional/ownership evidence, not physical DPI or performance qualification.'}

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


actions=[('frozen-native-metric-work-and-exact-pixels',metrics),('original-paint-pressure-and-workbench',integration)]
if len(sys.argv)>1:actions.append(('current-six-cycle-original-budgets',lambda:lifecycle(sys.argv[1],6)))
if len(sys.argv)>2:actions.append(('current-thirty-cycle-original-budgets',lambda:lifecycle(sys.argv[2],30)))
for name,action in actions:
    try:cases.append({'id':name,'status':'PASS','details':action()})
    except Exception as error:cases.append({'id':name,'status':'FAIL','error':str(error),'traceback':traceback.format_exc()})
bind(Path(__file__).resolve())
result={'identity':'r16-glyph-metrics-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'bindings':bindings,'qualification':'NOT_RUN'}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:result[k] for k in ['status','cases']},ensure_ascii=False));print(OUT/'result.json')
sys.exit(0 if result['status']=='PASS' else 1)
