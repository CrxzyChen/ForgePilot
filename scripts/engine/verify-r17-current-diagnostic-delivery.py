"""Recheck current raw delivery evidence with the original functional assertions."""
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
bindings = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def bind(path, expected=None):
    path = (ROOT/path).resolve()
    if str(path) not in bindings:
        with path.open('rb') as stream:
            bindings[str(path)] = hashlib.file_digest(stream, 'sha256').hexdigest()
    digest = bindings[str(path)]
    assert expected is None or digest == expected, str(path)
    return dict(path=str(path), sha256=digest)


def module(name, path):
    bind(path)
    spec = importlib.util.spec_from_file_location(name, ROOT/path)
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result


def main():
    paths = [Path(p).resolve() for p in sys.argv[1:]]
    assert len(paths) == 2
    gates, executions, manifests = {}, [], []
    bind(__file__)
    for path in paths:
        manifest = read(path); manifests.append(bind(path))
        for p, h in manifest['bindings'].items():
            bind(p, h)
        for row in manifest['derived']:
            bind(row['original'], row['originalSha256']); bind(row['path'], row['sha256'])
            source = Path(row['original']).read_text(encoding='utf8')
            for edit in row['edits']:
                assert source.count(edit['before']) == edit['count']
                source = source.replace(edit['before'], edit['after'])
            for edit in row['imports']:
                assert source.count(edit['before']) == 1
                source = source.replace(edit['before'], edit['after'])
            assert source == Path(row['path']).read_text(encoding='utf8')
        for actor in manifest['actors']:
            receipt_path = path.parent/(actor['name']+'-execution.json')
            receipt = read(receipt_path); executions.append(bind(receipt_path))
            assert receipt['code'] == 0 and receipt['signal'] is None
            assert receipt['actor'] == actor['path'] and receipt['args'] == actor['args']
            assert receipt['computeDirectory'] == actor['computeDirectory']
            bind(receipt['actor'], receipt['actorSha256']); bind(receipt['log'], receipt['logSha256'])
            log = Path(receipt['log']).read_text(encoding='utf8')
            matches = re.findall(r'^PASS [^\n]+; (D:\\game-creator\\artifacts\\engine-functional\\R17\\[^\r\n]+)', log, re.M)
            assert len(matches) == 1, actor['name']
            gate_path = Path(matches[0])/'result.json'; gate = read(gate_path)
            bind(gate_path)
            assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
            assert len(gate['cases']) == len({c['id'] for c in gate['cases']}) == actor['expectedCases']
            assert all(c['status'] == 'PASS' for c in gate['cases'])
            for field in ['hashes', 'artifactHashes']:
                for p, h in gate[field].items():
                    bind(p, h)
            gates[actor['name']] = dict(path=str(gate_path), sha256=bind(gate_path)['sha256'], **gate)
    assert sum(len(g['cases']) for g in gates.values()) == 51
    aliases = dict(buildPhases='builds', mcpBuildPhases='mcpBuilds')
    data = {}
    def artifact(name, suffix='observations.json'):
        name = aliases.get(name, name)
        key = (name, suffix)
        if key not in data:
            candidates = [p for p in gates[name]['artifactHashes'] if p.endswith(suffix)]
            assert len(candidates) == 1, key
            data[key] = read(candidates[0])
        return data[key]
    diagnostic = module('original_diagnostic', 'scripts/engine/check-r17-diagnostic-functional-assembly.py')
    baseline = module('original_baseline', 'scripts/engine/check-r17-baseline-assembly.py')
    diagnostic.costs(artifact('costs')); diagnostic.build_errors(artifact('errors'))
    diagnostic.replay(artifact('replay')); diagnostic.logs(artifact('logs'))
    baseline.validate_ticks(artifact('ticks', 'raw-samples.json'))
    parent = read(paths[0]); budget = read(parent['budgetPath'])
    original_budget = read(parent['budgetOriginal'])
    assert budget == dict(original_budget, preparedDelivery=parent['prepared'])
    tail = read(paths[1]); cold_profile = read(tail['coldProfile']); original_cold = read(tail['coldOriginal'])
    assert cold_profile == dict(original_cold, preparedDelivery=parent['prepared'], buildPhaseGate=tail['gate'])
    # Lift the original complete C2/C4 functions, not a shortened reimplementation.
    tree = ast.parse((ROOT/'scripts/engine/check-r17-diagnostic-functional-assembly.py').read_text(encoding='utf8'))
    original_main = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'main')
    checks = [n for n in original_main.body if isinstance(n, ast.FunctionDef) and n.name in ['c2', 'c4']]
    assert len(checks) == 2
    env = dict(vars(diagnostic), artifact=artifact, document=lambda name: budget if name == 'budgetProfile' else (_ for _ in ()).throw(AssertionError(name)))
    exec(compile(ast.Module(body=checks, type_ignores=[]), 'original-diagnostic-c2-c4', 'exec'), env)
    refreshed = [dict(id='P88-02-C2', details=env['c2']()), dict(id='P88-02-C4', details=env['c4']())]
    controls = []
    def reject(name, checker, original, damage):
        changed = copy.deepcopy(original); damage(changed)
        try:
            checker(changed)
        except AssertionError:
            controls.append(dict(id=name, corruptEvidenceRejected=True))
        else:
            raise AssertionError('Accepted damaged evidence: '+name)
    reject('missing-cost-preset', diagnostic.costs, artifact('costs'), lambda r: r.pop())
    reject('wrong-resource-field', diagnostic.build_errors, artifact('errors'), lambda r: r[0]['calls'][2]['error']['details'].update(field='wrong'))
    reject('missing-evidence-fake-pass', diagnostic.replay, artifact('replay'), lambda r: r[0]['first'].update(passed=True))
    reject('overflow-stops-simulation', diagnostic.logs, artifact('logs'), lambda r: r[-1].update(afterOverflowSimulationContinues=3601))
    # Independently verify produced files, not just equal payload hash dictionaries.
    for row in artifact('builds'):
        if 'report' not in row:
            continue
        report = row['report']; bind(report['zipPath'], report['zipSha256'])
        for p, h in report['files'].items():
            bind(Path(report['outputDirectory'])/p, h)
    for row in artifact('mcpBuilds')[1:]:
        for call in row['calls']:
            if call['name'] == 'build.windows' and not call['reply']['result']['isError']:
                report = call['reply']['result']['structuredContent']
                # The next observed build replaces the same output ZIP. The
                # original actor preserves each invocation's immutable archive.
                bind(call['archiveEvidence'], report['zipSha256'])
                for p, h in report['files'].items():
                    bind(Path(report['outputDirectory'])/p, h)
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=paths[0].parent.parent))
    record = dict(identity='r17-current-diagnostic-delivery/1', status='VERIFIED_CURRENT_DIAGNOSTIC_REPLAY_BUILD_AND_TICK_ASSERTIONS',
                  manifests=manifests, executions=executions,
                  gates={name: {k: gate[k] for k in ['path', 'sha256', 'task', 'cases']} for name, gate in gates.items()},
                  summary=dict(gateCases=51, directBuilds=12, ordinaryMcpBuilds=24, freshProcessBuilds=3, replayHashComparisons=144, orderedControlTicks=216, originalDiagnosticCasesRechecked=[r['id'] for r in refreshed]),
                  originalDiagnosticCriteria=refreshed, corruptionControls=controls,
                  remaining=['P89-02-C1 whole-round applicability for unchanged authoring/approval/recovery/template/GUI criteria still requires explicit reconciliation with affected current evidence.', 'Whole numerical qualification and R16 dependency remain; no formal task or newly completed original criterion is claimed.'],
                  bindings=bindings, qualification='NOT_RUN', formalAdmission=False, originalCasesNewlyCompleted=[])
    target = out/'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(record=bind(target), summary=record['summary'], controls=len(controls), bindings=len(bindings))))


if __name__ == '__main__':
    main()
