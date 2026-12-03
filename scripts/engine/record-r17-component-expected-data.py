"""Audit current source guards, real MCP proposals and Inspector conflict recovery."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    hashes = {}
    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if str(path) not in hashes:
            hashes[str(path)] = sha(path)
        if expected is not None:
            assert hashes[str(path)] == expected, path
        return path
    def gate(path, passed):
        path = bind(path)
        report = read(path)
        assert report['status'] == 'PASS' and not report['changedInputs']
        assert len(report['cases']) == passed and all(c['status'] == 'PASS' for c in report['cases'])
        for field in ('hashes', 'artifactHashes'):
            for p, h in report.get(field, {}).items():
                bind(p, h)
        return report
    backend_path = 'artifacts/engine-functional/R17/component-expected-data/run-I6oZzo/result.json'
    conflict_path = 'artifacts/engine-functional/R17/component-conflict-workbench-v2/run-YJyQSn/result.json'
    normal_path = 'artifacts/engine-functional/R17/inspector-field-workbench-v2/run-tdN3cY/result.json'
    gate(backend_path, 12)
    conflict = gate(conflict_path, 3)
    normal = gate(normal_path, 3)
    guard_path = 'artifacts/r10-architecture/P68-01/run-l7Dzid/result.json'
    guard = gate(guard_path, 4)
    assert not guard['failures'] and not guard['skips']
    base = ROOT / 'artifacts/engine-functional/r17-component-expected-data'
    prepared_path = base / 'prepared-9gPoQF/prepared.json'
    prepared = read(bind(prepared_path))
    assert not prepared['installed'] and not prepared['activeClientReplaced']
    for field in ('sources', 'copied', 'hashes'):
        for p, h in prepared[field].items():
            bind(p, h)
    baseline_path = bind('artifacts/engine-functional/R17/component-expected-data/run-KT9ol3/result.json')
    baseline = read(baseline_path)
    assert baseline['status'] == 'FAIL' and len(baseline['cases']) == 9
    assert all(c['status'] == 'FAIL' for c in baseline['cases'])
    for source, snapshot in baseline['sourceSnapshots'].items():
        bind(baseline_path.parent / snapshot, baseline['hashes'][source])
    for p, h in baseline['artifactHashes'].items():
        bind(p, h)
    focus_base = ROOT / 'artifacts/engine-functional/r17-inspector-focus-recovery'
    for name, expected in (('controls-OVGcUb', (14, 1)), ('controls-UwGowU', (15, 0))):
        directory = focus_base / name
        report = read(bind(directory / 'result.json'))
        assert (report['passed'], report['failed']) == expected and report['skipped'] == 0
        execution = read(bind(directory / 'execution.json'))
        assert execution['exit'] == expected[1] and not execution['changed']
        for file in ('main.mjs', 'renderer.js', 'actor-source.tsx'):
            bind(directory / file)
        if expected[1] == 0:
            for p, h in execution['hashes'].items():
                bind(p, h)
    wires = []
    for preset in ('2d', '3d', 'mixed'):
        root = base / 'checks-1Gv913' / preset
        for kind, code in (('stale', 'COMPONENT_DATA_CONFLICT'), ('invalid', 'AUTHORING_ARGUMENT_INVALID')):
            outcome = read(bind(root / kind / 'outcome.json'))
            assert outcome['outcome']['code'] == code and not outcome['outcome']['accepted']
            assert outcome['before'] == outcome['after']
            assert outcome['historyBefore'] == outcome['historyAfter'] == []
        wire_path = bind(root / 'mcp/wire.json')
        wire = read(wire_path)
        assert wire['exit'] == 0 and wire['signal'] is None and not wire.get('error')
        replies = [json.loads(line) for line in wire['stdout'].splitlines() if line.strip()]
        by_id = {r['id']: r['result'] for r in replies if r.get('id') in (1, 2, 3)}
        assert len(by_id) == 3
        descriptor = next(t for t in by_id[1]['tools'] if t['name'] == 'scene.component.update')
        assert descriptor['inputSchema']['properties']['expectedData']['type'] == 'object'
        assert by_id[2]['isError'] and by_id[2]['structuredContent']['code'] == 'COMPONENT_DATA_CONFLICT'
        proposed = by_id[3]['structuredContent']
        assert not by_id[3]['isError'] and proposed['status'] == 'awaitingApproval' and proposed['approval'] is None
        project = root / 'mcp/project'
        stored = list((project / '.aigame/local/changes').glob('*.json'))
        assert len(stored) == 1
        proposal = read(bind(stored[0]))
        assert proposal['id'] == proposed['id'] and proposal['status'] == 'awaitingApproval'
        assert proposal['approval'] is None and proposal['approvedFiles'] is None
        assert proposal['operations'][0]['input'] == wire['requests'][2]['params']['arguments']
        scene = bind(project / 'scenes/main.game.json', proposed['files'][0]['beforeHash'])
        assert sha(scene) != proposed['files'][0]['afterHash']
        wires.append({'preset': preset, 'proposal': proposal['id'], 'guard': 'COMPONENT_DATA_CONFLICT', 'applied': False})
    def observations(report):
        paths = [p for p in report['artifactHashes'] if Path(p).name == 'observations.json']
        assert len(paths) == 1
        return read(bind(paths[0]))
    recovered = observations(conflict)
    assert [r['id'] for r in recovered] == ['2d', '3d', 'mixed']
    for row in recovered:
        assert row['status'] == 'PASS' and row['reopened']
        assert row['afterCommitHash'] == row['externalHash']
        assert row['afterCommitHistory'] == [] and row['afterCommitDraft'] == '2.5' and row['alert']
        assert row['focusBeforeRecovery']['label'] == 'mass'
        assert row['applicationExit'] == {'code': 0, 'signal': None}
        history = read(bind(Path(row['root']) / '.aigame/local/workspace-history.json'))
        assert history['cursor'] == len(history['entries']) == 1
        entry = history['entries'][0]
        assert entry == row['recoveryTransaction'] and entry['label'] == 'scene.component.update'
        before, after = entry['before'][0], entry['after'][0]
        assert before['path'] == after['path'] == 'scenes/main.game.json'
        assert hashlib.sha256(before['content'].encode()).hexdigest() == row['externalHash']
        expected = json.loads(before['content'])
        data = next(c for o in expected['objects'] if o['id'] == 'fixture:body'
                    for c in o['components'] if c['id'] == 'fixture:rigidbody')['data']
        assert data['mass'] == 7
        data['mass'] = 9
        assert expected == json.loads(after['content'])
        assert (Path(row['root']) / after['path']).read_text('utf-8') == after['content']
    ordinary = observations(normal)
    assert len(ordinary) == 3
    for row in ordinary:
        assert row['status'] == 'PASS' and row['reopened'] and len(row['steps']) == 5
        assert row['applicationExit'] == {'code': 0, 'signal': None}
        assert row['finalRuntime']['tick'] == 0 and row['finalRuntime']['status'] == 'stopped'
        assert len(set(row['transactionIds'])) == 5
    retained = []
    for path in (
        'artifacts/engine-functional/R17/component-conflict-workbench/run-dcn5AN/result.json',
        'artifacts/engine-functional/R17/component-expected-data/run-q3HCiH/result.json',
        'artifacts/engine-functional/R17/component-conflict-workbench/run-VshZqi/result.json',
        'artifacts/engine-functional/R17/component-conflict-workbench/run-CzbJ4C/result.json',
        'artifacts/engine-functional/R17/component-conflict-workbench/run-yNadAW/result.json',
    ):
        p = bind(path)
        assert read(p)['status'] == 'FAIL'
        retained.append(str(p))
    old_actor = (ROOT / 'scripts/engine/check-r17-component-conflict-workbench.mjs').read_text('utf-8')
    new_actor = (ROOT / 'scripts/engine/check-r17-component-conflict-workbench-v2.mjs').read_text('utf-8')
    inserted = "row.focusBeforeRecovery=await evaluate(`({tag:document.activeElement?.tagName,label:document.activeElement?.getAttribute('aria-label'),hasFocus:document.hasFocus()})`);flush();await wait(`document.activeElement===document.querySelector(${JSON.stringify(mass)})`,10000);await escape();await wait(`document.querySelector(${JSON.stringify(mass)}).value==='7'`,10000);"
    assert new_actor.replace(inserted, 'await escape();').replace("'component-conflict-workbench-v2','SCOPED'", "'component-conflict-workbench','SCOPED'") == old_actor
    baseline_gui = read(ROOT / retained[0])
    actor_path = ROOT / 'scripts/engine/check-r17-component-conflict-workbench.mjs'
    bind(actor_path, next(h for p, h in baseline_gui['hashes'].items() if Path(p).resolve() == actor_path))
    bind(__file__)
    out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
    for i, path in enumerate(('studio/workspace/scene-authoring-service.ts', 'studio/server/engine-mcp-server.ts',
                              'studio/electron/renderer/Workbench.tsx', 'studio/electron/renderer/ComponentFieldEditor.tsx')):
        p = bind(path)
        saved = out / f'product-{i}.source'
        saved.write_bytes(p.read_bytes())
        bind(saved, sha(p))
    result = {'identity': 'r17-component-expected-data-delivery/1', 'status': 'SCOPED_SOURCE_CONFLICT_PROTECTION_VERIFIED',
              'backend': backend_path, 'backendCases': 12, 'mcp': wires,
              'workbenchConflict': conflict_path, 'recoveredPresets': 3,
              'ordinaryWorkbench': normal_path, 'ordinaryTransactions': 15,
              'controlledGui': str(focus_base / 'controls-UwGowU/result.json'), 'controlledCases': 15,
              'dependencyGuard': guard_path, 'dependencyGuardCases': 4,
              'prepared': str(prepared_path), 'baseline': str(baseline_path), 'retainedFailures': retained,
              'verification': {'typecheck': {'toolChunk': 'f51607', 'exitCode': 0},
                               'productionLint': {'toolChunks': ['7dc2c3', 'ae893e'], 'exitCode': 0}},
              'history': 'Baseline includes six incorrectly accepted direct guards and three absent MCP descriptors; initial closed-stdin MCP cancellation is not a stale-guard admission proof. Interactive MCP now waits for all real replies. Three actual old-UI overwrites are preserved. Focus failure was independently reproduced (14/15 controls); a one-frame recovery was insufficient, and current layout-phase recovery passes 15/15. Workbench v2 adds asynchronous focus/render waits and retains every original assertion byte-for-byte.',
              'auditCorrection': 'First audit (tool chunks 6740dc/912b2e) expected an empty approvedFiles array; the existing StoredChangeSet contract initializes unapproved files to null. Current audit requires both approval and approvedFiles null, awaitingApproval status, and unchanged authoritative source bytes. No product approval handling changed.',
              'limits': 'Optional component-data condition protects selected source edits. Existing unconditional callers retain their explicit semantics. Matching AI proposals remain unapproved; no AI approval bypass or real conversation qualification. No general external-writer filesystem lock, runtime/solver rollback, performance/memory or full-round acceptance is claimed.',
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'hashes': hashes}
    path = out / 'record.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(path), 'sha256': sha(path), 'bindings': len(hashes), 'status': result['status']}))


if __name__ == '__main__':
    main()
