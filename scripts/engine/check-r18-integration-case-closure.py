"""Close original R18 functional assertions using current executions, not labels."""
import hashlib
import json
from pathlib import Path
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R18-INTEGRATION-CASE-CLOSURE-v1.json'
PRESETS = {'2d', '3d', 'mixed'}
COUNTS = {'2d': 2378, '3d': 3926, 'mixed': 3930}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    profile = read(PROFILE)
    bindings, cache, reviewed = {}, {}, []
    exceptions = {str((ROOT / r['path']).resolve()): r for r in profile['reviewedSourceChanges']}

    def bind(path, expected=None, reuse=False):
        path = str((ROOT / path).resolve())
        if path not in bindings:
            bindings[path] = sha(path)
        actual = bindings[path]
        if expected is not None and actual != expected:
            rule = exceptions.get(path) if reuse else None
            assert rule and expected == rule['before'] and actual == rule['current'], path
            bind(rule['snapshot'], expected)
            item = dict(path=path, before=expected, current=actual, reason=rule['reason'])
            if item not in reviewed:
                reviewed.append(item)
        return path

    def ref(value):
        return read(bind(value['path'], value['sha256']))

    def proof(name):
        if name not in cache:
            value = ref(profile['references'][name])
            assert value['qualification'] == 'NOT_RUN' and value['formalAdmission'] is False
            for field in ['bindings', 'checkedHashes']:
                for p, digest in value.get(field, {}).items():
                    bind(p, digest, reuse=True)
            cache[name] = value
        return cache[name]

    def gate(value, count):
        g = ref(value)
        assert g['status'] == 'PASS' and len(g['cases']) == count
        assert g['failures'] == g['skips'] == g['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in g['cases'])
        for field in ['hashes', 'artifactHashes']:
            for p, digest in g[field].items():
                bind(p, digest, reuse=True)
        return g

    bind(PROFILE); bind(__file__)
    plan = ref(profile['plan'])
    originals = {c['id']: c for r in plan['rounds'] if r['code'] == 'R18' for t in r['tasks'] for c in t['cases']}
    # The source audit is exact, not a directory-wide historical exemption.
    for rule in profile['reviewedSourceChanges']:
        before = Path(bind(rule['snapshot'], rule['before'])).read_text(encoding='utf8')
        after = Path(bind(rule['path'], rule['current'])).read_text(encoding='utf8')
        if rule['kind'] == 'inverse-rejection-audit':
            def outside(text):
                start = text.index('  async proposeRollback(')
                end = text.index('  #propose(', start)
                return text[:start] + '<inverse rejection method>' + text[end:]
            assert outside(before) == outside(after)
        elif rule['kind'] == 'tracked-promise-void-annotations':
            assert after.replace("void enqueue('queue-'+i)", "enqueue('queue-'+i)", 1).replace("void enqueue('replacement')", "enqueue('replacement')", 1) == before
        else:
            assert rule['kind'] == 'initial-controller-parameters'
            assert after.replace(rule['addedBlock'], '', 1) == before

    admission = gate(profile['references']['admission'], 1)
    original_actor = Path(bind('scripts/engine/check-r18-combined-contract.ts')).read_text(encoding='utf8')
    derived_actor = Path(bind('scripts/engine/check-r18-current-combined-admission.ts')).read_text(encoding='utf8')
    start = "  { id: 'P90-01-C3', run() {"
    assert original_actor[original_actor.index(start):original_actor.index("  { id: 'P90-01-C4', run() {")] == derived_actor[derived_actor.index(start):derived_actor.index('], [contractPath,')]
    assert admission['cases'][0]['id'] == 'P90-01-C3'
    admission_paths = [p for p in admission['artifactHashes'] if p.endswith('admission-observations.json')]
    assert len(admission_paths) == 1
    admitted = read(admission_paths[0])
    assert len(admitted) == 3 and {r['preset'] for r in admitted} == PRESETS
    for row in admitted:
        assert row['positiveComponents'] == COUNTS[row['preset']] and row['sourceRestored']
        assert [v['id'] for v in row['negatives']] == ['unknown-manifest', 'unknown-renderer', 'unknown-animation', 'unknown-audio', 'unknown-physics', 'invalid-writable-shape', 'unknown-policy-mode']
        assert all(v['code'].startswith(('NATIVE_', 'PROJECT_')) and v['sourceRestored'] for v in row['negatives'][:6])
        assert row['negatives'][-1]['rejected'] and row['negatives'][-1]['policyUnchanged']
        sdk = row['selectedSdk']
        assert sdk['sdkVersion'] == 'game-sdk/2' and sdk['backend'] == 'game-runtime'
        assert sdk['manifestVersion'] == 'game-project/10' and sdk['state'] == 'selection-checked'
        assert sdk['qualification'] == 'NOT_EVALUATED' and sdk['evidence']['status'] == 'NOT_BOUND'
        if row['preset'] == '2d':
            assert row['twoDimensionalNavigationRejected']
    assert admission['cases'][0]['details']['totalNegatives'] == 23
    assert admission['cases'][0]['details']['unsupportedSdkLeftNoProject']

    def hosts():
        proof('hosts')
        host_profile = read(bind('docs/testing/R18-HOST-PARITY-STUDIO-v1.json'))
        ui_rows = read(bind('artifacts/engine-functional/r18-host-parity-studio/run-ATwlit/observations.json'))
        assert len(ui_rows) == 3 and {r['id'] for r in ui_rows} == PRESETS
        for reference in host_profile['references']:
            row = ref(reference); ui = next(r for r in ui_rows if r['id'] == row['preset'])
            assert row['status'] == ui['status'] == 'PASS'
            assert row['nativeClosed'] and row['mcpClosed'] and row['sourcePreserved'] and ui['sourcePreserved']
            assert row['playerProcess']['exit'] == 0 and row['playerProcess']['signal'] is None
            assert ui['applicationExit'] == {'code': 0, 'signal': None}
            assert row['native'] == row['mcp'] == row['player'] == ui['components']
            assert len(row['native']) == len(row['keys']) == COUNTS[row['preset']]
            assert len({k for k, _ in row['native']}) == COUNTS[row['preset']]
            assert row['frames'] == [[]] + [[dict(action='input:neutral', phase='value', value=t % 5)] for t in range(1, 144)]
            assert row['receipts'][-1]['next_tick'] == ui['final']['tick'] == ui['frame']['tick'] == 144
            for receipts in [row['inputReceipts'], ui['inputReceipts']]:
                assert [r['tick'] for r in receipts] == list(range(1, 144))
            for audit in [row.get('mcpInputAudit', row['mcpFinal'].get('nativeInput')), ui['final']['nativeInput']]:
                assert audit['applied'] == 143 and audit['queued'] == audit['inFlight'] == 0
            for root in row['roots'].values():
                for p, digest in row['sourceHashes'].items():
                    bind(Path(root) / p, digest)
                sdk_source = Path(root) / 'scripts/combined.ts'
                assert "from '@aigame/sdk'" in Path(bind(sdk_source)).read_text(encoding='utf8')
        windows = proof('windows')
        assert len(windows['windows']) == 6
        for window in windows['windows']:
            row = ref(window['raw'])
            assert row['status'] == 'PASS' and row['process']['exit'] == 0
            assert row['report']['renderer'] == 'wgpu-surface' and row['report']['capturedGpuFrame']
            assert row['report']['ticksExecuted'] == 144 and row['report']['framesPresented'] == 4
        return dict(presets=3, ordinaryPaths=4, logicalTicks=1728, componentCounts=COUNTS, actualPlayerWindows=6, currentNegativeSelections=23)

    def failures():
        recovery = proof('recovery')
        assert len(recovery['rows']) == 6
        for cell in recovery['rows']:
            row = ref(cell['evidence'])
            assert row['closed'] and row['stopped']['status'] == 'stopped' and row['before'] == row['after']
            assert row['first']['sessionId'] == row['preflightPreserved']['sessionId']
            assert row['first']['tick'] == row['preflightPreserved']['tick'] == 1
            assert row['failedOwner']['status'] == 'failed' and row['failedOwner'].get('sessionId') is None and row['failedOwner']['observation'] is None
            assert len({row['first']['sessionId'], row['recovered']['sessionId'], row['revised']['sessionId'], row['finalTrace']['sessionId']}) == 4
            assert row['initialTrace']['observation']['components'] == row['finalTrace']['observation']['components']
            assert row['originalLogSha256'] == row['finalLogSha256']
            codes = [r['result']['code'] for r in row['requests'] if r['error']]
            for code, count in [('NATIVE_INPUT_LOG_REVISION_CONFLICT', 4), ('NATIVE_RESOURCE_HASH_MISMATCH', 2), ('RUNTIME_CHECKPOINT_CONFLICT', 1)]:
                assert codes.count(code) == count
        queue = gate(recovery['evidence']['cancellation'], 2)
        for case in queue['cases']:
            d = case['details']
            assert d['capacity'] == 16 and d['concurrency'] == 2 and d['actualPreparations'] == 4 and d['recoveryResults'] == 2
            assert all(d[k] for k in ['queuedCancellation', 'retiredResultsRejected', 'foreignCancellationRejected', 'sourcePreserved'])
        queue_raw = [p for p in queue['artifactHashes'] if p.endswith(('3d.json', 'mixed.json'))]
        assert len(queue_raw) == 2
        for p in queue_raw:
            row = read(p)
            assert row['status'] == 'PASS' and row['sourcePreserved']
            assert row['calls'] == row['completed'] == 4 and row['recoveryResults'] == 2
            for key, message in [('overload', 'queue is full'), ('duplicate', 'already active'), ('queuedCancel', 'cancelled')]:
                assert row[key]['status'] == 'rejected' and row[key]['code'] == 'MODEL_IMPORT_PREVIEW_REQUEST'
                assert message in row[key]['message']
            assert len(row['rejected']) == 19
            assert all(r['status'] == 'rejected' and r['code'] == 'MODEL_IMPORT_PREVIEW_REQUEST' for r in row['rejected'])
        windows = proof('windows')
        for cell in windows['workers']:
            row = ref(cell['raw'])
            assert row['status'] == 'PASS' and row['busyRejected'] and row['sourcePreserved']
            assert len(row['boundaryWitnesses']) == len(row['cancellations']) == len(row['recoveries']) == 2
            assert all(w['bytes'] > 0 and w['pid'] > 0 for w in row['boundaryWitnesses'])
            assert all(c['code'] == 'MODEL_IMPORT_PREVIEW_CANCELLED' and c['closedConfirmed'] for c in row['cancellations'])
            assert all(r['defaultWorker'] and r['closedConfirmed'] and r['actorCount'] == 32 for r in row['recoveries'])
        authoring = proof('authoringFailures'); ag = gate(authoring['report'], 9)
        for p in ag['artifactHashes']:
            row = read(p)
            assert row['status'] == 'PASS' and row['finalSource'] == row['afterBoundary']
            assert row['recoveredSource'] == row['afterBoundary']
            assert row['rejection']['code'] and row['unapprovedAudit']
            if row['mode'] == 'working-cancel':
                assert row['workerRetirementConfirmed']
        restore = proof('restore'); gate(restore['gate'], 3)
        for cell in restore['rows']:
            row = ref(cell['observation']); uninterrupted, reopened = row['rows']
            assert uninterrupted['role'] == 'uninterrupted' and reopened['role'] == 'reopened'
            assert all(r['closed'] and r['processRetired'] for r in row['rows'])
            assert uninterrupted['saved']['final'] == reopened['saved']['final']
            assert len(reopened['negatives']) == 6 and all(n['statePreserved'] for n in reopened['negatives'][:5])
            assert reopened['negatives'][-1]['code'] == 'NATIVE_LIFECYCLE_CLOSED'
        previous = proof('deliveryClosure')
        assert any(c['id'] == 'P92-01-C2' and c['status'] == 'PASS_FROZEN_FUNCTIONAL_SCOPE' for c in previous['cases'])
        return dict(currentNegativeSelections=23, unboundDeliveryDeclarations=3, sourceResourceSessions=24, queueCapacity=16,
                    realResourceReadBoundaryCancels=4, realApprovalCancellationCells=3, approvalFailureCells=9,
                    completeSaveFailureScenarios=18, missingDeliveryMeaning='Selection explicitly remains NOT_BOUND/NOT_EVALUATED; never grants installed host or performance qualification.')

    def public_paths():
        result = hosts(); previous = proof('deliveryClosure')
        assert previous['failures'] == previous['skips'] == []
        assert {c['id'] for c in previous['cases'] if c['status'] == 'PASS_FROZEN_FUNCTIONAL_SCOPE'} == {'P91-01-C1', 'P92-01-C2'}
        return dict(**result, reviewedWorkbenchChanges=72, fullHumanMcpSourceOracles=3,
                    scope='Ordinary SDK source, actual public Studio commands, production MCP and packaged Player. No headless substitution for the separately bound actual window checks; numerical observer equivalence remains P91-02/P92-01-C4.')

    cases = []
    for case_id, check in zip(profile['caseIds'], [failures, public_paths, hosts], strict=True):
        try:
            cases.append({**originals[case_id], 'status': 'PASS_FROZEN_FUNCTIONAL_SCOPE', 'details': check()})
        except Exception:
            cases.append({**originals[case_id], 'status': 'FAIL', 'error': traceback.format_exc()})
    base = ROOT / 'artifacts/engine-functional/r18-integration-case-closure'; base.mkdir(exist_ok=True)
    path = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'result.json'
    failed = [c['id'] for c in cases if c['status'] == 'FAIL']
    result = dict(identity='r18-integration-case-closure/1', status='FAIL' if failed else 'PASS_SELECTED_FUNCTIONAL_CASES',
                  cases=cases, failures=failed, skips=[], reviewedSourceChanges=reviewed, bindings=bindings,
                  execution='CURRENT_AFFECTED_ADMISSION_AND_BOUND_RAW_ASSERTION_REEVALUATION', references=profile['references'],
                  retainedVerifierFailure=profile['retainedVerifierFailure'],
                  qualification='NOT_RUN', formalAdmission=False, formalTasksPromoted=0,
                  limits=['Long-time stability, numeric methods/observer/Release qualification and deferred physical devices remain their original cases.',
                          'Source inverse does not establish solver or external-I/O rollback. Resource interruption covers the actual reading boundary, not every nested native I/O operation.',
                          'All referenced historical failures remain failures; only declared current case scopes close.'])
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(path=str(path), sha256=sha(path), bindings=len(bindings),
                         cases=[dict(id=c['id'], status=c['status'], error=c.get('error')) for c in cases]), ensure_ascii=False))
    if failed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
