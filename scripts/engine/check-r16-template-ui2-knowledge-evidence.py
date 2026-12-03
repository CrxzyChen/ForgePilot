"""Verify actual template closure, local-rule preservation and guide admission."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

assert len(sys.argv) in [3, 5], 'baseline, current gate and optional --reuse-checks prior audit'
paths = list(map(Path, sys.argv[1:3]))
reuse_path = Path(sys.argv[4]) if len(sys.argv) == 5 else None
if reuse_path:
    assert sys.argv[3] == '--reuse-checks'
baseline, current = [json.loads(p.read_text(encoding='utf8')) for p in paths]
contract_path = Path('docs/testing/R16-TEMPLATE-UI2-KNOWLEDGE.json')
contract = json.loads(contract_path.read_text(encoding='utf8'))
base = Path('artifacts/engine-functional/r16-template-ui2-knowledge-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
bindings, artifacts, results, cache = {}, {}, [], {}
script = Path('scripts/engine/check-r16-template-ui2-knowledge.ts')
guide = Path(contract['resources'][0])


def sha(path):
    key = str(Path(path).resolve())
    if key not in cache:
        cache[key] = hashlib.sha256(Path(key).read_bytes()).hexdigest()
    return cache[key]


def bind(path):
    bindings[str(path)] = sha(path)


def case(name, action):
    try:
        results.append(dict(id=name, status='PASS', details=action()))
    except Exception:
        results.append(dict(id=name, status='FAIL', error=traceback.format_exc()))


def immutable_baseline_and_current_bindings():
    assert baseline['status'] == 'FAIL' and current['status'] == 'PASS'
    assert [c['id'] for c in baseline['cases']] == [c['id'] for c in current['cases']] == contract['cases']
    assert [c['status'] for c in baseline['cases']] == ['FAIL', 'FAIL', 'PASS', 'FAIL']
    assert 'ENOENT' in baseline['cases'][3]['error']
    allowed = {str(Path(p).resolve()) for p in contract['resources'][1:] + [str(script)]}
    for source, expected in baseline['hashes'].items():
        snapshot = paths[0].parent / baseline['sourceSnapshots'][source]
        assert sha(snapshot) == expected, source
        bind(snapshot)
        if str(Path(source).resolve()) not in allowed:
            assert sha(source) == expected, source
    assert str(guide.resolve()) not in {str(Path(p).resolve()) for p in baseline['hashes']}
    for field in ['failures', 'skips', 'changedInputs']:
        assert not current[field]
    checked = 0
    for field in ['hashes', 'artifactHashes']:
        for source, expected in current[field].items():
            assert sha(source) == expected, source
            bind(source)
            checked += 1
    for p in paths:
        bind(p)
    return dict(baselinePassed=1, baselineFailed=3, currentPassed=4,
                currentCheckedBindings=checked, frozenFontAndSdkUnchanged=True)


def six_real_compositions_and_local_rules():
    sdk = Path('sdk/game-sdk/game-sdk.d.ts')
    bind(sdk)
    seen_roots, references = set(), None
    for case_row in current['cases'][:2]:
        rows = case_row['details']['presets']
        assert [r['preset'] for r in rows] == ['empty', 'empty-2d', 'empty-3d']
        for row in rows:
            root = Path(row['root'])
            assert root.resolve() not in seen_roots
            seen_roots.add(root.resolve())
            manifest = json.loads((root/'scripts/runtime.json').read_text(encoding='utf8'))
            assert manifest['version'] == row['manifestVersion']
            assert row['manifestVersion'] == {'empty': 'game-project/8', 'empty-2d': 'game-project/6', 'empty-3d': 'game-project/7'}[row['preset']]
            assert sha(root/'scripts/game-sdk.d.ts') == row['sdkSha256'] == sha(sdk)
            assert references is None or row['references'] == references
            references = row['references']
            assert '.agents/skills/author-gameplay-feature/references/ui2.md' in references
            for resource in references:
                assert sha(root/resource) == sha(Path('templates/sdk/files')/resource), resource
                assert str(root/resource) in current['artifactHashes']
            assert 'references/ui2.md' in (root/'AGENTS.md').read_text(encoding='utf8')
    local = current['cases'][2]['details']
    root = Path(local['root'])
    assert local['reopens'] == 3 and local['before'] == local['after']
    assert local['explicitManifest'] == 'game-project/10'
    for path, expected in local['after'].items():
        assert sha(root/path) == expected, path
        if path.endswith('.md'):
            assert (root/path).read_text(encoding='utf8').endswith('Local project rule: preserve authored semantic IDs.\n')
    assert not (root/'.aigame/local/project.lock').exists()
    assert local['installedSdk'] == sha(sdk)
    return dict(compositions=6, identicalReachableReferencesPerComposition=len(references),
                reopens=3, unchangedLocalAndContractFiles=len(local['after']))


def actual_guide_recipe_and_player_result():
    blocks = [json.loads(m) for m in re.findall(r'```json\r?\n([\s\S]*?)\r?\n```', guide.read_text(encoding='utf8'))]
    assert len(blocks) == 2
    row = current['cases'][3]['details']
    catalog = json.loads(Path(row['catalogPath']).read_text(encoding='utf8'))
    document = json.loads(Path(row['documentPath']).read_text(encoding='utf8'))
    assert [catalog, document] == blocks
    assert document['font']['missingGlyph'] == 'reject' and len(document['nodes']) == 2
    assert not catalog['documents'][0]['stateBindings']
    payload = json.loads(Path(row['payloadPath']).read_text(encoding='utf8'))
    assert payload['runtime']['native']['version'] == 'native-player/15'
    command = json.loads(Path(row['command']).read_text(encoding='utf8'))
    assert command['exit'] == 0 and not command.get('error')
    actual = json.loads(command['stdout'])
    assert actual == row['report'] and actual['ok'] is True
    assert actual['ticksExecuted'] == 3 and actual['objectCount'] == 1 and actual['moduleCount'] == 0
    assert row['ordinaryCompiledPlayer'] == 'native-player/15'
    return dict(exactGuideJsonBlocks=2, independentlyAdmittedPlayer='native-player/15',
                verificationTicks=3, sceneObjects=1, guestModules=0,
                scope='Static source recipe admission, not SDK execution or window qualification')


def command_case(name, args):
    if reuse_path:
        prior = json.loads(reuse_path.read_text(encoding='utf8'))
        assert prior['status'] == 'PASS'
        for source, expected in prior['hashes'].items():
            if Path(source).resolve() == Path(__file__).resolve():
                snapshot = reuse_path.parent/'auditor-before-original-record-coverage.py'
                assert sha(snapshot) == expected
                bind(snapshot)
            else:
                assert sha(source) == expected, source
        candidates = [Path(p) for p in prior['artifactHashes'] if Path(p).name == name+'.json']
        assert len(candidates) == 1
        path = candidates[0]
        assert sha(path) == prior['artifactHashes'][str(path)]
        raw = json.loads(path.read_text(encoding='utf8'))
        assert raw['command'] == ['node', *args]
        bind(reuse_path)
    else:
        completed = subprocess.run(['node', *args], text=True, encoding='utf8', capture_output=True,
                                   timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
        path = out/(name+'.json')
        raw = dict(command=['node', *args], exit=completed.returncode,
                   stdout=completed.stdout, stderr=completed.stderr)
        path.write_text(json.dumps(raw, indent=2), encoding='utf8')
    artifacts[str(path)] = sha(path)
    assert raw['exit'] == 0, raw['stdout'] + raw['stderr']
    if name == 'original-knowledge':
        original = json.loads(raw['stdout'])
        assert original['result'] == 'passed' and original['realCopilotTurn'] is False
        assert len(original['records']) == 6
        assert {(r['preset'], r['relocated']) for r in original['records']} == {
            (preset, relocated) for preset in ['empty', 'empty-2d', 'empty-3d'] for relocated in [False, True]}
        assert all(r['files'] > 0 for r in original['records'])
        return dict(command=str(path), originalCompositions=6, realCopilotTurn=False)
    return dict(command=str(path))


case('immutable-missing-knowledge-baseline-and-current-bindings', immutable_baseline_and_current_bindings)
case('six-initializations-and-byte-exact-project-local-preservation', six_real_compositions_and_local_rules)
case('literal-guide-example-and-real-independent-player-admission', actual_guide_recipe_and_player_result)
case('repository-types', lambda: command_case('types', ['node_modules/typescript/bin/tsc', '--noEmit']))
case('targeted-lint', lambda: command_case('lint', ['node_modules/oxlint/bin/oxlint', str(script)]))
case('original-project-knowledge-initialization', lambda: command_case('original-knowledge', ['scripts/check-p38-project-knowledge-initialization.ts']))
for p in [contract_path, Path(__file__), script, Path('scripts/check-p38-project-knowledge-initialization.ts'),
          Path('tsconfig.json'), Path('package-lock.json'), Path('node_modules/typescript/package.json'), Path('node_modules/oxlint/package.json')]:
    bind(p)
result = dict(identity='r16-template-ui2-knowledge-evidence/1',
              status='PASS' if all(c['status'] == 'PASS' for c in results) else 'FAIL',
              cases=results, hashes=bindings, artifactHashes=artifacts,
              qualification='NOT_RUN', formalProgress=32, limits=contract['invariants'])
(out/'result.json').write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'), status=result['status'], cases=results)))
sys.exit(0 if result['status'] == 'PASS' else 1)
