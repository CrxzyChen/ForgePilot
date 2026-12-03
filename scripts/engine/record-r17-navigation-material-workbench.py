"""Check saved human transactions against actual MCP previews and native admission."""
import copy
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}
def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def bind(path, expected=None):
    path = Path(path)
    if not path.is_absolute(): path = ROOT / path
    key = str(path)
    if key not in hashes: hashes[key] = digest(path)
    if expected is not None: assert hashes[key] == expected, key
    return path
def read(path): return json.loads(bind(path).read_text(encoding='utf-8-sig'))

base = ROOT / 'artifacts/engine-functional/r17-navigation-material-workbench'
snapshots = read(base / 'frozen-before-repair/sources.json')
for item in snapshots.values(): bind(item['snapshot'], item['sha256'])
def gate(path, count, passed, historical=False):
    data = read(path)
    assert len(data['cases']) == count and not data['skips'] and not data['changedInputs']
    assert sum(c['status'] == 'PASS' for c in data['cases']) == passed
    assert data['status'] == ('PASS' if passed == count else 'FAIL')
    for name, value in data['hashes'].items():
        normalized = name.replace('\\', '/')
        if normalized.startswith(ROOT.as_posix() + '/'):
            normalized = normalized[len(ROOT.as_posix()) + 1:]
        prior = snapshots.get(normalized) if historical else None
        bind(prior['snapshot'] if prior else name, value)
    for name, value in data['artifactHashes'].items(): bind(name, value)
    return data

