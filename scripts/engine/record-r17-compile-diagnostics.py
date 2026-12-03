import copy
import difflib
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
bindings = {}

def bind(p, expected=None):
    p = (ROOT / Path(p)).resolve()
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or h == expected, str(p)
    assert str(p) not in bindings or bindings[str(p)] == h
    bindings[str(p)] = h
    return h

def gate(path, count, status='PASS', historical=False):
    path = ROOT / path
    value = read(path); bind(path)
    assert value['status'] == status and len(value['cases']) == count
    assert value['skips'] == [] and value['changedInputs'] == []
    assert all(c['status'] == status for c in value['cases'])
    assert len(value['failures']) == (count if status == 'FAIL' else 0)
    for p, h in value['hashes'].items():
        if p in value.get('sourceSnapshots', {}):
            bind(path.parent / value['sourceSnapshots'][p], h)
        if not historical: bind(p, h)
    for p, h in value.get('artifactHashes', {}).items(): bind(p, h)
    print(json.dumps(dict(auditedGate=str(path), bindings=len(bindings))), flush=True)
    return value

base = ROOT / 'artifacts/engine-functional/r17-compile-diagnostics'
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
baseline_path = 'artifacts/engine-functional/R17/compile-diagnostics/run-ICV8iu/result.json'
current_path = 'artifacts/engine-functional/R17/compile-diagnostics/run-VjiXxZ/result.json'
before = gate(baseline_path, 9, 'FAIL', True)
after = gate(current_path, 9)
actor = 'scripts/engine/check-r17-compile-diagnostics.mjs'
assert before['hashes'][actor] == after['hashes'][actor]
assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
raw = lambda r: read(next(p for p in r['artifactHashes'] if p.endswith('observations.json')))
old_rows, rows = raw(before), raw(after)
profile = read(ROOT / 'docs/testing/R17-COMPILE-DIAGNOSTICS-v1.json')
fixture = read(ROOT / profile['fixture'])
assert {(r['preset'], r['entry']) for r in rows} == {(s['preset'], e) for s in fixture['presets'] for e in profile['entries']}
# Independent UTF-16 counting from the frozen malformed source, in addition to
# the actor's installed TypeScript oracle. Both malformed tokens are semicolons.
expected = []
for line_number, line in enumerate(profile['source'].splitlines(), 1):
    if ' = ;' not in line: continue
    offset = line.index(';', line.index(' = ;'))
    column = len(line[:offset].encode('utf-16-le')) // 2 + 1
    expected.append(dict(path=profile['path'], code='TS1109', message='Expression expected.', severity='error', source='typescript', location=dict(status='AVAILABLE', line=line_number, column=column, endLine=line_number, endColumn=column+1)))
assert len(expected) == 2 and [r['location']['column'] for r in expected] == [52, 23]

def validate(row):
    assert row['status'] == 'PASS' and row['noOutput'] is True and row['sourceRestored'] is True
    assert row['recoveredDiagnostics'] == [] and row['expected'] == expected
    error = row['error']
    assert error['code'] == 'NATIVE_COMPILE_FAILED' and error['message'] == profile['path']
    assert error['details'] == dict(version='native-compile-diagnostics/1', path=profile['path'], diagnosticsStatus='COMPLETE', maxReturnedBytes=1048576, diagnostics=expected)
    assert len(json.dumps(error['details'], ensure_ascii=False, separators=(',', ':')).encode('utf-8')) <= 1048576
    if row['entry'] == 'human-service':
        assert row['failed'] == dict(ok=False, error=error)
    else:
        assert row['failed']['isError'] is True and row['failed']['structuredContent'] == error
        assert json.loads(row['failed']['content'][0]['text']) == error

