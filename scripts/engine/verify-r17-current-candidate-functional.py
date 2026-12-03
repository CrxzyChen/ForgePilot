"""Reexecute original raw semantic checks for the current R17 candidate paths."""
import ast
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return dict(path=str(Path(path).resolve()), sha256=sha(path))


manifest_path, host_path, revision_path = map(Path, sys.argv[1:4])
manifest = read(manifest_path)
bindings = {}


def bind(path, expected=None):
    path = str(Path(path).resolve())
    if path not in bindings:
        bindings[path] = sha(path)
    assert expected is None or bindings[path] == expected, path
    return path


def bound_map(values):
    for path, digest in values.items():
        bind(path, digest)


def gate(path, ids):
    result = read(bind(path))
    assert result['status'] == 'PASS' and result['qualification'] == 'NOT_RUN'
    assert result['failures'] == result['skips'] == result['changedInputs'] == []
    assert [(case['id'], case['status']) for case in result['cases']] == [(identity, 'PASS') for identity in ids]
    bound_map(result['hashes']); bound_map(result['artifactHashes'])
    return result


bind(manifest_path); bind(__file__)
for kind, selection in manifest.items():
    original = Path(bind(selection['original']['path'], selection['original']['sha256']))
    source = original.read_text(encoding='utf8')
    for edit in selection['edits']:
        assert source.count(edit['before']) == 1
        source = source.replace(edit['before'], edit['after'])
    source = re.sub(r"from (['\"])(\.{1,2}/[^'\"]+)\1", lambda match: 'from '+json.dumps((original.parent/match[2]).resolve().as_uri()), source)
    assert source == Path(selection['actor']).read_text(encoding='utf8'), 'ORIGINAL_ACTOR_ASSERTIONS_CHANGED'
    bind(selection['actor']); bind(selection['profile']); bind(selection['prepared'])
    profile = read(selection['profile'])
    previous = read(ROOT/('docs/testing/R17-HOST-INTEGRATION-v1.json' if kind == 'host' else 'docs/testing/R17-RUNTIME-REVISION-INTEGRATION-v1.json'))
    assert all(profile[key] == value for key, value in previous.items() if key not in ['preparedDelivery', 'playerBuild'])
    bind(profile['currentCandidateContract']['path'], profile['currentCandidateContract']['sha256'])
    prepared = read(selection['prepared'])
    for field in ['sources', 'copied', 'hashes']:
        bound_map(prepared[field])
    native = read(bind(prepared['nativeBuild']['path'], prepared['nativeBuild']['sha256']))
    assert native['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
    bound_map(native['sourceHashes']); bound_map(native['protectedHashes'])
    for binary in native['executables']:
        bind(binary['path'], binary['sha256'])
        bind(Path(prepared['applicationRoot'])/'bin'/(binary['name']+'.exe'), binary['sha256'])

presets = ['2d', '3d', 'mixed']
host = gate(host_path, [f'P89-01-C1/{p}/sdk-studio-mcp-portable' for p in presets])
host_helper = Path(bind(ROOT/'scripts/engine/check-r17-current-host-evidence.py'))
spec = importlib.util.spec_from_file_location('original_host_verifier', host_helper)
helper = importlib.util.module_from_spec(spec); spec.loader.exec_module(helper)
host_rows = []
for preset, count in zip(presets, [13, 17, 19], strict=True):
    row = read(next(path for path in host['artifactHashes'] if path.endswith(preset+'-observations.json')))
    helper.verify_row(row, count); host_rows.append(row)
    for path, digest in row['build']['files'].items():
        bind(Path(row['build']['outputDirectory'])/path, digest)
        assert not path.lower().endswith(('.ts', '.js', '.mjs', '.cjs'))
preactor = read(next(path for path in host['artifactHashes'] if path.endswith('preactor.json')))
assert preactor['actorsStarted'] == 0 and preactor['drift'] == []
for path, digest in preactor['sourceRows']:
    bind(path, digest)

revision_profile = read(manifest['revision']['profile'])
fixture = read(bind(revision_profile['fixture']))
expected = [f'P89-01/{seed["preset"]}/{host}/resource-and-source-revision' for seed in fixture['presets'] for host in ['studio', 'mcp']]
revision = gate(revision_path, expected)
raw = [read(path) for path in revision['artifactHashes'] if path.endswith('-observations.json')]
# Load the original verifier's functions and corruption controls as exact AST
# nodes. Its top-level historical receipt selection is intentionally not run.
verifier_path = Path(bind(ROOT/'scripts/engine/record-r17-runtime-revision-integration.py'))
tree = ast.parse(verifier_path.read_text(encoding='utf8'))
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in ['guard', 'check', 'damage']]
assert {node.name for node in functions} == {'guard', 'check', 'damage'}
controls = []
context = dict(profile=revision_profile, fixture=fixture, copy=copy, gate=revision, raw=raw, controls=controls)
exec(compile(ast.Module(body=functions, type_ignores=[]), str(verifier_path), 'exec'), context)
context['check'](revision, raw)
calls = [node for node in tree.body if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name) and node.value.func.id == 'damage']
assert len(calls) == 9
exec(compile(ast.Module(body=calls, type_ignores=[]), str(verifier_path), 'exec'), context)
assert len(controls) == 9 and all(control['rejected'] for control in controls)
for row in raw:
    for path, digest in row['after'].items():
        bind(Path(row['root'])/path, digest)
    bind(row['logPath'], row['originalLogSha256'])
    audio = bytearray((Path(row['root'])/'assets/neutral-tone.wav').read_bytes()); audio[44] ^= 1
    assert hashlib.sha256(audio).hexdigest() == row['changedAudioSha256']
    log = read(row['logPath'])
    assert log['recipe']['seed'] == 1701 and log['recipe']['ticks'] == 1 and log['recipe']['inputs'] == []
