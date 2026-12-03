"""Execute P92-02-C3 provenance and source applicability, without qualification."""
import collections
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import tempfile
import sys
from r18_evidence_links import addressed, links, resolve_path, input_targets

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-evidence-acceptance'
PROFILE = ROOT / 'docs/testing/R18-EVIDENCE-ACCEPTANCE-v3.json'
HELPER = ROOT / 'scripts/engine/check-r17-evidence-acceptance.py'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    spec = importlib.util.spec_from_file_location('existing_report_grammar', HELPER)
    grammar = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(grammar)
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    state_path = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'
    snapshot = out / 'status-snapshot.json'
    snapshot.write_bytes(state_path.read_bytes())
    state = read(snapshot)
    contract_path = ROOT / 'docs/design/R18-COMBINED-CONTRACT-v1.json'
    plan_path = ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
    policy_path = ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
    contract, plan, policy = map(read, [contract_path, plan_path, policy_path])
    originals = [{k: c[k] for k in ['id', 'scenario', 'expected']} for c in contract['originalCases']]
    planned = [c for r in plan['rounds'] if r['code'] == 'R18' for t in r['tasks'] for c in t['cases']]
    assert originals == [{k: c[k] for k in ['id', 'scenario', 'expected']} for c in planned]
    assert originals == [{k: c[k] for k in ['id', 'scenario', 'expected']} for c in state['originalCases']]
    assert len(originals) == 24 and all(c['status'] == 'NOT_RUN' for c in planned)
    mapping = next(c for c in policy['caseMapping'] if c['id'] == 'P92-02-C3')
    assert mapping['dimensions'] == ['evidence']
    assert mapping['originalExpected'] == next(c['expected'] for c in originals if c['id'] == mapping['id'])
    assert sum(c['currentExecution']['status'].startswith('PASS') for c in state['originalCases']) == 15
    seed = [Path(__file__).resolve(), HELPER, PROFILE, snapshot, contract_path, plan_path, policy_path]
    seed.append(ROOT / 'scripts/engine/r18_evidence_links.py')
    seed.extend(ROOT / p for p in ['scripts/engine/build-r18-current-release.py', 'scripts/engine/check-r18-host-parity.mjs',
        'docs/testing/R18-EVIDENCE-ACCEPTANCE-v1.json', 'docs/testing/R18-EVIDENCE-ACCEPTANCE-v2.json',
        'artifacts/engine-functional/r18-evidence-acceptance/run-h7ofqgaw/result.json'])
    hashes, stats = {}, {}
    reuse = None
    if len(sys.argv) > 1:
        prior_path = Path(sys.argv[1]).resolve()
        prior = read(prior_path)
        review_path = Path(sys.argv[2]).resolve()
        review = read(review_path)
        assert review['sourceAudit'] == {'path': str(prior_path), 'sha256': sha(prior_path)}
        assert review['status'] == 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE' and len(review['controls']) == 14
        assert prior['status'] == 'READY_FOR_INDEPENDENT_AUDIT'
        stable = 0
        for name, digest in prior['bindings'].items():
            path = Path(name)
            if path.is_file():
                stat = path.stat()
                if [stat.st_size, stat.st_mtime_ns] == prior['fileStats'][name]:
                    hashes[name] = digest; stats[name] = (stat.st_size, stat.st_mtime_ns); stable += 1
        reuse = {'path': str(prior_path), 'sha256': sha(prior_path), 'verification': {'path': str(review_path), 'sha256': sha(review_path)}, 'unchangedBindingsReused': stable,
                 'scope': 'Previous file bytes were independently verified; stable file identity metadata reuses hashes only, not incomplete graph scope or its verdict.'}
        seed.extend([prior_path, review_path])
    for p in seed:
        hashes[str(p)] = sha(p); stats[str(p)] = (p.stat().st_size, p.stat().st_mtime_ns)

    def current(path):
        path = resolve_path(str(path))
        key = str(path)
        if key not in hashes:
            if not path.is_file():
                return None
            stat = path.stat()
            hashes[key] = sha(path)
            stats[key] = (stat.st_size, stat.st_mtime_ns)
        return hashes[key]

    nodes, edges, inputs, issues, addressed_files = {}, [], {}, [], []
    queue = collections.deque([snapshot])
    while queue:
        path = queue.popleft().resolve()
        key = str(path)
        if key in nodes:
            continue
        data = read(path)
        nodes[key] = {'sha256': current(path), 'outcomes': grammar.raw_outcomes(data)}
        for pointer, target, expected in addressed(data):
            actual = current(target)
            addressed_files.append({'from': key, 'pointer': pointer, 'path': str(target), 'sha256': expected, 'currentSha256': actual})
            if actual != expected:
                issues.append({'kind': 'MISSING_OR_CHANGED_ADDRESSED_FILE', 'from': key, 'pointer': pointer, 'path': str(target), 'expected': expected, 'actual': actual})
        for pointer, target, expected in links(grammar, data):
            target, resolution = grammar.resolve_execution_reference(data, path, pointer, target)
            actual = current(target)
            edge = {'from': key, 'pointer': pointer, 'to': str(target), 'declaredSha256': expected,
                    'actualSha256': actual, 'resolution': resolution}
            edges.append(edge)
            if actual is None or expected is not None and actual != expected:
                issues.append({'kind': 'MISSING_OR_CHANGED_REPORT', **edge})
            elif str(target) not in nodes:
                queue.append(target)
        if isinstance(data, dict):
            for field in ['hashes', 'bindings', 'artifactHashes', 'sourceHashes']:
                group = data.get(field)
                if not isinstance(group, dict):
                    continue
                for name, recorded in group.items():
                    if not isinstance(recorded, str) or not re.fullmatch('[0-9a-f]{64}', recorded):
                        continue
                    for bound, resolution in input_targets(data, path, field, name):
                        identity = (str(bound), recorded)
                        if identity not in inputs:
                            actual = current(bound)
                            category = grammar.category(bound)
                            same = recorded == actual
                            inputs[identity] = {'path': str(bound), 'recordedSha256': recorded, 'currentSha256': actual,
                                'category': category, 'applicability': 'EXACT_BYTES_RETAINED' if same else 'HISTORICAL_INPUT_CHANGED_NO_CURRENT_WHOLE_SCOPE_ADMISSION', 'origins': []}
                            if actual is None or category == 'RETAINED_EVIDENCE' and not same:
                                issues.append({'kind': 'MISSING_OR_CHANGED_RETAINED_INPUT', 'input': identity, 'actual': actual})
                        inputs[identity]['origins'].append({'report': key, 'field': field, 'key': name, 'resolution': resolution})
        if len(nodes) % 250 == 0:
            print(json.dumps({'reports': len(nodes), 'queue': len(queue), 'uniqueFiles': len(hashes), 'issues': len(issues)}), flush=True)
    failures = [{'path': p, 'outcomes': n['outcomes']} for p, n in nodes.items()
                if any(n['outcomes'].get(k) for k in ['failures', 'skips', 'error', 'errors', 'failure'])
                or 'FAIL' in str(n['outcomes'].get('status', ''))]
    ledger = {'identity': 'r18-evidence-ledger/1', 'originalCases': originals, 'registeredCases': state['originalCases'],
              'documents': nodes, 'edges': edges, 'inputBindings': list(inputs.values()), 'preservedNonpasses': failures,
              'addressedFiles': addressed_files, 'issues': issues, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    ledger_path = out / 'ledger.json'
    write(ledger_path, ledger)
    # A changed stat is a reason to re-inspect, never a silently updated snapshot.
    unstable = [p for p, stat in stats.items() if not Path(p).is_file() or
                (Path(p).stat().st_size, Path(p).stat().st_mtime_ns) != stat]
    assert not unstable, unstable
    status = 'READY_FOR_INDEPENDENT_AUDIT' if not issues else 'FAIL_EVIDENCE_INTEGRITY'
    result = {'identity': 'r18-evidence-acceptance/1', 'status': status, 'case': 'P92-02-C3',
              'ledger': {'path': str(ledger_path), 'sha256': sha(ledger_path)},
              'snapshot': {'path': str(snapshot), 'sha256': sha(snapshot)},
              'summary': {'originalCases': 24, 'priorScopedCases': 15, 'reports': len(nodes), 'edges': len(edges),
                  'uniqueFiles': len(hashes), 'inputEpochs': len(inputs), 'preservedNonpasses': len(failures),
                  'changedInputEpochs': sum(r['currentSha256'] != r['recordedSha256'] for r in inputs.values()), 'issues': len(issues)},
              'bindings': hashes, 'fileStats': stats, 'reusedFileHashes': reuse, 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': 'Evidence integrity and explicit source-era applicability only. No historical functional/performance result promoted to current admission.'}
    write(out / 'result.json', result)
    print(json.dumps({'result': str(out / 'result.json'), 'status': status, 'summary': result['summary']}), flush=True)
    if issues:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