wire_replies = 0
for old, row in zip(old_rows, rows):
    validate(row)
    assert (old['preset'], old['entry']) == (row['preset'], row['entry'])
    assert old['status'] == 'FAIL' and old['noOutput'] is True and old['sourceRestored'] is True
    assert old['error']['code'] == 'NATIVE_COMPILE_FAILED' and old['error']['details'] == ['Expression expected.'] * 2
    seed = next(s for s in fixture['presets'] if s['preset'] == row['preset'])
    for p, h in seed['sourceHashes'].items(): bind(Path(row['root']) / p, h)
    assert not (Path(row['root']) / 'out').exists()
    assert not (Path(row['root']) / '.aigame/local/builds/development.json').exists()
    if row['entry'] != 'human-service':
        wire = Path(row['root']) / 'wire.jsonl'
        replies = [json.loads(line) for line in wire.read_text(encoding='utf-8').splitlines()]
        assert [r['id'] for r in replies] == [1, 2]
        assert replies[0]['result'] == row['failed']
        assert not replies[1]['result'].get('isError', False) and replies[1]['result']['structuredContent'] == []
        launch = read(str(wire) + '-launch.json')
        assert launch['mode'] == row['entry'] and launch['pid'] > 0
        if row['entry'] == 'packaged-mcp':
            assert Path(launch['launch']['command']).name == 'aigame-mcp.exe'
            assert Path(launch['launch']['env']['AIGAME_STUDIO_NODE_RUNTIME']).name == 'electron.exe'
        else:
            assert Path(launch['launch']['command']).name == 'node.exe'
        wire_replies += len(replies)
assert wire_replies == 12

product = ['studio/compiler/native-module-compiler.ts', 'studio/commands/command-result.ts', 'studio/contracts/native-compile-error.ts']
changes = {}
for p in product:
    snapshot = (ROOT / baseline_path).parent / before['sourceSnapshots'][p] if p in before['sourceSnapshots'] else None
    old = snapshot.read_text(encoding='utf-8') if snapshot else ''
    current = (ROOT / p).read_text(encoding='utf-8')
    assert old != current
    patch = out / (Path(p).name + '.diff')
    patch.write_text(''.join(difflib.unified_diff(old.splitlines(True), current.splitlines(True), fromfile=p+' before', tofile=p)), encoding='utf-8')
    bind(patch)
    changes[p] = dict(before=before['hashes'].get(p), after=bind(p), diff=str(patch), added=snapshot is None)
prior = read(ROOT / profile['baselineDelivery'])
drift = [p for p, h in prior['sources'].items() if (ROOT / p).is_file() and hashlib.sha256((ROOT / p).read_bytes()).hexdigest() != h]
assert sorted(drift) == sorted(product[:2]), drift
prepared_path = 'artifacts/engine-functional/r17-mcp-output-native/prepared-3uKhGX/prepared.json'
prepared = read(ROOT / prepared_path); bind(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): bind(p, h)
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False

contract_path = 'artifacts/engine-functional/R17/compile-diagnostic-contract/run-Xw7KQ2/result.json'
contract = gate(contract_path, 4)
parity_path = 'artifacts/engine-functional/R17/P88-01-typescript-first-use/run-Q7RJLR/result.json'
parity = gate(parity_path, 5)
assert parity['cases'][1]['details']['comparisons'] == 8 and parity['cases'][1]['details']['failures'] == 2
assert parity['cases'][4]['details']['cases'] == 79
adaptation_path = 'artifacts/engine-functional/r17-compile-diagnostics/parity-8IjxnP/adaptation.json'
adaptation = read(ROOT / adaptation_path); bind(adaptation_path)
for pkey, hkey in [('originalActor','originalSha256'),('oldPreparation','oldSha256'),('nextPreparation','nextSha256'),('transformedPath','transformedSha256'),('adapter','adapterSha256')]: bind(adaptation[pkey], adaptation[hkey])
original = (ROOT / adaptation['originalActor']).read_text(encoding='utf-8')
replacement = adaptation['onlyReplacement']
assert original.count(replacement['before']) == 1
assert original.replace(replacement['before'], replacement['after']) == Path(adaptation['transformedPath']).read_text(encoding='utf-8')
assert adaptation['assertionsChanged'] is False
old_preparation, new_preparation = read(ROOT / adaptation['oldPreparation']), read(adaptation['nextPreparation'])
for old, new in zip(old_preparation['changes'], new_preparation['changes']):
    assert {k:v for k,v in old.items() if k!='candidateSha256'} == {k:v for k,v in new.items() if k!='candidateSha256'}
    bind(new['path'], new['candidateSha256']); bind(new['beforeSnapshot'], new['beforeSha256'])