for label, mutate in [('component-omitted', lambda row: row['player']['components'].pop()),
                      ('source-available', lambda row: row['playerProcess'].update(sourceUnavailable=False)),
                      ('stale-guard-not-rejected', lambda row: row.update(mcpStaleRejected=False))]:
    damaged = copy.deepcopy(host_rows[0]); mutate(damaged)
    try:
        helper.verify_row(damaged, 13)
    except AssertionError:
        controls.append(dict(id=label, rejected=True))
    else:
        raise AssertionError('ACCEPTED_CORRUPT_EVIDENCE:'+label)
assert all(sha(path) == digest for path, digest in bindings.items())
base = ROOT/'artifacts/engine-functional/r17-current-candidate-functional'
out = Path(tempfile.mkdtemp(prefix='verified-', dir=base))
record = dict(identity='r17-current-candidate-functional-review/1', status='PASS_AFFECTED_HOST_AND_REVISION_FUNCTIONAL_SCOPE',
              originalCases=['P89-01-C1', 'P89-01-C3', 'P89-01-C4', 'P89-02-C1'], originalCasesCompleted=[],
              host=ref(host_path), revision=ref(revision_path), manifest=ref(manifest_path), nativeBuild=prepared['nativeBuild'],
              summary=dict(gateCases=9, presets=3, hostPathsPerPreset=4, hostCommittedTicks=288,
                           selectedComponents=[13, 17, 19], portableSourceUnavailableRuns=3,
                           revisionJourneys=6, freshRevisionSessions=24, preflightRefusalsPreservingOwner=6,
                           failedOwnersRetired=6, revisionRefusals=24, oldGuardRefusals=6, sourceAndLogRestorations=6),
              corruptionControls=controls, bindings=bindings, productChanges=[],
              dimensions=dict(functional='PASS_AFFECTED_ORIGINAL_ASSERTIONS', workloadCapacity='NOT_RUN', performance='NOT_RUN', diagnostic='RECORDED'),
              qualification='NOT_RUN', formalAdmission=False,
              remaining=['P89-02-C1 still needs explicit applicability reconciliation for authoring approval/recovery, diagnostic/replay/build, template and GUI review assertions.',
                         'These headless host assertions do not qualify GUI pixels, physical audio, solver rollback or performance.',
                         'Other native helper binaries retain their recorded development scopes.'])
(out/'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=ref(out/'record.json'), summary=record['summary'], controls=len(controls), bindings=len(bindings))))
