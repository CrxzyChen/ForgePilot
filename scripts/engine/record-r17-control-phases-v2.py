"""Verify full wire semantics, approval audit and per-class regression samples."""
import argparse
import hashlib
import json
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--source', required=True)
parser.add_argument('--bundled', required=True)
args = vars(parser.parse_args())

def path(p): return ROOT / p
def read(p): return json.loads(path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(path(p).read_bytes()).hexdigest()
def digest(value): return hashlib.sha256(value.encode('utf8')).hexdigest() if value is not None else None
def ref(p): return dict(path=str(path(p).resolve()), sha256=sha(p))

parent = ROOT / 'artifacts/engine-functional/r17-control-phase-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
fixture = read('artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json')
all_groups, audits, cold, scoped_reuse = [], [], [], []
for mode, receipt in args.items():
    report = read(receipt)
    assert report['status'] == 'PASS' and len(report['cases']) == 4
    assert report['failures'] == report['skips'] == report['changedInputs'] == []
    assert all(c['status'] == 'PASS' for c in report['cases'])
    for p, h in {**report['hashes'], **report['artifactHashes']}.items():
        if sha(p) == h: continue
        # The source actor passed before correcting ONLY the never-executed bundled binary paths.
        assert mode == 'source' and path(p).resolve() == path('scripts/engine/measure-r17-control-phases-v2.mjs').resolve(), p
        snapshot = Path('artifacts/engine-functional/r17-control-phase-baseline/run-KEQA5i/actor-source-epoch.mjs')
        assert sha(snapshot) == h
        before = path(snapshot).read_text(encoding='utf8')
        for name in ['kernelctl', 'game-runtime', 'ai-game-player']:
            before = before.replace("join(app,'bin/" + name + ".exe')", "join(app,'target/debug/" + name + ".exe')")
        assert before == path(p).read_text(encoding='utf8'), 'No change to measured source execution allowed'
        scoped_reuse.append(dict(mode=mode, originalActor=ref(snapshot), currentActor=ref(p), reason='Only three binary paths in inactive bundled branch corrected to match actual verified desktop build layout. Source branch and all assertions unchanged.'))
    raw_path = next(p for p in report['artifactHashes'] if p.endswith('samples.json'))
    raw = read(raw_path)
    run_root = path(raw_path).parent
    assert len(raw['journeys']) == 12
    for preset in ['2d', '3d', 'mixed']:
        seed = next(s for s in fixture['presets'] if s['preset'] == preset)
        # Replay wire-visible exact source hashes, independent of actor assertions.
        state = dict(seed['sourceHashes'])
        transcript = run_root / f'{preset}-wire.jsonl'
        replies = [json.loads(line) for line in transcript.read_text(encoding='utf8').splitlines()]
        assert len({r['id'] for r in replies}) == len(replies)
        requests = [s for s in raw['samples'] if s['preset'] == preset and s['kind'] == 'request']
        assert len(replies) == len(requests)
        applied, queries = [], 0
        for row, sample in zip(replies, requests):
            assert not row.get('error') and not row['result'].get('isError')
            value = row['result']['structuredContent']
            assert sample['status'] == 'PASS' and sample['ms'] >= 0
            assert math.isclose(sample['ms'], sample['end'] - sample['start'], abs_tol=1e-7)
            if sample['name'] == 'project.read_file':
                assert value['path'] == 'scenes/main.game.json'
                assert digest(value['source']) == value['hash'] == state[value['path']]
                queries += 1
            elif sample['name'] == 'change.apply':
                assert value['status'] == 'applied'
                for f in value['files']:
                    assert state.get(f['path']) == f['beforeHash'], f['path']
                    if f['afterHash'] is None: state.pop(f['path'], None)
                    else: state[f['path']] = f['afterHash']
                applied.append(value)
        assert queries == 33 and len(applied) == 64
        assert state == seed['sourceHashes'], 'Complete addressed inverse must restore seed bytes'
        audit_path = run_root / preset / 'mcp/.aigame/audit.jsonl'
        audit_copy = out / f'{mode}-{preset}-audit.jsonl'
        audit_copy.write_bytes(audit_path.read_bytes())
        events = [json.loads(line) for line in audit_copy.read_text(encoding='utf8').splitlines()]
        for p in applied:
            found = [e for e in events if e.get('action') == 'changeset.apply' and e.get('changeId') == p['id']]
            assert len(found) == 1 and found[0]['status'] == 'ok'
            event = found[0]
            assert event['proposalHash'] == p['proposalHash']
            assert event['approvalAuthority']['kind'] == 'codex'
            assert event['approvalAuthority']['proposalHash'] == p['proposalHash']
            assert event['approvalHash'] == p['approval']['contentHash']
        audits.append(dict(mode=mode, preset=preset, exactQueries=queries, exactApplyAndRestore=64, finalSourceRestored=True, audit=ref(audit_copy)))
        for phase, count in [('warm', 8), ('measured', 24)]:
            for kind in ['query', 'proposal', 'apply', 'forward', 'restore']:
                selected = [s for s in raw['samples'] if s['preset'] == preset and s['phase'] == phase and s['kind'] == kind]
                assert len(selected) == count and all(s['status'] == 'PASS' for s in selected)
                values = sorted(s['ms'] for s in selected)
                g = next(g for g in raw['groups'] if (g['preset'], g['phase'], g['kind']) == (preset, phase, kind))
                assert g['n'] == count and g['p95'] == values[math.ceil(count * .95)-1]
                assert g['p50'] == values[math.ceil(count * .5)-1] and g['max'] == values[-1]
                assert g['exceedanceCount'] == sum(v > 1000 for v in values)
        cold += [dict(mode=mode, **s) for s in raw['samples'] if s['preset'] == preset and s['kind'] == 'cold-launch-first-result']
    all_groups += raw['groups']

script = 'scripts/engine/measure-r17-control-phases-v2.mjs'
lint = subprocess.run([shutil.which('node'), 'node_modules/oxlint/bin/oxlint', script], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
lint_path = out / 'lint.json'
lint_path.write_text(json.dumps(dict(exitCode=lint.returncode, stdout=lint.stdout, stderr=lint.stderr, source=ref(script)), indent=2), encoding='utf8')
assert lint.returncode == 0
failed_path = Path('artifacts/engine-functional/R17/P88-01-control-phase-baseline-v2/run-UPcG3V/result.json')
failed = read(failed_path)
failed_actor = Path('artifacts/engine-functional/r17-control-phase-baseline/run-NgLMWY/failed-actor.mjs')
assert failed['status'] == 'FAIL' and sha(failed_actor) == failed['hashes'][script]
targets = [g for g in all_groups if g['phase'] == 'measured' and g['kind'] in ['query', 'forward', 'restore']]
record = dict(
    identity='r17-control-phase-record/2', status='BASELINE_RECORDED_AND_INDEPENDENTLY_VERIFIED',
    policy=ref('docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'), profile=ref('docs/testing/R17-CONTROL-PHASE-BASELINE-v2.json'),
    receipts={k: ref(v) for k, v in args.items()}, recorder=ref(Path(__file__)), lint=ref(lint_path), scopedReuse=scoped_reuse,
    preservedObserverFailure=dict(receipt=ref(failed_path), source=ref(failed_actor), reason='Original actor passed proposalHash instead of required expectedProposalHash to propose_rollback; product correctly rejected. Only the observer argument was corrected.'),
    functional=dict(status='PASS_SCOPED', forwardOperations=144, warmOperations=48, addressedInverseOperations=192, exactWireAndAudit=audits),
    workloadCapacity=dict(status='SCOPED_ONLY', source5Fixture=True, completeReview=True, arbitraryProjectCapacity='NOT_RUN'),
    regression=dict(groups=all_groups, measuredTargetsWithinBudget=all(g['budgetStatus']=='WITHIN_TARGET' for g in targets), coldLaunchToFirstResult=cold, budgetMs=1000, oldFailuresRewritten=False),
    performanceQualification=dict(status='NOT_RUN', internalQueueModuleSourceExecutionPartition='NOT_RUN', controlAndChildMemory='NOT_RUN', policy100SamplesThreeRuns='NOT_RUN', humanDesktop='NOT_RUN', buildReplayClasses='NOT_RUN'),
    diagnostics=['Exact public request phases include actual worker startup and complete review; internal critical-path partition remains missing.', 'Transcript persistence, parsing and source/hash assertions add observer work; none is subtracted. Source and bundled groups remain separate.'],
    next='Use these fixed public-phase baselines to select actual over-target work. Add internal phase and coherent control/child ownership observations, then execute the policy8warm/100samples/3independent-runs profiles without replacing the original regression or source-mode failures.',
    formalAdmission=False, formalProgress=dict(accepted=33, total=48), qualification='NOT_RUN',
)
target = out / 'record.json';target.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes();(out/'status-before.json').write_bytes(before)
status = json.loads(before);status['currentControlPhaseBaseline'] = ref(target)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(target), regressionTargetsWithinBudget=record['regression']['measuredTargetsWithinBudget'], formalProgress='33/48')))