old_path = 'artifacts/engine-functional/R17/navigation-material-workbench/run-HudkLL/result.json'
typed_path = 'artifacts/engine-functional/R17/navigation-material-workbench-v2/run-LuHF1R/result.json'
gui_path = 'artifacts/engine-functional/R17/navigation-material-workbench-v3/run-8gYlyJ/result.json'
mcp_old_path = 'artifacts/engine-functional/R17/navigation-material-mcp/run-VVowo4/result.json'
mcp_path = 'artifacts/engine-functional/R17/navigation-material-mcp-v2/run-uBAkH6/result.json'
runtime_path = 'artifacts/engine-functional/R17/navigation-material-runtime/run-lVGB5o/result.json'
route_path = 'artifacts/engine-functional/R17/source-document-routing/run-F9CJ9T/result.json'
gate(old_path, 3, 0, historical=True)
gate(typed_path, 3, 1)
gui = gate(gui_path, 3, 3)
gate(mcp_old_path, 3, 0)
gate(mcp_path, 3, 3)
gate(runtime_path, 3, 3)
gate(route_path, 17, 17)
guard_path = 'artifacts/r10-architecture/P68-01/run-MzDcwZ/result.json'
guard = read(guard_path)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
for name, value in guard['hashes'].items(): bind(name, value)
prepared_path = base / 'prepared-GMk3Z6/prepared.json'
prepared = read(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for group in ['sources', 'hashes', 'copied']:
    for name, value in prepared[group].items(): bind(name, value)
observations = read(next(p for p in gui['artifactHashes'] if p.endswith('observations.json')))
def paint(scene, two):
    obj = next(o for o in scene['objects'] if o['id'] == 'fixture:paint')
    return next(c for c in obj['components'] if c['id'] == ('fixture:shape' if two else 'fixture:material'))['data']
transactions = 0
previews = 0
for row in observations:
    two = row['id'] == '2d'
    assert row['status'] == 'PASS' and row['reopened']
    assert row['applicationExit'] == {'code': 0, 'signal': None}
    assert row['finalRuntime']['status'] == 'stopped' and row['finalRuntime']['tick'] == 0
    root = Path(row['root'])
    entries = read(root / '.aigame/local/workspace-history.json')['entries']
    assert len(entries) == (2 if two else 3)
    assert len({e['id'] for e in entries}) == len(entries)
    for index, entry in enumerate(entries):
        assert len(entry['before']) == len(entry['after']) == 1
        before = json.loads(entry['before'][0]['content'])
        after = json.loads(entry['after'][0]['content'])
        expected = copy.deepcopy(before)
        if index < 2:
            assert entry['label'] == 'scene.component.update'
            assert entry['before'][0]['path'] == entry['after'][0]['path'] == 'scenes/main.game.json'
            if index == 0: paint(expected, two)['color'] = '#336699'
            elif two: paint(expected, two)['size']['x'] = 10
            else: paint(expected, two)['roughness'] = 0.4
        else:
            assert entry['label'] == '保存 assets/navigation/neutral.nav.json'
            assert entry['before'][0]['path'] == entry['after'][0]['path'] == 'assets/navigation/neutral.nav.json'
            expected['agents'][0]['speed'] = 2
        assert after == expected
        transactions += 1
    if two:
        layout = row['errorLayout']
        assert layout['role'] == 'alert' and layout['dismissVisible']
        assert 0 <= layout['left'] < layout['right'] <= layout['viewportWidth'] == 960
        assert layout['bottom'] <= layout['viewportHeight'] == 640
        assert 'NATIVE_AUTHORING_SELECTION_INVALID' in layout['message']
        assert row['navigation']['selectionRejected'] and row['navigation']['sourceUnchanged']
    else: assert row['navigation']['speed'] == 2 and row['navigation']['sourceParity']

    wire = read(base / 'mcp-oLVjpu' / row['id'] / 'wire.json')
    assert wire['status'] == 0 and wire['before'] == wire['after'] and wire['sourceBefore'] == wire['sourceAfter']
    replies = {r['id']: r['result'] for r in map(json.loads, wire['stdout'].splitlines())}
    assert replies[1]['isError'] and replies[2]['structuredContent']['status'] == 'awaitingApproval'
    if two: assert replies[3]['structuredContent']['code'] == 'NATIVE_AUTHORING_SELECTION_INVALID'
    else: assert replies[3]['structuredContent']['status'] == 'awaitingApproval'
    proposals = list((base / 'mcp-oLVjpu' / row['id'] / 'project/.aigame/local/changes').glob('*.json'))
    assert len(proposals) == (1 if two else 2)
    for path in proposals:
        proposal = read(path)
        assert proposal['status'] == 'awaitingApproval'
        assert proposal['approval'] is None and proposal['approvedFiles'] is None
        assert len(proposal['files']) == 1
        file = proposal['files'][0]
        assert file['afterHash'] == digest(root / file['path'])
        previews += 1
    runtime = read(base / 'runtime-fYXJ0O' / (row['id'] + '.json'))
    assert runtime['tick'] == 24 and len(runtime['advance']) == 3
    assert all(b['failure'] is None for b in runtime['advance'])
    assert runtime['observed']['failed'] is False and runtime['observed']['tick'] == 24
    assert runtime['observed']['components'][0]['component']['value'] == paint(read(root / 'scenes/main.game.json'), two)
    assert runtime['navigation'] is None if two else runtime['navigation']['agents'][0]['speed'] == 2

assert transactions == 8 and previews == 5
for p in [__file__, 'scripts/engine/check-r17-source-document-routing.mjs', 'docs/design/R17-NAVIGATION-MATERIAL-WORKBENCH-v1.json', 'docs/design/R17-WORKBENCH-SOURCE-ERROR-REPAIR-v1.json', 'docs/design/R17-NAVIGATION-SOURCE-PASTE-ACTOR-v3.json']:
    bind(p)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = {
    'identity': 'r17-navigation-material-workbench-delivery/1',
    'status': 'SCOPED_NAVIGATION_MATERIAL_WORKBENCH_VERIFIED',
    'baseline': old_path, 'retainedActorFailures': [typed_path, mcp_old_path],
    'workbench': gui_path, 'workbenchPresets': 3, 'sourceTransactions': transactions,
    'mcp': mcp_path, 'mcpPresets': 3, 'unapprovedPreviewsMatchSavedHumanBytes': previews,
    'runtime': runtime_path, 'nativePresets': 3, 'ticksPerPreset': 24,
    'routing': route_path, 'routingCases': 17, 'dependencyGuard': guard_path,
    'prepared': str(prepared_path),
    'verification': {'typecheck': {'exit': 0, 'toolChunk': '4ea14b'}, 'productionLint': {'exit': 0, 'toolChunk': '51ad1e'}, 'uiContract': {'exit': 0, 'toolChunk': 'a066e4'}},
    'repair': 'Known text resources route before generic asset preview; specialized editors and binary previews preserved. App error state is visible and dismissible in Workbench. Existing validation, source writes, approval and runtime limits unchanged.',
    'actorCorrections': 'Old source Input.insertText caused Monaco typing interceptors (indentation/autoclosing). v3 uses production DOM paste listener with native selection and Undo; no direct model/write API. Old hidden-error case was malformed JSON, not navigation-selection proof. Actual corrected 2D choice now rejects explicitly. Initial MCP used registry name project.file.write; v2 uses existing public project.write_file with source argument. All failures and original scripts retained.',
    'limits': 'DOM paste/native injected Inspector events are functional automation, not physical input qualification. No material pixel/rendering, active navigation path-following, LLM conversation or performance claim. R16 dependency and second physical audio deferral unchanged.',
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'hashes': hashes,
}
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(path), 'sha256': digest(path), 'bindings': len(hashes), 'status': record['status']}))
