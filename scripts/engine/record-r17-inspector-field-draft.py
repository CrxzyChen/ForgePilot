"""Bind Inspector delivery and independently verify every saved field transaction."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    hashes = {}
    def bind(p, expected=None):
        p = (ROOT / p).resolve()
        if str(p) not in hashes:
            hashes[str(p)] = sha(p)
        if expected is not None:
            assert hashes[str(p)] == expected, p
        return p
    base = ROOT / 'artifacts/engine-functional/r17-inspector-field-draft'
    baseline = base / 'baseline-ey19UE'
    control = base / 'controls-D7snT0'
    prepared_path = base / 'prepared-Qn2NOF/prepared.json'
    gate_path = ROOT / 'artifacts/engine-functional/R17/inspector-field-workbench-v2/run-V2L4hs/result.json'
    raw_path = ROOT / 'artifacts/engine-functional/r17-inspector-field-workbench/run-Xv0WUS/observations.json'
    baseline_result = read(bind(baseline / 'result.json'))
    assert baseline_result['failed'] == 4 and baseline_result['passed'] == baseline_result['skipped'] == 0
    baseline_execution = read(bind(baseline / 'execution.json'))
    assert baseline_execution['exit'] == 1 and not baseline_execution['changed']
    bind(baseline / 'workbench-before.tsx', baseline_execution['hashes']['studio/electron/renderer/Workbench.tsx'])
    for name in ('actor-source.tsx', 'renderer.js', 'main.mjs', 'stdout.txt', 'stderr.txt'):
        bind(baseline / name)
    current = read(bind(control / 'result.json'))
    execution = read(bind(control / 'execution.json'))
    assert execution['exit'] == 0 and not execution['changed']
    assert current['passed'] == 13 and current['failed'] == current['skipped'] == 0
    assert [c['id'] for c in baseline_result['cases']] == [c['id'] for c in current['cases'][:4]]
    for p, h in execution['hashes'].items():
        bind(p, h)
    for name in ('actor-source.tsx', 'renderer.js', 'main.mjs', 'controls.png', 'controls-150.png'):
        bind(control / name)
    prepared = read(bind(prepared_path))
    assert not prepared['installed'] and not prepared['activeClientReplaced']
    for field in ('sources', 'copied', 'hashes'):
        for p, h in prepared[field].items():
            bind(p, h)
    gate = read(bind(gate_path))
    assert gate['status'] == 'PASS' and not gate['changedInputs']
    assert len(gate['cases']) == 3 and all(c['status'] == 'PASS' for c in gate['cases'])
    for field in ('hashes', 'artifactHashes'):
        for p, h in gate[field].items():
            bind(p, h)
    rows = read(bind(raw_path))
    assert [r['id'] for r in rows] == ['2d', '3d', 'mixed']
    transactions = []
    for row in rows:
        assert row['status'] == 'PASS' and row['reopened'] and len(row['steps']) == 5
        assert row['applicationExit'] == {'code': 0, 'signal': None}
        assert row['initialRuntime']['tick'] == row['finalRuntime']['tick'] == 0
        root = Path(row['root'])
        history = read(bind(root / '.aigame/local/workspace-history.json'))
        assert history['cursor'] == len(history['entries']) == 5
        assert [e['id'] for e in history['entries']] == row['transactionIds']
        previous = None
        for index, (entry, step) in enumerate(zip(history['entries'], row['steps'])):
            assert entry['label'] == 'scene.component.update'
            assert len(entry['before']) == len(entry['after']) == 1
            before, after = entry['before'][0], entry['after'][0]
            assert before['path'] == after['path'] == 'scenes/main.game.json'
            if previous is not None:
                assert before['content'] == previous, 'Transaction chain changed'
            expected = copy.deepcopy(json.loads(before['content']))
            object_ = next(o for o in expected['objects'] if o['id'] == step['objectId'])
            component_id = step.get('componentId', 'fixture:audio-bus')
            data = next(c for c in object_['components'] if c['id'] == component_id)['data']
            if step['field'] == 'position':
                data['position']['x'] = step['value']
            else:
                data[step['field']] = step['value']
            assert expected == json.loads(after['content']), 'Unexpected additional saved field change'
            assert step['auditDelta'] == 1 and step['sourceParity']
            if index < 4:
                assert step['noWritesDuringTyping']
            previous = after['content']
            transactions.append({'preset': row['id'], 'id': entry['id'], 'field': step['field']})
        assert (root / 'scenes/main.game.json').read_text('utf-8') == previous
        for p, h in row['completedSource'].items():
            bind(root / p, h)
        for name in ('invalid-number.png', 'saved-fields.png'):
            bind(root.parent / name)
    for p in ('docs/design/R17-INSPECTOR-FIELD-DRAFT-v1.json', __file__,
              'scripts/engine/check-r17-inspector-field-draft.mjs',
              'scripts/engine/check-r17-inspector-field-workbench-v2.mjs'):
        bind(p)
    retained_failures = []
    for folder in ('baseline-l5GCp3', 'baseline-f4HoHJ'):
        for name in ('execution.json', 'main.mjs', 'stdout.txt', 'stderr.txt'):
            retained_failures.append(str(bind(base / folder / name)))
    for relative in (
        'artifacts/engine-functional/R17/inspector-field-workbench/run-YkBM7x/result.json',
        'artifacts/engine-functional/R17/inspector-field-workbench-v2/run-jXQVo4/result.json',
        'artifacts/engine-functional/R17/inspector-field-workbench-v2/run-gHwIKb/result.json',
    ):
        failed_path = bind(relative)
        failed = read(failed_path)
        assert failed['status'] == 'FAIL' and len(failed['cases']) == 3
        assert all(c['status'] == 'FAIL' for c in failed['cases'])
        retained_failures.append(str(failed_path))
    out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
    # Preserve the changed product sources independently of subsequent worktree edits.
    for i, name in enumerate(('studio/electron/renderer/ComponentFieldEditor.tsx',
                              'studio/electron/renderer/Workbench.tsx',
                              'studio/electron/renderer/styles.css')):
        p = bind(name)
        target = out / f'product-{i}.source'
        target.write_bytes(p.read_bytes())
        bind(target, hashes[str(p)])
    result = {'identity': 'r17-inspector-field-draft-delivery/1',
              'status': 'SCOPED_INSPECTOR_DRAFT_DELIVERY_VERIFIED',
              'baseline': str(baseline / 'result.json'), 'baselineFailures': 4,
              'controls': str(control / 'result.json'), 'controlledPasses': 13,
              'workbenchGate': str(gate_path), 'workbenchObservations': str(raw_path),
              'workbenchPresets': 3, 'savedTransactions': transactions, 'prepared': str(prepared_path),
              'retainedFailedAttempts': retained_failures,
              'history': [
                  'Two initial controlled actor launches deadlocked before app readiness. Both null exits and no-case outputs remain; the first wrapper incorrectly returned zero. Neither is product baseline evidence. app.whenReady().then and strict exit comparison corrected the actor.',
                  'Original full-Workbench actor omitted activation of the scene tab; all three cases failed. Corrected actor first assumed a preexisting AI proposal audit, then used the wrong audit store; both three-case failures remain. Human scene mutations use workspace-history.json transaction entries. No production transaction path was changed.',
                  'Initial production lint found an unused replaced helper and overly broad string coercion; both fixed. Current production lint and repository type check passed.'
              ],
              'verificationCommands': [
                  {'command': 'node node_modules/oxlint/bin/oxlint studio/electron/renderer/ComponentFieldEditor.tsx studio/electron/renderer/Workbench.tsx', 'toolChunk': '190806', 'exitCode': 0},
                  {'command': 'node node_modules/typescript/bin/tsc --noEmit', 'toolChunk': '0e0429', 'exitCode': 0}
              ],
              'limits': 'Controlled resource/color/IME/conflict/failure cases plus real Workbench transform, physics mass, UI text and audio bus fields. Does not establish every domain Inspector, AI conversation, model rendering, runtime/performance qualification or round acceptance. The neutral 3D/mixed fixture has an unavailable model preview; this run checks authoring with runtime stopped.',
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'hashes': hashes}
    path = out / 'record.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(path), 'sha256': sha(path), 'bindings': len(hashes),
                      'transactions': len(transactions), 'status': result['status']}))


if __name__ == '__main__':
    main()
