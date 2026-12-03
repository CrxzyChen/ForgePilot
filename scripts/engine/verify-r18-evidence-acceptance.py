"""Independently verify raw R18 report outcomes, input epochs and addressed links."""
import copy
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from r18_evidence_links import addressed, links, input_targets

ROOT = Path(__file__).resolve().parents[2]
FIELDS = {'cases', 'status', 'failures', 'skips', 'changedInputs', 'error', 'failure', 'errors', 'qualification', 'scope'}


@lru_cache(maxsize=None)
def resolve_input(name):
    return str((ROOT / name).resolve())


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(value, code):
    if not value:
        raise ValueError(code)


def outcomes(raw, recorded):
    if not isinstance(raw, dict):
        require(recorded == {'rawDocument': raw, 'classification': 'NON_OBJECT_DOCUMENT_NOT_ASSUMED_CASE_REPORT'}, 'RAW_DOCUMENT')
        return
    require(recorded.keys() == FIELDS & raw.keys(), 'RAW_FIELD_COVERAGE')
    require(all(recorded[key] == raw[key] for key in recorded), 'RAW_OUTCOME')


def applicability(row):
    require(row['currentSha256'] is not None, 'MISSING_CURRENT_INPUT')
    same = row['currentSha256'] == row['recordedSha256']
    require(row['applicability'] == ('EXACT_BYTES_RETAINED' if same else
        'HISTORICAL_INPUT_CHANGED_NO_CURRENT_WHOLE_SCOPE_ADMISSION'), 'INPUT_APPLICABILITY')
    require(row['category'] != 'RETAINED_EVIDENCE' or same, 'RETAINED_EVIDENCE_CHANGED')


def case_identity(actual, expected):
    require(actual == expected and len(actual) == 24, 'ORIGINAL_CASE_IDENTITY')


def verdict(result):
    require(result['status'] == 'READY_FOR_INDEPENDENT_AUDIT' and result['case'] == 'P92-02-C3', 'CASE_RESULT')
    require(result['qualification'] == 'NOT_RUN' and result['formalAdmission'] is False, 'FALSE_QUALIFICATION')


