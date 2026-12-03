"""Independent raw report/edge/input audit before registering P89-02-C3."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-evidence-acceptance'
RESULT = BASE / 'run-4p7ui6_k/result.json'
EXPECTED = 'be8f6b886e11ed4d633094b03bedfd490a7d7258b67420f0e620b03c8f31216b'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(value, code):
    if not value:
        raise ValueError(code)


def outcomes(document, recorded):
    if not isinstance(document, dict):
        require(recorded == {'rawDocument': document, 'classification': 'NON_OBJECT_DOCUMENT_NOT_ASSUMED_CASE_REPORT'}, 'RAW_ARRAY_CHANGED')
        return
    keys = {'cases', 'status', 'failures', 'skips', 'changedInputs', 'error', 'failure', 'errors', 'qualification', 'scope'} & document.keys()
    require(recorded.keys() == keys, 'RAW_FIELD_OMITTED')
    for key in keys:
        require(recorded[key] == document[key], 'RAW_FIELD_CHANGED:' + key)


def main():
    require(sha(RESULT) == EXPECTED, 'RESULT_IDENTITY')
    result = read(RESULT)
    require(result['cases'][0]['id'] == 'P89-02-C3' and len(result['cases']) == 1 and
            result['status'] == 'PASS_EVIDENCE_AUDIT_SCOPE' and not result['failures'] and not result['skips'], 'CASE_RESULT')
    for path, digest in result['bindings'].items():
        require(sha(path) == digest, 'CHANGED_AUDIT_INPUT')
    ledger_path = Path(result['ledger']['path'])
    require(sha(ledger_path) == result['ledger']['sha256'], 'LEDGER_IDENTITY')
    ledger = read(ledger_path)
    expected = {name: node['sha256'] for name, node in ledger['documents'].items()}
    for row in ledger['inputBindings']:
        if row['path'] in expected:
            require(expected[row['path']] == row['currentSha256'], 'CONFLICTING_CURRENT_INPUT')
        expected[row['path']] = row['currentSha256']
        require(row['applicability'] == ('EXACT_BYTES_RETAINED' if row['recordedSha256'] == row['currentSha256'] else
                'HISTORICAL_INPUT_CHANGED_NO_CURRENT_WHOLE_SCOPE_ADMISSION'), 'SOURCE_CURRENCY')
    def check(item):
        path, digest = item
        require(sha(path) == digest, 'CURRENT_FILE_CHANGED:' + path)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(check, expected.items()))
    documents = {}
    for path, node in ledger['documents'].items():
        document = read(path)
        outcomes(document, node['outcomes'])
        documents[path] = document
    resolved = []
    for edge in ledger['edges']:
        require(edge['from'] in documents and edge['to'] in documents and
                edge['actualSha256'] == expected[edge['to']] and
                (edge['declaredSha256'] is None or edge['declaredSha256'] == edge['actualSha256']), 'EDGE_INTEGRITY')
        value = documents[edge['from']]
        parts = edge['pointer'].split('/')[1:]
        for part in parts:
            key = part.replace('~1', '/').replace('~0', '~')
            value = value[int(key)] if isinstance(value, list) else value[key]
        if edge['resolution'] is None:
            require(str((ROOT / value).resolve()) == edge['to'], 'ORDINARY_REFERENCE_TARGET')
        else:
            case = documents[edge['from']]['cases'][parts[1]]
            anchor = Path(case['initialInputs']['producer.mjs']['file'])
            require(edge['resolution']['root'] == str(anchor.parent.resolve()) and
                    (anchor.parent / value).resolve() == Path(edge['to']) and
                    Path(edge['to']).is_relative_to(anchor.parent / 'artifacts/capability-evidence-execution'), 'SCOPED_REFERENCE_TARGET')
            resolved.append(edge)
    require(len(resolved) == 30, 'EXECUTION_ROOT_REFERENCE_COVERAGE')
    # Protect empty skip arrays too: deleting an explicit empty field loses evidence.
    skip_path = next(p for p, d in documents.items() if isinstance(d, dict) and 'skips' in d)
    raw = documents[skip_path]
    controls = []
    for name, mutate, code in [
        ('erase-explicit-skip-field', lambda r: r.pop('skips'), 'RAW_FIELD_OMITTED'),
        ('invent-unrecorded-skip', lambda r: r.__setitem__('skips', ['invented']), 'RAW_FIELD_CHANGED'),
    ]:
        altered = copy.deepcopy(ledger['documents'][skip_path]['outcomes'])
        mutate(altered)
        try:
            outcomes(raw, altered)
        except ValueError as error:
            require(code in str(error), 'WRONG_SKIP_CONTROL')
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('SKIP_MUTATION_ACCEPTED')
    spec = importlib.util.spec_from_file_location('case_audit', ROOT / 'scripts/engine/check-r17-evidence-acceptance.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    edge = resolved[0]
    original = documents[edge['from']]
    for name, mutate in [
        ('foreign-execution-root', lambda d: d['cases']['pass']['initialInputs']['producer.mjs'].__setitem__('file', str(ROOT / 'producer.mjs'))),
        ('unknown-execution-scope', lambda d: d['cases']['pass'].__setitem__('version', 'unknown/1')),
        ('escaped-entrypoint', lambda d: d['cases']['pass']['runs'][0]['execution'].__setitem__('entrypoint', '../producer.mjs')),
    ]:
        altered = copy.deepcopy(original)
        mutate(altered)
        try:
            module.resolve_execution_reference(altered, Path(edge['from']), '/cases/pass/runs/0/execution/report', Path(edge['to']))
        except ValueError as error:
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('INVALID_REFERENCE_SCOPE_ACCEPTED')
    categories = {r['category'] for r in ledger['inputBindings']}
    require(categories == {'RETAINED_EVIDENCE', 'EXECUTABLE_OR_RUNTIME_BINARY', 'SDK', 'TOOL_OR_DEPENDENCY', 'PROJECT_FIXTURE_OR_CONTENT_CONTRACT', 'SOURCE_OR_METHOD'}, 'MISSING_BINDING_CATEGORY')
    require(len(ledger['originalCases']) == 24 and len({c['id'] for c in ledger['originalCases']}) == 24 and
            len(ledger['selectedTaskCases']) == 20 and ledger['exclusions'] == [], 'CASE_COVERAGE_OR_EXCLUSION')
    snapshot = read(BASE / 'baseline-6s2xlf7b/status-snapshot.json')
    require([row['reference'] for row in ledger['preservedFailures']] == snapshot['preservedFailures'], 'PRESERVED_FAILURE_REFERENCES')
    for row in ledger['preservedFailures']:
        path = str((ROOT / row['reference']['receipt']).resolve())
        require(row['reference']['receiptSha256'] == expected[path], 'PRESERVED_FAILURE_HASH')
        outcomes(documents[path], row['raw'])
    retained = [RESULT, ledger_path, Path(__file__).resolve()]
    for folder in ['attempt-1', 'attempt-2', 'incomplete-8vz0p7d5']:
        retained.extend(p for p in (BASE / folder).iterdir() if p.is_file())
    record = {'identity': 'r17-evidence-acceptance-admission/1', 'status': 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE',
              'case': 'P89-02-C3', 'summary': result['summary'], 'independentFilesVerified': len(expected),
              'scopedExecutionReferencesResolved': len(resolved), 'originalControls': result['negativeControls'],
              'independentControls': controls, 'failures': [], 'skips': [],
              'bindings': {str(p): sha(p) for p in retained}, 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': ledger['scope'], 'remaining': ledger['remaining'], 'limits': ledger['limits'],
              'correction': 'Preserved failed audit attempts. Historical execution-relative references resolve through their recorded input/entrypoint root, never by guessing alternate files or weakening hashes. Array reports remain raw non-case documents; no historical R10 progress is imported.'}
    out = Path(tempfile.mkdtemp(prefix='admission-', dir=BASE))
    path = out / 'record.json'
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'record': str(path), 'sha256': sha(path), 'independentFilesVerified': len(expected),
                      'controls': len(controls), 'summary': result['summary']}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
