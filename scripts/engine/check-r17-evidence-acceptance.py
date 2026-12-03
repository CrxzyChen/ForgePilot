"""P89-02-C3: execute provenance/applicability assertions, not functional qualification."""
import collections
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-EVIDENCE-ACCEPTANCE-v1.json'
BASE = ROOT / 'artifacts/engine-functional/r17-evidence-acceptance/baseline-6s2xlf7b'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(value, code):
    if not value:
        raise ValueError(code)


def raw_outcomes(data):
    # Preserve complete case objects, not merely PASS counts; retain absent fields as absent.
    if not isinstance(data, dict):
        return {'rawDocument': data, 'classification': 'NON_OBJECT_DOCUMENT_NOT_ASSUMED_CASE_REPORT'}
    fields = ['cases', 'status', 'failures', 'skips', 'changedInputs', 'error', 'failure', 'errors', 'qualification', 'scope']
    return {key: data[key] for key in fields if key in data}


def reference(value):
    if not isinstance(value, str) or not value.lower().endswith('.json'):
        return None
    path = (ROOT / value).resolve()
    return path if path.is_relative_to(ROOT / 'artifacts') and path.name in {
        'result.json', 'record.json', 'budget-report.json', 'baseline.json', 'calibration-decision.json'} else None


def links(value, pointer=''):
    excluded = {'hashes', 'bindings', 'sources', 'copied', 'sourceHashes', 'artifactHashes',
                'sourceSnapshots', 'sourceBindings', 'currentHashes', 'files', 'observations', 'rows', 'samples'}
    if isinstance(value, dict):
        for key, item in value.items():
            if key in excluded:
                continue
            at = pointer + '/' + key.replace('~', '~0').replace('/', '~1')
            path = reference(item)
            if path:
                expected = value.get('receiptSha256') if key == 'receipt' else value.get('sha256') if key == 'path' else None
                yield at, path, expected if isinstance(expected, str) and re.fullmatch('[a-f0-9]{64}', expected) else None
            elif isinstance(item, (dict, list)):
                yield from links(item, at)
    elif isinstance(value, list):
        for i, item in enumerate(value):
            path = reference(item)
            if path:
                yield pointer + '/' + str(i), path, None
            elif isinstance(item, (dict, list)):
                yield from links(item, pointer + '/' + str(i))


def category(path):
    rel = path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else path.as_posix()
    if path.is_relative_to(ROOT / 'artifacts'):
        return 'RETAINED_EVIDENCE'
    if path.suffix.lower() in {'.exe', '.dll', '.node', '.wasm'}:
        return 'EXECUTABLE_OR_RUNTIME_BINARY'
    if rel.startswith('sdk/'):
        return 'SDK'
    if rel.startswith(('scripts/', 'node_modules/')) or path.name in {'package.json', 'package-lock.json', 'Cargo.lock'}:
        return 'TOOL_OR_DEPENDENCY'
    if rel.startswith(('templates/', 'schemas/', 'third-party/')):
        return 'PROJECT_FIXTURE_OR_CONTENT_CONTRACT'
    return 'SOURCE_OR_METHOD'


def resolve_execution_reference(document, origin, pointer, target):
    parts = pointer.split('/')[1:]
    value = document
    for part in parts:
        part = part.replace('~1', '/').replace('~0', '~')
        value = value[int(part)] if isinstance(value, list) else value[part]
    if (len(parts) < 6 or parts[0] != 'cases' or parts[2] != 'runs' or
            not isinstance(value, str) or Path(value).is_absolute() or
            not value.replace('\\', '/').startswith('artifacts/capability-evidence-execution/')):
        return target, None
    case = document['cases'][parts[1]]
    execution = case['runs'][int(parts[3])]['execution']
    require(case['version'] == 'capability-acceptance-execution/2' and
            execution['version'] == 'capability-evidence-execution/2', 'UNKNOWN_EXECUTION_REFERENCE_SCOPE')
    entry = Path(execution['entrypoint'])
    require(not entry.is_absolute() and '..' not in entry.parts and len(entry.parts) > 0, 'INVALID_EXECUTION_ENTRY')
    anchor = Path(case['initialInputs'][str(entry)]['file'])
    require(anchor.is_absolute(), 'MISSING_EXECUTION_ROOT_IDENTITY')
    root = anchor
    for _ in entry.parts:
        root = root.parent
    root = root.resolve()
    require(root.is_relative_to(origin.parent) and root != origin.parent and
            (root / entry).resolve() == anchor.resolve(), 'FOREIGN_EXECUTION_ROOT')
    resolved = (root / value).resolve()
    require(resolved.is_relative_to(root / 'artifacts/capability-evidence-execution'), 'ESCAPED_EXECUTION_REFERENCE')
    return resolved, {'kind': 'DECLARED_EXECUTION_ROOT', 'root': str(root),
                      'entrypoint': str(entry), 'anchor': str(anchor), 'originalReference': value}


