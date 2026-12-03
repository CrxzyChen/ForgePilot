"""Record the frozen candidate parser cases, including actual Studio rejection."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import traceback

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-font-candidate-parsers'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
candidate_dir = root / 'artifacts/engine-functional/r16-font-replacement-candidate/run-p5qcrosr'
candidate = candidate_dir / 'AIGameSansSC-Candidate.ttf'
original_dir = root / 'artifacts/engine-functional/r16-font-coverage/run-Wv6v7R'
binary = root / 'target/r16-font-coverage/debug/r16-font-coverage-probe.exe'
harness = root / 'artifacts/check-r16-replacement-font-studio.mjs'
rows, commands, bindings = [], [], {}


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def bind(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return path


def run(label, command):
    row = {'command': list(map(str, command)), 'startedUnixNs': str(time.time_ns()),
           'endedUnixNs': None, 'exitCode': None, 'timedOut': False,
           'stdout': str(out / (label + '.stdout')), 'stderr': str(out / (label + '.stderr'))}
    commands.append(row)
    try:
        completed = subprocess.run(row['command'], cwd=root, capture_output=True,
                                   timeout=45, creationflags=subprocess.CREATE_NO_WINDOW)
        row['exitCode'] = completed.returncode
        Path(row['stdout']).write_bytes(completed.stdout)
        Path(row['stderr']).write_bytes(completed.stderr)
    except subprocess.TimeoutExpired as error:
        row['timedOut'] = True
        Path(row['stdout']).write_bytes(error.stdout or b'')
        Path(row['stderr']).write_bytes(error.stderr or b'')
        raise
    finally:
        row['endedUnixNs'] = str(time.time_ns())
        (out / 'commands.json').write_text(json.dumps(commands, indent=2), encoding='utf8')
    return row


def case(identity, callback):
    try:
        detail = callback()
        rows.append({'id': identity, 'status': 'PASS', 'detail': detail})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error),
                     'traceback': traceback.format_exc()})


def player():
    receipt = json.loads(bind(candidate_dir / 'result.json').read_text())
    assert receipt['status'] == 'CANDIDATE_PREPARED_NOT_ADOPTED'
    assert receipt['passed'] == 4 and receipt['failed'] == 0
    for path, expected in {**receipt['hashes'], **receipt['artifactHashes']}.items():
        assert sha(bind(path)) == expected, path
    old = json.loads(bind(original_dir / 'result.json').read_text())
    # Applicability is limited to the unchanged font, coverage bytes, isolated
    # probe source/lock and executable. Other historical host inputs are not reused.
    selected = [original_dir / 'coverage.json', original_dir / 'r16-font-coverage-probe.exe',
                original_dir / 'probe/src/main.rs', original_dir / 'probe/Cargo.lock',
                original_dir / 'probe/Cargo.toml', root / 'third-party/noto-sans-sc/NotoSansSC.ttf']
    for path in selected:
        expected = old['hashes'].get(str(path)) or old['hashes'].get(path.relative_to(root).as_posix())
        assert expected and sha(bind(path)) == expected, path
    assert sha(bind(binary)) == sha(original_dir / 'r16-font-coverage-probe.exe'), 'PROBE_BINARY_CHANGED'
    assert sha(bind(root / 'scripts/engine/r16-font-coverage-probe.rs')) == sha(original_dir / 'probe/src/main.rs')
    row = run('player', [binary, candidate, out / 'player-coverage.json'])
    assert row['exitCode'] == 0 and not row['timedOut'], row
    actual = json.loads((out / 'player-coverage.json').read_text())
    prior = json.loads((original_dir / 'coverage.json').read_text())
    assert actual['unicodeScalars'] == prior['unicodeScalars'] == 1112064
    assert actual['parser'] == prior['parser'] == 'ab_glyph/0.2.32'
    assert actual['regular400'] is True
    assert set(actual['supported']) == set(prior['supported']) | {0xfffd}
    assert 0xfffd not in prior['supported']
    assert len(actual['supported']) == len(set(actual['supported'])) == 30891
    assert actual['replacementGlyph'] == 31036
    bounds = actual['replacementOutlineBounds']
    assert bounds and bounds[2] > bounds[0] and bounds[3] > bounds[1]
    return {'scalars': 1112064, 'supported': 30891, 'newScalars': [0xfffd],
            'replacementGlyph': actual['replacementGlyph'], 'outlineBounds': bounds,
            'binaryMatchesHistoricalLockedProbe': True, 'scope': 'Internal Player parser/outline only.'}


def studio():
    bind(harness)
    shutil.copyfile(harness, out / 'original-studio-harness.mjs')
    row = run('studio', ['node', harness, candidate, out / 'studio-internal-result.json'])
    assert row['exitCode'] == 0, (
        f"CURRENT_STUDIO_CANDIDATE_PARSE_FAILED:exit={row['exitCode']};"
        f"stderr={row['stderr']};frozen parser requires original17772300byte font. "
        'No candidate cmap/text diagnostics executed; do not bypass its guard.')
    return json.loads((out / 'studio-internal-result.json').read_text())


def unadopted():
    module = (root / 'studio/resource-validation/native-ui-font-v2.ts').as_uri()
    original = root / 'third-party/noto-sans-sc/NotoSansSC.ttf'
    code = """import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {parseNativeUiFontCoverageV2,nativeUiFontSelectionV2,resolveNativeUiTextV2} from MODULE;