def main():
    result_path = Path(sys.argv[1]).resolve()
    result = read(result_path)
    verdict(result)
    ledger_path = Path(result['ledger']['path'])
    require(sha(ledger_path) == result['ledger']['sha256'], 'LEDGER_HASH')
    ledger = read(ledger_path)
    require(ledger['issues'] == [], 'UNRESOLVED_INTEGRITY')
    state = read(result['snapshot']['path'])
    require(sha(result['snapshot']['path']) == result['snapshot']['sha256'], 'SNAPSHOT_HASH')
    plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    originals = [{k: c[k] for k in ['id', 'scenario', 'expected']} for r in plan['rounds'] if r['code'] == 'R18' for t in r['tasks'] for c in t['cases']]
    case_identity(ledger['originalCases'], originals)
    require(ledger['registeredCases'] == state['originalCases'], 'REGISTERED_SCOPE_CHANGED')
    documents = {path: read(path) for path in ledger['documents']}
    for path, node in ledger['documents'].items():
        outcomes(documents[path], node['outcomes'])
        require(node['sha256'] == result['bindings'][path], 'REPORT_BINDING')
    expected_nonpasses = [{'path': path, 'outcomes': node['outcomes']} for path, node in ledger['documents'].items()
        if any(node['outcomes'].get(k) for k in ['failures', 'skips', 'error', 'errors', 'failure'])
        or 'FAIL' in str(node['outcomes'].get('status', ''))]
    require(ledger['preservedNonpasses'] == expected_nonpasses, 'NONPASS_ERASED')
    origins = set()
    for row in ledger['inputBindings']:
        applicability(row)
        require(row['currentSha256'] == result['bindings'][row['path']], 'INPUT_BINDING')
        require(row['origins'], 'INPUT_WITHOUT_ORIGIN')
        for origin in row['origins']:
            document = documents[origin['report']]
            require(document[origin['field']][origin['key']] == row['recordedSha256'], 'RECORDED_INPUT_CHANGED')
            resolution = origin['resolution']
            if resolution is None:
                require(resolve_input(origin['key']) == row['path'], 'INPUT_TARGET')
            else:
                root = Path(resolution['root'])
                relative = Path(origin['key'])
                require(not relative.is_absolute() and '..' not in relative.parts and root.is_absolute(), 'INPUT_ROOT_IDENTITY')
                require(str((root / relative).resolve()) == row['path'], 'INPUT_TARGET')
                if resolution['kind'] == 'DECLARED_CARGO_CACHE_SOURCE':
                    contract = documents.get(str(Path(origin['report']).parent / 'contract.json'))
                    require(contract is not None and contract['cacheSource'] == str(root) == document['source'], 'CACHE_SOURCE_CONTRACT')
                elif resolution['kind'] == 'DECLARED_HOST_PARITY_PROJECT':
                    role = resolution['role']
                    require(set(document['roots']) == {'sdk', 'mcp', 'studio'} and document['roots'][role] == str(root), 'PROJECT_ROOTS')
                    require(root == Path(origin['report']).parent / document['preset'] / role, 'PROJECT_ROOT_ORIGIN')
                else:
                    raise ValueError('UNKNOWN_INPUT_RESOLUTION')
            origins.add((origin['report'], origin['field'], origin['key'], row['path']))
    # Independently enumerate each selected hash map; an omitted row must fail.
    expected_origins = set()
    for path, raw in documents.items():
        if isinstance(raw, dict):
            for field in ['hashes', 'bindings', 'artifactHashes', 'sourceHashes']:
                group = raw.get(field)
                if isinstance(group, dict):
                    for key, value in group.items():
                        if isinstance(value, str) and len(value) == 64 and all(c in '0123456789abcdef' for c in value):
                            for target, _ in input_targets(raw, Path(path), field, key):
                                expected_origins.add((path, field, key, str(target)))
    require(origins == expected_origins, 'INPUT_COVERAGE')
    reached = {str(Path(result['snapshot']['path']).resolve())}
    spec = importlib.util.spec_from_file_location('selected_link_grammar', ROOT / 'scripts/engine/check-r17-evidence-acceptance.py')
    grammar = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(grammar)
    expected_edges = {(path, pointer) for path, document in documents.items()
                      for pointer, _, _ in links(grammar, document)}
    actual_edges = {(edge['from'], edge['pointer']) for edge in ledger['edges']}
    require(actual_edges == expected_edges and len(actual_edges) == len(ledger['edges']), 'EDGE_SELECTION_COVERAGE')
    expected_addressed = [{'from': path, 'pointer': pointer, 'path': str(target), 'sha256': digest,
                           'currentSha256': result['bindings'][str(target)]}
                          for path, document in documents.items() for pointer, target, digest in addressed(document)]
    require(ledger['addressedFiles'] == expected_addressed, 'ADDRESSED_FILE_COVERAGE')
    require(all(row['sha256'] == row['currentSha256'] for row in expected_addressed), 'ADDRESSED_FILE_HASH')
    for edge in ledger['edges']:
        require(edge['from'] in documents and edge['to'] in documents, 'EDGE_COVERAGE')
        value = documents[edge['from']]
        for part in edge['pointer'].split('/')[1:]:
            part = part.replace('~1', '/').replace('~0', '~')
            value = value[int(part)] if isinstance(value, list) else value[part]
        if edge['resolution'] is None:
            require(resolve_input(value) == edge['to'], 'EDGE_TARGET')
        else:
            resolution = edge['resolution']
            require(resolution['kind'] == 'DECLARED_EXECUTION_ROOT', 'UNKNOWN_RESOLUTION')
            root = Path(resolution['root'])
            require((root / value).resolve() == Path(edge['to']) and Path(edge['to']).is_relative_to(root / 'artifacts/capability-evidence-execution'), 'RESOLVED_TARGET')
            require((root / resolution['entrypoint']).resolve() == Path(resolution['anchor']).resolve(), 'EXECUTION_ANCHOR')
        require(edge['actualSha256'] == result['bindings'][edge['to']], 'EDGE_HASH')
        require(edge['declaredSha256'] is None or edge['declaredSha256'] == edge['actualSha256'], 'DECLARED_EDGE_HASH')
        reached.add(edge['to'])
    require(reached == documents.keys(), 'UNREACHABLE_OR_MISSING_DOCUMENT')
    require(len(ledger['edges']) == result['summary']['edges'] and len(documents) == result['summary']['reports'], 'GRAPH_COUNT')
    # Verify every current byte binding, not merely the acquisition PASS label.
    def check(item):
        path, digest = item
        require(sha(path) == digest, 'CURRENT_BYTES_CHANGED:' + path)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for index, _ in enumerate(pool.map(check, result['bindings'].items()), 1):
            if index % 5000 == 0:
                print(json.dumps({'independentlyHashedFiles': index}), flush=True)
    controls = []
    def rejected(name, action):
        try:
            action()
        except ValueError as error:
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('CORRUPTION_ACCEPTED:' + name)
    raw = next(d for d in documents.values() if isinstance(d, dict) and 'skips' in d and 'failures' in d)
    canonical = {key: raw[key] for key in FIELDS & raw.keys()}
    for field in ['skips', 'failures']:
        changed = copy.deepcopy(canonical)
        changed.pop(field)
        rejected('omit-' + field, lambda c=changed: outcomes(raw, c))
        changed = copy.deepcopy(canonical)
        changed[field] = ['invented']
        rejected('alter-' + field, lambda c=changed: outcomes(raw, c))
    rejected('omit-original-case', lambda: case_identity(originals[:-1], originals))
    changed = copy.deepcopy(originals); changed[0]['expected'] += 'weakened'
    rejected('alter-original-assertion', lambda: case_identity(changed, originals))
    row = next(r for r in ledger['inputBindings'] if r['currentSha256'] != r['recordedSha256'])
    rejected('claim-changed-input-current', lambda: applicability({**row, 'applicability': 'EXACT_BYTES_RETAINED'}))
    rejected('missing-current-input', lambda: applicability({**row, 'currentSha256': None}))
    rejected('false-performance-pass', lambda: verdict({**result, 'qualification': 'PASS'}))
    rejected('false-formal-admission', lambda: verdict({**result, 'formalAdmission': True}))
    rejected('omit-input-origin', lambda: require(origins - {next(iter(origins))} == expected_origins, 'INPUT_COVERAGE'))
    rejected('omit-report', lambda: require(reached - {next(iter(reached))} == documents.keys(), 'UNREACHABLE_OR_MISSING_DOCUMENT'))
    rejected('omit-edge', lambda: require(actual_edges - {next(iter(actual_edges))} == expected_edges, 'EDGE_SELECTION_COVERAGE'))
    rejected('erase-preserved-nonpass', lambda: require(ledger['preservedNonpasses'][:-1] == expected_nonpasses, 'NONPASS_ERASED'))
    rejected('omit-addressed-file', lambda: require(ledger['addressedFiles'][:-1] == expected_addressed, 'ADDRESSED_FILE_COVERAGE'))
    parity_path = next(p for p in documents if Path(p).parent.parent.name == 'r18-host-parity' and Path(p).name.endswith('-observations.json'))
    parity = documents[parity_path]
    bad = {**parity, 'roots': {k: v for k, v in parity['roots'].items() if k != 'mcp'}}
    rejected('omit-project-role', lambda: input_targets(bad, Path(parity_path), 'sourceHashes', 'main.ts'))
    bad_root = {**parity, 'roots': {**parity['roots'], 'sdk': str(ROOT)}}
    rejected('foreign-project-root', lambda: input_targets(bad_root, Path(parity_path), 'sourceHashes', 'main.ts'))
    rejected('escaping-input-name', lambda: input_targets(parity, Path(parity_path), 'sourceHashes', '../main.ts'))
    cache_path = next(p for p in documents if Path(p).name == 'cache-inputs.json')
    bad_cache = {**documents[cache_path], 'source': str(ROOT / 'artifacts/wrong-cache')}
    rejected('cache-root-contract-mismatch', lambda: input_targets(bad_cache, Path(cache_path), 'hashes', 'release/game-runtime.exe'))
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=result_path.parent.parent))
    record = {'identity': 'r18-evidence-acceptance-review/1', 'status': 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE',
        'case': 'P92-02-C3', 'dimensions': {'evidence': 'PASS'}, 'summary': result['summary'],
        'sourceAudit': {'path': str(result_path), 'sha256': sha(result_path)}, 'ledger': result['ledger'],
        'controls': controls, 'failures': [], 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
        'scope': 'Original evidence-only case; historical input differences stay explicit. Prior15scoped cases are not readmitted to current product sources.',
        'bindings': {str(result_path): sha(result_path), str(ledger_path): sha(ledger_path), str(Path(__file__).resolve()): sha(__file__),
                     str(ROOT / 'scripts/engine/r18_evidence_links.py'): sha(ROOT / 'scripts/engine/r18_evidence_links.py')}}
    (out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'review': str(out / 'record.json'), 'status': record['status'], 'controls': len(controls)}), flush=True)


if __name__ == '__main__':
    main()