def validate(report, originals, baseline, expected_nodes, expected_failures):
    require(report['originalCases'] == originals and len(originals) == 24, 'ORIGINAL_CASE_IDENTITY')
    require(report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False, 'FALSE_QUALIFICATION')
    require(set(report['documents']) == set(expected_nodes), 'MISSING_DOCUMENT')
    for name, node in report['documents'].items():
        require(node == expected_nodes[name], 'RAW_OUTCOME_OR_HASH_CHANGED')
    require(report['preservedFailures'] == expected_failures, 'ERASED_PRESERVED_FAILURE')
    expected = [(g['key'], str((ROOT / p).resolve()), h) for g in baseline['groups'] for p, h in g['bindings'].items()]
    require([(r['group'], r['path'], r['recordedSha256']) for r in report['inputBindings']] == expected, 'MISSING_INPUT_BINDING')
    for row in report['inputBindings']:
        require(row['currentSha256'] == baseline['currentHashes'][row['path']] and row['currentSha256'] is not None, 'CURRENT_INPUT_IDENTITY')
        same = row['recordedSha256'] == row['currentSha256']
        require(row['applicability'] == ('EXACT_BYTES_RETAINED' if same else 'HISTORICAL_INPUT_CHANGED_NO_CURRENT_WHOLE_SCOPE_ADMISSION'), 'FALSE_CURRENT_CURRENCY')
        if row['category'] == 'RETAINED_EVIDENCE':
            require(same, 'CHANGED_RETAINED_EVIDENCE')
    require(len(report['selectedTaskCases']) == 20, 'MISSING_SELECTED_CASE')
    for group in baseline['groups']:
        require(group['failures'] == group['skips'] == [] and len(group['cases']) == 4 and
                all(c['status'] == 'PASS' and c.get('details') for c in group['cases']), 'INCOMPLETE_SELECTED_EXECUTION')
        actual = [r['rawCase'] for r in report['selectedTaskCases'] if r['group'] == group['key']]
        require(actual == group['cases'], 'SELECTED_ASSERTION_IDENTITY')
    require(len({r['rawCase']['id'] for r in report['selectedTaskCases']}) == 20 and
            [r['rawCase']['id'] for r in report['selectedTaskCases']] == [c['id'] for c in originals[:20]], 'SELECTED_CASE_COVERAGE')