const original=parseNativeUiFontCoverageV2(readFileSync(ORIGINAL));
const request={face:'font:ai-game-sans-sc-candidate',missingFace:'reject',missingGlyph:'replacement'};
assert.throws(()=>parseNativeUiFontCoverageV2(readFileSync(CANDIDATE)),e=>e.code==='NATIVE_UI_FONT_INVALID');
assert.throws(()=>nativeUiFontSelectionV2(request),e=>e.code==='NATIVE_UI_FONT_UNAVAILABLE');
assert.equal(original.glyphId(0xfffd),0);
assert.throws(()=>resolveNativeUiTextV2(original,request,'replacement-probe','\\u{10ffff}'),e=>e.code==='NATIVE_UI_REPLACEMENT_UNAVAILABLE');
writeFileSync(OUTPUT,JSON.stringify({status:'PASS',candidateBytes:'NATIVE_UI_FONT_INVALID',candidateFace:'NATIVE_UI_FONT_UNAVAILABLE',originalReplacementGlyph:0,originalMissingReplacement:'NATIVE_UI_REPLACEMENT_UNAVAILABLE',scope:'Current frozen rejection boundaries only;candidate replacement diagnostics NOT_RUN.'},null,2));
"""
    for key, value in {'MODULE': module, 'ORIGINAL': str(original), 'CANDIDATE': str(candidate),
                       'OUTPUT': str(out / 'unadopted.json')}.items():
        code = code.replace(key, json.dumps(value))
    probe = out / 'current-rejection-boundaries.mjs'
    probe.write_text(code, encoding='utf8')
    row = run('unadopted', ['node', probe])
    assert row['exitCode'] == 0, row
    receipt = json.loads(candidate_dir.joinpath('result.json').read_text())
    for path, expected in receipt['cases'][3]['detail']['protectedFiles'].items():
        assert sha(bind(path)) == expected, path
    return json.loads(out.joinpath('unadopted.json').read_text())


bind(__file__)
bind(root / 'docs/testing/R16-FONT-CANDIDATE-PARSERS.json')
for name in ['studio/resource-validation/native-ui-font-v2.ts',
             'studio/resource-validation/native-ui-publication-v2.ts',
             'studio/contracts/native-ui-resources-v2.ts', 'studio/contracts/project.ts']:
    bind(root / name)
case('player-internal-parser-complete-scalar-coverage', player)
case('studio-internal-cmap-and-replacement-diagnostics', studio)
case('candidate-remains-unadopted-and-current-face-rejects', unadopted)
for path, expected in bindings.items():
    assert sha(path) == expected, f'CHANGED_INPUT:{path}'
result = {'identity': 'r16-font-candidate-parsers/1', 'status': 'FAIL' if any(r['status'] == 'FAIL' for r in rows) else 'PASS',
          'cases': rows, 'passed': sum(r['status'] == 'PASS' for r in rows),
          'failed': sum(r['status'] == 'FAIL' for r in rows), 'qualification': 'NOT_RUN',
          'hashes': bindings, 'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()},
          'limits': 'Original frozen cases unchanged. Studio candidate cmap/text case fails at the existing byte-size guard;negative rejection proof is not its success. Player internal parser and isolated FreeType preparation do not establish host/public SDK admission,owner font decision or formal C2 acceptance.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'output': str(out / 'result.json'), 'status': result['status'], 'passed': result['passed'], 'failed': result['failed']}))
raise SystemExit(1 if result['failed'] else 0)
