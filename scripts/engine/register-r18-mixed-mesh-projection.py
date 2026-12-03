"""Register the verified shared projection fix without granting round qualification."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    path = Path(path).resolve()
    return {'path': str(path), 'sha256': sha(path)}


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


source = ROOT / 'studio/presentation/native-render-projection.ts'
frozen_path = ROOT / 'artifacts/engine-functional/r18-mixed-mesh-projection/run-n9FGAP/frozen.json'
frozen = read(frozen_path)
assert sha(frozen['source']['snapshot']) == frozen['source']['sha256']
assert sha(source) == '40d0c8b91a3baa27b7b49259ae3f359c8a37d35a24bb84902adc0080f2762991'
old = Path(frozen['source']['snapshot']).read_text(encoding='utf-8')
before = '        if (this.#renderSelection && this.#definition.space === "3d" &&'
after = ('        // A mixed scene may contain an independently admitted 3D-only mesh.\n'
         '        // Dual-space parts and changed render sources still require full conversion.\n'
         '        if (this.#renderSelection &&\n'
         '            (this.#definition.space === "3d" || this.#definition.space === "mixed") &&')
assert old.count(before) == 1 and source.read_text(encoding='utf-8') == old.replace(before, after)
gate_paths = [ROOT / 'artifacts/engine-functional/R18/mixed-mesh-projection-baseline/run-QZZECI/result.json',
              ROOT / 'artifacts/engine-functional/R18/mixed-mesh-projection/run-MSXHh4/result.json']
gates = list(map(read, gate_paths))
for index, gate in enumerate(gates):
    assert gate['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    assert len(gate['cases']) == 2 and all(c['status'] == 'PASS' for c in gate['cases'])
    for path, digest in (gate['hashes'] | gate['artifactHashes']).items():
        if index == 0 and Path(path).resolve() == source:
            assert digest == frozen['source']['sha256']
        else:
            assert sha(path) == digest, path
    assert gate['cases'][0]['details']['sourceTicks'] == 144
    assert gate['cases'][1]['details']['comparisons'] == 17
work = gates[1]['cases'][0]['details']['work']
assert work == {'candidateReads': 18435, 'originalReads': 92163}
phase_path = ROOT / 'artifacts/engine-functional/r18-studio-phases/prepared-EU9iHL/review.json'
prior_phase_path = ROOT / 'artifacts/engine-functional/r18-studio-phases/release-runtime-jcleiuem/review.json'
phase, prior_phase = read(phase_path), read(prior_phase_path)
assert sha(phase_path) == '4513640a3766c28cba2ef70858d59af6394e11f383adf49688827bd3d2d35745'
assert sha(prior_phase_path) == '172d8167762f9785e763f1aff4b75d37744c1d307232cb11602b126ac7556fd0'
assert phase['status'] == 'VERIFIED_DIAGNOSTIC_ONLY'
for path, digest in phase['bindings'].items():
    assert sha(path) == digest, path
raw_path = ROOT / 'artifacts/engine-functional/r18-studio-phases/preflight-vt7cwJ/observations.json'
row = read(raw_path)['rows'][0]
assert row['sourcePreserved'] and row['applicationExit'] == {'code': 0, 'signal': None}
assert row['allObservedRetirement'] == {'checked': 38, 'alive': []}
assert len(row['events']) == 5 and all(e['status'] == 'PASS' for e in row['events'])
assert sha(row['endImage']['path']) == row['endImage']['sha256']
out = Path(tempfile.mkdtemp(prefix='verified-', dir=frozen_path.parent.parent))
snapshot = out / 'native-render-projection.ts'
shutil.copyfile(source, snapshot)
record = {
    'identity': 'r18-mixed-mesh-projection-fix/1', 'status': 'VERIFIED_FUNCTIONAL_AND_WORK_REDUCTION',
    'originalCases': ['P91-01-C1', 'P91-01-C3', 'P91-02-C1', 'P92-01-C4'],
    'qualification': 'NOT_RUN', 'originalCasesCompletedByThisRecord': [], 'formalTasksPromoted': 0,
    'sourceChange': {'path': str(source), 'beforeSha256': frozen['source']['sha256'],
                     'afterSha256': sha(source), 'snapshot': ref(snapshot), 'review': 'Only existing reuse eligibility expands to mixed3D-only mesh parts; static-source/dual-space/light/camera guards unchanged.'},
    'bindings': [ref(p) for p in [Path(__file__), frozen_path, *gate_paths, phase_path, prior_phase_path, raw_path]],
    'validation': {'nativeTicks': 144, 'completeProjectionComparisons': 145,
                   'invalidationComparisons': 17, 'componentReads': work,
                   'actualStudioRecoveryEvents': 5, 'observedOwnersRetired': 38,
                   'targetedOxlintExitCode': 0, 'finalImageInspected': row['endImage']},
    'diagnosticTiming': {
        'projectionMedianBeforeMs': prior_phase['workerSingleTickPhases']['projection']['p50Ms'],
        'projectionMedianAfterMs': phase['workerSingleTickPhases']['projection']['p50Ms'],
        'advanceMedianBeforeMs': prior_phase['phases']['advanceTotal']['p50Ms'],
        'advanceMedianAfterMs': phase['phases']['advanceTotal']['p50Ms'],
        'scope': 'Separate fixed-window instrumented runs, Release runtime/Player and unchanged development helpers. Uncalibrated observer; no full Release Studio,720p frame/input or60Hz qualification.'},
    'historicalApplicability': 'Previous six durations, delivery matrix and journey artifacts retain their bound source revision. This record reviews the single shared source delta and covers current mixed projection and five preview recovery paths; it does not rebind all historical artifacts to current source or replace final qualification.',
    'nextAction': 'Attribute current UI-publication wait on ordinary Studio path before another product edit; preserve delivery ordering, bounded queues, stale-session rejection and failure/retirement behavior. Existing numeric/device/memory requirements remain.'
}
path = out / 'record.json'
write(path, record)
entry = ref(path)
queue_path = ROOT / 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
queue = read(queue_path)
queue['currentMixedMeshProjectionFix'] = entry
queue['queue'][0]['firstAction'] = 'mixed场景投影复用已修复并完成原转换器对照、工作量及实际Studio恢复验证；下一步定位UI发布等待，保持有界、顺序及失败退休语义。历史长测与交付报告保留原修订，最终资格按稳定版本重核受影响范围。'
queue['queue'][1]['firstAction'] = record['nextAction']
write(queue_path, queue)
status_path = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'
status = read(status_path)
status['currentMixedMeshProjectionFix'] = entry
status['currentSourceApplicabilityDelta'] = {'status': 'SHARED_PROJECTION_CHANGE_SCOPED_REVIEW',
    'evidence': entry, 'affectedSource': record['sourceChange'],
    'historicalEvidence': record['historicalApplicability'], 'wholeCurrentDeliveryMatrixReassembled': False,
    'newFormalAcceptance': False}
status['currentOriginalCriteriaSummary']['sourceApplicability'] = '14 executed criteria retain their recorded revisions; the new shared projection delta has scoped functional/work evidence, not blanket current-build or performance requalification.'
write(status_path, status)
print(json.dumps({'evidence': entry, 'validation': record['validation'], 'timing': record['diagnosticTiming']}, ensure_ascii=False))