regressions = dict(compilerCache='artifacts/r10-native-compiler-cache-v1/run-GqXT89/result.json', definitionCache='artifacts/r10-native-definition-cache-v1/run-q21oCt/result.json', compilerArchitecture='artifacts/r10-architecture/P65-03/run-vWtfit/result.json', dependencyGuard='artifacts/r10-architecture/P68-01/run-uysHVv/result.json')
for key, path in regressions.items():
    if key.endswith('Cache'):
        result = read(ROOT / path); bind(path); assert result['correctness'] == 'PASS'
        for p, h in result['hashes'].items(): bind(p, h)
    else: gate(path, 3 if key == 'compilerArchitecture' else 4)
assert read(ROOT / regressions['compilerCache'])['cache'] == dict(compilations=7, hits=1, evictions=3, entries=2, chargedBytes=1728)
assert len(read(ROOT / regressions['definitionCache'])['checks']) == 9

controls = []
for name, mutate in [
    ('wrong-error-code', lambda x: x['error'].update(code='OTHER')),
    ('lost-project-path', lambda x: x['error']['details'].update(path='')),
    ('utf8-column-instead-of-utf16', lambda x: x['error']['details']['diagnostics'][0]['location'].update(column=53)),
    ('silent-partial-list', lambda x: x['error']['details']['diagnostics'].pop()),
    ('fabricated-compiler-code', lambda x: x['error']['details']['diagnostics'][0].update(code='TS9999')),
    ('published-on-failure', lambda x: x.update(noOutput=False)),
    ('failed-recovery', lambda x: x.update(recoveredDiagnostics=[{'severity':'error'}])),
]:
    corrupt = copy.deepcopy(rows[0]); mutate(corrupt)
    try: validate(corrupt)
    except AssertionError: controls.append(name)
    else: raise AssertionError('Accepted corrupt evidence: '+name)
bind(__file__); bind(base / 'verification/tsconfig.json'); bind(base / 'verification/audit-interrupted.json')
record = dict(identity='r17-compile-diagnostics-record/1', status='SCOPED_COMPILE_DIAGNOSTIC_REPAIR_VERIFIED', baseline=baseline_path, current=current_path, baselineFailures=9, currentCases=9, locatedCompilerErrors=18, completeMcpReplies=wire_replies, productChanges=changes, preparedDelivery=prepared_path, boundedContract=contract_path, originalSemanticParity=parity_path, parityAdaptation=adaptation_path, originalRegressions=regressions, staticVerification=dict(lint=dict(exitCode=0,toolChunk='f5b1d1'), targetedTypecheck=dict(exitCode=0,toolChunk='de5950')), corruptionControls=controls, bindings=bindings, qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48', scope='Three original presets through human build commandResult, source MCP and private ordinary Rust/Electron MCP: two actual TypeScript errors retain exact codes/messages and one-based UTF-16 spans, publish no build output, restore source and recover diagnostics. Direct compiler legacy errors/emission/cache and original 79 installed SDK checks retain their assertions.', limitations=['Selected CommonJS transpile syntax errors only; not full TypeScript semantic typechecking or all build/replay errors.', 'No actual GUI interaction, worker-session error restoration, performance/memory or full-round qualification.', '1MiB diagnostic details admission is separate from the unchanged full MCP envelope limit; full transport can independently omit details.', 'Old receipts binding compiler or command adapter remain historical and are not silently readmitted.', 'The first parity adapter attempt rejected a prior language-service source change. The final adapter binds that existing baseline source and changes only the preparation path in the original actor, not case assertions.'])
path = out / 'record.json'; path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest(), bindings=len(bindings), controls=len(controls))))