def main():
    profile, baseline, state = read(PROFILE), read(BASE / 'baseline.json'), read(BASE / 'status-snapshot.json')
    require(sha(BASE / 'baseline.json') == profile['baseline']['sha256'], 'BASELINE_CHANGED')
    contract_path = ROOT / 'docs/design/R17-AUTHORING-CONTRACT-v1.json'
    plan_path = ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
    require(sha(contract_path) == state['contract']['receiptSha256'], 'ORIGINAL_CONTRACT_CHANGED')
    contract = read(contract_path)
    originals = contract['caseParameters']
    if isinstance(originals, dict):
        originals = originals.get('cases', list(originals.values()))
    original_cases = [{k: c[k] for k in ['id', 'scenario', 'expected']} for c in originals]
    planned = [c for r in read(plan_path)['rounds'] if r['code'] == 'R17' for t in r['tasks'] for c in t['cases']]
    require(original_cases == [{k: c[k] for k in ['id', 'scenario', 'expected']} for c in planned] ==
            [{k: c[k] for k in ['id', 'scenario', 'expected']} for c in state['cases']], 'CHANGED_ORIGINAL_REQUIREMENTS')
    require(all(c['status'] == 'NOT_RUN' for c in planned) and
            all(c['formalStatus'] == 'NOT_RUN' and c['formalAdmission'] is False for c in state['cases']), 'FORMAL_STATUS_CHANGED')
    # Refresh hashes rather than trusting a baseline's source-currency labels.
    measured = {}
    for name, digest in baseline['currentHashes'].items():
        require(Path(name).is_file(), 'MISSING_BOUND_INPUT:' + name)
        measured[name] = sha(name)
        require(measured[name] == digest, 'INPUT_CHANGED_AFTER_BASELINE:' + name)
    nodes, edges, missing, mismatches = {}, [], [], []
    graph_hashes = dict(measured)
    def graph_sha(path):
        key = str(path)
        if key not in graph_hashes:
            graph_hashes[key] = sha(path)
        return graph_hashes[key]
    queue = collections.deque([BASE / 'status-snapshot.json'])
    for g in baseline['groups']:
        require(sha(g['receipt']['path']) == g['receipt']['sha256'], 'SELECTED_RECEIPT_CHANGED')
        queue.append(Path(g['receipt']['path']))
    while queue:
        path = queue.popleft().resolve()
        key = str(path)
        if key in nodes:
            continue
        require(path.is_file(), 'MISSING_REGISTERED_REPORT:' + key)
        data = read(path)
        nodes[key] = {'sha256': graph_sha(path), 'identity': data.get('identity', data.get('version')) if isinstance(data, dict) else None,
                      'outcomes': raw_outcomes(data), 'executionApplicability': 'ORIGINAL_RECORDED_SCOPE_NOT_AUTOMATIC_CURRENT_ADMISSION'}
        for pointer, target, expected in links(data):
            target, resolution = resolve_execution_reference(data, path, pointer, target)
            if not target.is_file():
                missing.append({'from': key, 'pointer': pointer, 'to': str(target), 'declaredSha256': expected})
                continue
            actual = graph_sha(target)
            if expected is not None and actual != expected:
                mismatches.append({'from': key, 'pointer': pointer, 'to': str(target), 'declaredSha256': expected, 'actualSha256': actual})
            edges.append({'from': key, 'pointer': pointer, 'to': str(target), 'declaredSha256': expected,
                          'actualSha256': actual, 'resolution': resolution})
            if str(target) not in nodes:
                queue.append(target)
        if len(nodes) % 250 == 0:
            print(json.dumps({'reportsRead': len(nodes), 'pending': len(queue)}), flush=True)
    if missing or mismatches:
        out = Path(tempfile.mkdtemp(prefix='incomplete-', dir=BASE.parent))
        result = {'identity': profile['identity'], 'status': 'FAIL_MISSING_REGISTERED_REFERENCES',
                  'missingReferences': missing, 'hashMismatches': mismatches, 'reportsRead': len(nodes),
                  'qualification': 'NOT_RUN', 'formalAdmission': False,
                  'script': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)}}
        (out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(json.dumps({'failureReport': str(out / 'result.json'), 'missingReferences': missing, 'hashMismatches': mismatches}), flush=True)
        raise ValueError('MISSING_REGISTERED_REFERENCES')
    preserved = []
    for item in state['preservedFailures']:
        path = (ROOT / item['receipt']).resolve()
        require(str(path) in nodes and nodes[str(path)]['sha256'] == item['receiptSha256'], 'PRESERVED_FAILURE_MISSING')
        preserved.append({'reference': item, 'raw': nodes[str(path)]['outcomes']})
    inputs, selected = [], []
    for group in baseline['groups']:
        for name, digest in group['bindings'].items():
            path = (ROOT / name).resolve()
            actual = measured[str(path)]
            inputs.append({'group': group['key'], 'path': str(path), 'category': category(path),
                           'recordedSha256': digest, 'currentSha256': actual,
                           'applicability': 'EXACT_BYTES_RETAINED' if actual == digest else 'HISTORICAL_INPUT_CHANGED_NO_CURRENT_WHOLE_SCOPE_ADMISSION'})
        for case in group['cases']:
            selected.append({'group': group['key'], 'rawCase': case,
                             'applicability': 'HISTORICAL_SCOPED_EXECUTION_WITH_EXPLICIT_INPUT_REVIEW'})
    report = {'identity': profile['identity'], 'case': profile['case'], 'originalCases': original_cases,
              'selectedTaskCases': selected, 'documents': nodes, 'edges': edges,
              'inputBindings': inputs, 'preservedFailures': preserved,
              'qualification': 'NOT_RUN', 'formalAdmission': False,
              'remaining': ['P89-02-C1 functional whole-round current applicability', 'P89-02-C2 numerical qualification',
                            'P89-02-C4 formal delivery closure', 'R16 formal dependency'],
              'exclusions': [], 'scope': profile['scope'], 'limits': profile['limits']}
    validate(report, original_cases, baseline, nodes, preserved)
    # Independent raw re-read protects against case/failure/skip loss during projection.
    for path, node in nodes.items():
        data = read(path)
        require(sha(path) == node['sha256'] and raw_outcomes(data) == node['outcomes'], 'RAW_RECHECK_FAILED')
    controls = []
    changed_index = next(i for i, r in enumerate(inputs) if r['recordedSha256'] != r['currentSha256'])
    failed_node = next(k for k, v in nodes.items() if v['outcomes'].get('status') == 'FAIL')
    skipped_node = next((k for k, v in nodes.items() if v['outcomes'].get('skips')), None)
    mutations = [
        ('missing-original-case', lambda d: d['originalCases'].pop(), 'ORIGINAL_CASE_IDENTITY'),
        ('missing-selected-assertion', lambda d: d['selectedTaskCases'].pop(), 'MISSING_SELECTED_CASE'),
        ('erased-historical-failure', lambda d: d['documents'][failed_node]['outcomes'].__setitem__('status', 'PASS'), 'RAW_OUTCOME_OR_HASH_CHANGED'),
        ('dropped-preserved-failure', lambda d: d['preservedFailures'].pop(), 'ERASED_PRESERVED_FAILURE'),
        ('forged-report-hash', lambda d: d['documents'][failed_node].__setitem__('sha256', '0' * 64), 'RAW_OUTCOME_OR_HASH_CHANGED'),
        ('missing-input', lambda d: d['inputBindings'].pop(), 'MISSING_INPUT_BINDING'),
        ('false-current-source', lambda d: d['inputBindings'][changed_index].__setitem__('applicability', 'EXACT_BYTES_RETAINED'), 'FALSE_CURRENT_CURRENCY'),
        ('missing-binary-identity', lambda d: d['inputBindings'][next(i for i, r in enumerate(inputs) if r['category'] == 'EXECUTABLE_OR_RUNTIME_BINARY')].__setitem__('currentSha256', None), 'CURRENT_INPUT_IDENTITY'),
        ('false-qualification', lambda d: d.__setitem__('qualification', 'PASS'), 'FALSE_QUALIFICATION'),
    ]
    if skipped_node:
        mutations.append(('erased-historical-skip', lambda d: d['documents'][skipped_node]['outcomes'].__setitem__('skips', []), 'RAW_OUTCOME_OR_HASH_CHANGED'))
    for name, mutate, code in mutations:
        candidate = copy.deepcopy(report)
        mutate(candidate)
        try:
            validate(candidate, original_cases, baseline, nodes, preserved)
        except ValueError as error:
            require(code in str(error), 'WRONG_NEGATIVE_CONTROL:' + name)
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('ACCEPTED_INVALID_AUDIT:' + name)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE.parent))
    def save(name, value):
        path = out / name
        path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        return {'path': str(path), 'sha256': sha(path)}
    ledger = save('evidence-audit.json', report)
    summary = {'originalCases': len(original_cases), 'selectedExecutedCases': len(selected), 'reports': len(nodes),
               'referenceEdges': len(edges), 'inputBindings': len(inputs), 'uniqueInputs': len(measured),
               'changedBindings': sum(r['recordedSha256'] != r['currentSha256'] for r in inputs),
               'changedCurrentInputs': len({r['path'] for r in inputs if r['recordedSha256'] != r['currentSha256']}),
               'preservedFailureReferences': len(preserved), 'historicalFailReports': sum(n['outcomes'].get('status') == 'FAIL' for n in nodes.values()),
               'reportsWithSkips': sum(bool(n['outcomes'].get('skips')) for n in nodes.values()),
               'bindingCategories': dict(collections.Counter(r['category'] for r in inputs))}
    result = {'identity': profile['identity'], 'task': 'P89-02', 'status': 'PASS_EVIDENCE_AUDIT_SCOPE',
              'cases': [{'id': profile['case'], 'status': 'PASS', 'details': summary}], 'summary': summary,
              'failures': [], 'skips': [], 'negativeControls': controls, 'ledger': ledger,
              'bindings': {str(p): sha(p) for p in [PROFILE, BASE / 'baseline.json', BASE / 'status-snapshot.json', contract_path, plan_path, Path(__file__).resolve()]},
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'limits': profile['limits']}
    ref = save('result.json', result)
    print(json.dumps({**ref, 'summary': summary, 'controls': len(controls)}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
