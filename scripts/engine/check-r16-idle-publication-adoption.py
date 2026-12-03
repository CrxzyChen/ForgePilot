"""Bind the adopted source to the exact renderer experiment, retaining old hashes."""
import hashlib
import json
from pathlib import Path


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


root = Path('artifacts/engine-functional/r16-idle-publication-control/run-flRj3f').resolve()
report_path = root / 'publication-control-analysis.json'
control = json.loads(report_path.read_text(encoding='utf8'))
assert control['status'] == 'PASS' and len(control['cases']) == 4
module = json.loads((root / 'module-specialization.json').read_text(encoding='utf8'))
product = Path(module['modulePath']).resolve()
assert product.read_bytes() == (root / 'candidate-asset-jobs-session.ts').read_bytes()
replacements = {
    str(product): root / 'original-asset-jobs-session.ts',
    str(Path('scripts/engine/check-r16-idle-publication-semantics.ts').resolve()): root / 'original-semantics-test.ts',
}
bindings, historical = {}, []
for path, digest in control['bindings'].items():
    absolute = str(Path(path).resolve())
    current = sha(path)
    if current != digest:
        assert absolute in replacements, path
        assert sha(replacements[absolute]) == digest
        historical.append({'path': absolute, 'testedHash': digest, 'currentHash': current, 'preserved': str(replacements[absolute])})
        bindings[str(replacements[absolute])] = digest
    bindings[absolute] = current
assert {row['path'] for row in historical} == set(replacements)
semantics_path = Path('artifacts/engine-functional/R16/idle-publication-semantics/run-7bDm0J/result.json').resolve()
semantics = json.loads(semantics_path.read_text(encoding='utf8'))
assert semantics['status'] == 'PASS' and len(semantics['cases']) == 5 and not semantics['changedInputs']
for path, digest in {**semantics['hashes'], **semantics['artifactHashes']}.items():
    assert sha(path) == digest, path
    bindings[str(Path(path).resolve())] = digest
session_path = Path('artifacts/r9-asset-jobs-session-dM1hX0/result.json').resolve()
session = json.loads(session_path.read_text(encoding='utf8'))
assert session['passed'] is True and session['groups'] == 9
for path, digest in session['sources'].items():
    assert sha(path) == digest, path
    bindings[str(Path(path).resolve())] = digest
for path in [report_path, semantics_path, session_path, Path(__file__).resolve()]:
    bindings[str(path)] = sha(path)
result = {
    'identity': 'r16-idle-publication-adoption/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [
        {'id': 'product-bytes-equal-tested-renderer-candidate', 'status': 'PASS'},
        {'id': 'historical-bindings-retained-with-exact-source-archives', 'status': 'PASS'},
        {'id': 'current-five-semantics-and-nine-original-session-regressions', 'status': 'PASS'},
    ],
    'control': str(report_path), 'semantics': str(semantics_path), 'session': str(session_path),
    'historicalSourceChanges': historical,
    'checksObserved': [
        {'command': 'node scripts/check-p31-asset-panel-requests.ts', 'exitCode': 0, 'scope': 'Existing preview concurrency/cache/stale-workspace and polling lifecycle assertions'},
        {'command': 'node node_modules/oxlint/bin/oxlint studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts scripts/engine/r16-idle-publication-candidate.ts scripts/engine/check-r16-idle-publication-control.ts scripts/engine/check-r16-idle-publication-semantics.ts', 'exitCode': 0, 'scope': 'Recorded tool execution, before final baseline-replay wiring in semantics runner'},
        {'command': 'node node_modules/typescript/bin/tsc --noEmit --strict --allowJs --lib esnext,dom,dom.iterable --target es2017 --module esnext --moduleResolution bundler --allowImportingTsExtensions --esModuleInterop --skipLibCheck --jsx react-jsx studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts', 'exitCode': 0},
    ],
    'initialCheckFailures': [
        'Comparison auditor initially normalized CRLF via Python read_text; switched to exact read_bytes().decode() and exact substitution passed.',
        'Semantics fixture initially cast incomplete command ports; original tested file is archived. Filled commands with throwing stubs, reran five cases and nine original groups.',
        'Initial standalone tsc flags did not match repository bundler/strict/allowJs/esnext settings. Correct scoped command passed; no unrelated source fixes or errors hidden.',
    ],
    'limits': 'Actual renderer experiment covers one original scene lifecycle and120s idle, not30cycle memory acceptance. Original complete-source receipts predate this adoption and remain historical; no RSS pass or roadmap promotion.',
    'bindings': bindings,
}
out = root / 'adoption-audit.json'
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': 3, 'bindings': len(bindings), 'historicalChanges': len(historical)}))
