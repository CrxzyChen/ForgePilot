"""Readiness inventory only. Hash observations and source drift never admit a case."""
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


cache = {}


def sha(path):
    key = str(Path(path).resolve())
    if key not in cache:
        try:
            h = hashlib.sha256()
            with open(key, 'rb') as f:
                while block := f.read(1024 * 1024):
                    h.update(block)
            cache[key] = h.hexdigest()
        except (OSError, ValueError):
            cache[key] = None
    return cache[key]


status_path = Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json')
plan_path = Path('docs/design/ENGINE-FUNCTIONAL-PLAN.json')
policy_path = Path('docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json')
status, plan, policy = map(read, [status_path, plan_path, policy_path])
assert plan['identity'] == 'engine-functional-r11-r18/1'
assert (plan['fixedTaskCount'], plan['fixedCaseCount']) == (48, 192)
assert policy['identity'] == 'engine-acceptance-policy/2'
assert len(status['cases']) == 24 and len({c['id'] for c in status['cases']}) == 24
base = Path('artifacts/engine-functional/r17-acceptance-readiness-v2')
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='inventory-', dir=base))
snapshot = out / 'input-status.json'
snapshot.write_bytes(status_path.read_bytes())
names = sorted({name for c in status['cases'] for name in c['support']})
supports = {}
for name in names:
    s = status['support'][name]
    path = s['receipt']
    actual = sha(path)
    item = {'receipt': path, 'expectedSha256': s['receiptSha256'], 'actualSha256': actual,
            'referenceMatches': actual == s['receiptSha256'], 'declaredScope': s.get('scope'),
            'bindingObservations': {}, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    if actual is not None:
        receipt = read(path)
        item['recordedStatus'] = receipt.get('status')
        item['recordedCases'] = [{'id': c['id'], 'status': c['status']} for c in receipt.get('cases', [])]
        item['recordedFailures'] = len(receipt.get('failures', []))
        item['recordedSkips'] = receipt.get('skips', [])
        item['recordedQualification'] = receipt.get('qualification')
        for field in ['hashes', 'artifactHashes', 'bindings', 'sources']:
            mapping = receipt.get(field)
            if not isinstance(mapping, dict) or not mapping or not all(isinstance(h, str) and len(h) == 64 for h in mapping.values()):
                continue
            changed = [{'path': p, 'recorded': h, 'current': sha(p)} for p, h in mapping.items() if sha(p) != h]
            item['bindingObservations'][field] = {'checked': len(mapping), 'matching': len(mapping) - len(changed), 'changedOrMissing': changed}
        item['interpretation'] = 'Declared top-level hash maps only. Changed source requires applicability review; unchanged hashes do not establish untested coverage, all nested receipts, device or performance qualification. Historical baselines and intentional snapshots retain their own epoch.'
    supports[name] = item
cases = []
for c in status['cases']:
    entries = [supports[n] for n in c['support']]
    cases.append({'id': c['id'], 'scenario': c['scenario'], 'requiredResult': c['expected'],
                  'formalStatus': c['formalStatus'], 'support': c['support'],
                  'referenceFailures': [s['receipt'] for s in entries if not s['referenceMatches']],
                  'supportsWithTopLevelBindingDrift': [s['receipt'] for s in entries if any(v['changedOrMissing'] for v in s['bindingObservations'].values())],
                  'coverageConclusion': 'SCOPED_SUPPORT_REQUIRES_ORIGINAL_CASE_ASSEMBLY' if entries else 'NO_CASE_ASSEMBLY_RECEIPT',
                  'qualification': 'NOT_RUN', 'formalAdmission': False})
performance = []
for key in ['currentControlTailMatrix', 'currentNativeLauncherTailMatrix', 'currentMediaMemoryAfterChunks']:
    pointer = status[key]
    r = read(pointer['path'])
    assert sha(pointer['path']) == pointer['sha256']
    performance.append({'key': key, 'receipt': pointer['path'], 'sha256': pointer['sha256'],
                        'recordedStatus': r.get('status'), 'qualification': r.get('qualification'),
                        'missingDimensions': r.get('missingDimensions', []),
                        'currentApplicability': pointer.get('sourceApplicability', 'Recorded source epoch; current whole-entry qualification requires source/runtime applicability review.'),
                        'note': 'Private ordinary packaged entry is measurable without installing or publishing. Unmeasured installation/distribution is a scope limitation, not new authorization or an added task prerequisite.'})
result = {
    'identity': 'r17-acceptance-readiness-v2/1', 'status': 'INCOMPLETE_CASE_ASSEMBLY_AND_PERFORMANCE',
    'kind': 'READ_ONLY_INVENTORY_NOT_EXECUTED_ACCEPTANCE',
    'inputSnapshot': {'path': str(snapshot), 'sha256': sha(snapshot)},
    'sources': {str(p): sha(p) for p in [plan_path, policy_path, Path(__file__)]},
    'cases': cases, 'supports': supports, 'performance': performance,
    'summary': {'originalCases': 24, 'casesWithScopedSupport': sum(bool(c['support']) for c in cases),
                'casesWithoutAssemblyReceipt': [c['id'] for c in cases if not c['support']],
                'selectedSupportReceipts': len(supports), 'referenceFailures': sum(not s['referenceMatches'] for s in supports.values()),
                'supportsWithTopLevelBindingDrift': sum(any(v['changedOrMissing'] for v in s['bindingObservations'].values()) for s in supports.values()),
                'uniqueFilesHashed': len(cache)},
    'nextActions': [
        'Assemble original P87/P88 case coverage using current scoped supplements, explicitly retaining uncovered assertions; do not rerun a whole matrix merely for documentation/source metadata drift.',
        'Assess actual changed runtime/compiler/host entry files in the generated per-receipt drift lists. Reuse unchanged case scope only with an explicit applicability justification.',
        'Complete required v2 human/AI and source/packaged cold/warm query/proposal/apply/restore/build/replay categories, stage attribution, observer equivalence and memory retention calibration. Preserve recorded samples and ALERTs.',
        'Keep P89-02 unaccepted until case assembly and applicable functional/workload/performance dimensions pass. R16 formal dependency and R18 requirements remain separate; second physical audio stays deferred.',
    ],
    'formalProgress': status['formalProgress'], 'qualification': 'NOT_RUN', 'formalAdmission': False,
}
assert result['formalProgress'] == {'accepted': 33, 'total': 48, 'R16': '3/6', 'R17': '0/6'}
(out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(out / 'result.json'), 'sha256': sha(out / 'result.json'), **result['summary']}))
