"""Audit PCM scan ownership, immutable baseline, and unchanged lifecycle budgets."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-pcm-scan'))
bindings={};cases=[]


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or sha == expected, str(path)
    bindings[str(path)] = sha
    return path

def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))

def gate(path, count, historical=False, isolated=False):
    g = read(path)
    assert len(g['cases']) == count and g['changedInputs'] == g['skips'] == []
    assert g['failures'] == [c for c in g['cases'] if c['status'] == 'FAIL']
    for source, sha in g['hashes'].items():
        actual = Path(path).parent / g['sourceSnapshots'][source] if historical else source
        if isolated and Path(source).as_posix().endswith('studio/electron/renderer/native-audio-output-v2.ts'):
            spec=read('docs/testing/R16-PCM-SCAN.json')
            assert sha==spec['sha256']
            bind(spec['source'],sha)
            bind(source,hashlib.sha256((ROOT/'artifacts/engine-functional/r16-pcm-scan/candidate-output.ts').read_bytes()).hexdigest())
        else:
            bind(actual, sha)
    for source, sha in g['artifactHashes'].items():
        bind(source, sha)
    return g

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


def scan():
    spec=read('docs/testing/R16-PCM-SCAN.json');bind(spec['source'],spec['sha256'])
    before=gate('artifacts/engine-functional/R16/pcm-scan-baseline/run-xjJ36i/result.json',1,True)
    after=gate('artifacts/engine-functional/R16/pcm-scan-candidate/run-TqvtRw/result.json',1,isolated=True)
    assert before['status']==after['status']=='PASS'
    estimates=[]
    for g in [before,after]:
        detail=g['cases'][0]['details'];raw=read(detail['receipt']);profile=read(detail['profile'])
        sums={}
        def walk(node):
            name=node['callFrame']['functionName'] or '(anonymous)'
            sums[name]=sums.get(name,0)+node['selfSize']
            for child in node.get('children',[]):walk(child)
        walk(profile['profile']['head'])
        estimate=sum(v for k,v in sums.items() if 'pump' in k or 'validateFinitePcmChunk' in k)
        assert estimate==detail['estimatedPcmScanBytes']
        assert raw['status']=='PASS' and raw['forcedGc']==False
        assert raw['work']['totalSamples']==2304000
        assert raw['work']['totalStarts']==raw['work']['totalStops']==192
        assert raw['work']['loads']==raw['work']['decodes']==24
        estimates.append(estimate)
    assert estimates[0]>0 and estimates[1]<=estimates[0]*0.25
    candidate=bind('artifacts/engine-functional/r16-pcm-scan/candidate-output.ts')
    product=bind('studio/electron/renderer/native-audio-output-v2.ts',bindings[str(candidate)])
    original=Path(spec['source']).read_text(encoding='utf8')
    new=product.read_text(encoding='utf8')
    helper="""function validateFinitePcmChunk(samples: Float32Array, start: number, end: number) {
  for (let i = start; i < end; i++)
    if (!Number.isFinite(samples[i]))
      throw Error('NATIVE_AUDIO_NONFINITE_PCM');
}

"""
    replacement='              validateFinitePcmChunk(samples, offset, Math.min(samples.length, offset + 65536));'
    old="""              for (
                let i = offset;
                i < Math.min(samples.length, offset + 65536);
                i++
              )
                if (!Number.isFinite(samples[i]))
                  throw Error('NATIVE_AUDIO_NONFINITE_PCM');"""
    assert new.count(helper)==new.count(replacement)==1
    assert new.replace(helper,'').replace(replacement,old)==original
    return dict(estimatedBytes=estimates,ratio=estimates[1]/estimates[0],samples=2304000,
                nativePcmAdmissions=24,voicePairs=192,productMatchesIsolatedCandidate=True,
                scope='Single isolated Chromium allocation comparison; not retained bytes, RSS, endpoint or overall qualification.')

def semantics():
    reports=[]
    for path,count in [('artifacts/engine-functional/R16/pcm-scan-semantics/run-3Hxd1k/result.json',3),
                       ('artifacts/engine-functional/R16/audio2-output/run-KHofNO/result.json',11),
                       ('artifacts/engine-functional/R16/audio2-live-loop-reuse/run-YkI7oo/result.json',4)]:
        g=gate(path,count);assert g['status']=='PASS'
        reports.append(dict(path=path,cases=[c['id'] for c in g['cases']]))
    return dict(reports=reports,scope='Original output and real runtime cases; exact finite/12nonfinite/cancel behavior; no audible or RSS qualification.')

actions=[('isolated-native-pcm-allocation-and-exact-source-change',scan),('original-audio-and-boundary-regressions',semantics)]
if len(sys.argv)>1:actions.append(('current-six-cycle-original-budgets',lambda:lifecycle(sys.argv[1],6)))
if len(sys.argv)>2:actions.append(('current-thirty-cycle-original-budgets',lambda:lifecycle(sys.argv[2],30)))
for name,action in actions:
    try:cases.append(dict(id=name,status='PASS',details=action()))
    except Exception as error:cases.append(dict(id=name,status='FAIL',error=str(error),traceback=traceback.format_exc()))
bind(Path(__file__).resolve())
result=dict(identity='r16-pcm-scan-evidence/1',status='PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',cases=cases,bindings=bindings,qualification='NOT_RUN')
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(status=result['status'],cases=[dict(id=c['id'],status=c['status'],error=c.get('error')) for c in cases]),ensure_ascii=False))
print(OUT/'result.json')
sys.exit(0 if result['status']=='PASS' else 1)
