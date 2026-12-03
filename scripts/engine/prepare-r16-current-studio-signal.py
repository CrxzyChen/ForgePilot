"""Rebind the original 700-Tick Studio signal journey to current private builds.

Only preparation, executable locations and build admission change. The original
capture case, probe, SDK journey and numerical signal assertions are retained.
"""
import argparse
import hashlib
import json
import re
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def relocated(source, origin):
    def replace(match):
        target = match[3]
        if not target.startswith('.'):
            return match[0]
        return match[1] + match[2] + (origin.parent / target).resolve().as_uri() + match[2]
    return re.sub(r"(from\s*)(['\"])([^'\"]+)\2", replace, source)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host-binding', required=True, type=Path)
    parser.add_argument('--workbench', required=True, type=Path)
    parser.add_argument('--observer', required=True, type=Path)
    args = parser.parse_args()
    host_path, workbench_path, observer_path = [p.resolve() for p in
                                               [args.host_binding, args.workbench, args.observer]]
    host, workbench, observer = map(read, [host_path, workbench_path, observer_path])
    assert host['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
    assert workbench['status'] == observer['status'] == 'PASS'
    assert not workbench['failures'] and not workbench['skips'] and not workbench['changedInputs']
    # The collector rechecks complete receipt bindings before and after capture.
    wb_root = Path(workbench['cases'][0]['details']['result']).parent
    build_root = wb_root / 'app/dist/electron'
    assert (build_root / 'main/main.js').exists()
    observer_exe = Path(observer['cases'][0]['details']['root']) / 'target/debug/r16-wasapi-packet-observer.exe'
    assert observer_exe.exists()
    parent = ROOT / 'artifacts/engine-functional/r16-current-studio-signal'
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
    changes = {}

    def adapt(path, name, edits):
        original = path.read_text(encoding='utf8')
        text = original
        patches = []
        for before, after, count in edits:
            assert text.count(before) == count, before
            text = text.replace(before, after)
            patches.append(dict(before=before, after=after, count=count))
        text = relocated(text, path)
        target = out / name
        target.write_text(text, encoding='utf8')
        changes[name] = dict(original=str(path), originalSha256=sha(path), patches=patches,
                             generated=str(target), generatedSha256=sha(target))
        return original, text

    host_literal = json.dumps(str(host_path))
    binding_code = '''const bindingPath = HOST_PATH;
const binding = JSON.parse(readFileSync(bindingPath, 'utf8'));
assert.equal(binding.status, 'PASS_CURRENT_PRIVATE_HOST_BINARIES');
for (const [p, h] of Object.entries({...binding.sourceHashes, ...binding.binaries, ...binding.protectedHashes}))
  assert.equal(hashFile(p), h, p);'''.replace('HOST_PATH', host_literal)
    fixture_path = ROOT / 'scripts/engine/prepare-r16-public-audio-journey.ts'
    original, generated = adapt(fixture_path, 'fixture.ts', [
        ("import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';", '', 1),
        ('const rust = verifiedRustRegression();', binding_code, 1),
        ("'artifacts/engine-functional/r16-public-audio-journey'", "'artifacts/engine-functional/r16-current-public-audio-journey'", 1),
        ("'target/debug/ai-game-player.exe'", 'binding.player', 3),
        ("profile: 'debug'", "profile: 'private-current-release'", 1),
        ('    rust.report,\n    ...Object.keys(rust.binaries),',
         '    bindingPath,\n    ...Object.keys(binding.sourceHashes),\n    ...Object.keys(binding.binaries),', 1),
    ])
    # Semantic fixture/compile/verify assertions must be unchanged, including
    # catalog hashes, manifest versions and all expected resource counts.
    marker, end = '      run() {', '\n    },\n  ],'
    case = original[original.index(marker):original.index(end)]
    expected = case.replace("'target/debug/ai-game-player.exe'", 'binding.player').replace("profile: 'debug'", "profile: 'private-current-release'")
    assert generated[generated.index(marker):generated.index(end)] == expected

    capture_path = ROOT / 'scripts/engine/check-r16-studio-audio-journey.ts'
    before_build = "const buildRoot = join(\n  dirname(receipts[2].cases[0].details.receipt),\n  'app/dist/electron',\n);"
    original, generated = adapt(capture_path, 'collector.ts', [
        (before_build, 'const buildRoot = ' + json.dumps(str(build_root)) + ';', 1),
        ("for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])", "symlinkSync(" + json.dumps(str(wb_root / 'app/target')) + ", join(appRoot, 'target'), 'junction');\nprocess.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-compute-service');\nfor (const name of ['templates', 'schemas', 'third-party', 'assets'])", 1),
        ("'artifacts/engine-functional/r16-studio-audio-journey'", "'artifacts/engine-functional/r16-current-studio-signal-capture'", 1),
        ("'artifacts/engine-functional/r16-studio-audio-journey/run-'", "'artifacts/engine-functional/r16-current-studio-signal-capture/run-'", 1),
        ("  'studio-audio-journey-capture',", "  'current-studio-audio-journey-capture',", 1),
        ('      ...paths,', '      ...paths,\n      ' + json.dumps(str(out / 'method.json')) + ',\n      ' + json.dumps(str(Path(__file__).resolve())) + ',', 1),
    ])
    start = "  [\n    {\n      id: 'actual-complete-Workbench-SDK-700ticks-96starts-96stops-and-raw-endpoint'"
    end = '  ],\n  [\n    ...new Set(['
    assert original[original.index(start):original.index(end)] == generated[generated.index(start):generated.index(end)]
    method = dict(identity='r16-current-studio-signal-method/1', status='PREPARED_NOT_EXECUTED',
                  originalCase='P85-02-C1', qualification='NOT_RUN', formalAdmission=False,
                  hostBinding=str(host_path), workbench=str(workbench_path), observer=str(observer_path),
                  buildRoot=str(build_root), changes=changes, originalCaptureCaseByteIdentical=True,
                  originalProbeUnchanged=True, originalSignalAnalyzerUnchanged=True,
                  fixtureCommand=['node', str(out / 'fixture.ts')],
                  captureCommand=['node', str(out / 'collector.ts'), 'CURRENT_FIXTURE_RECEIPT', str(observer_path), str(workbench_path)],
                  signalCommand=['python', '-X', 'utf8', 'scripts/engine/analyze-r16-player-audio-journey.py', 'CURRENT_CAPTURE_RECEIPT', '--studio'],
                  hashes={str(p): sha(p) for p in [Path(__file__).resolve(), host_path, workbench_path, observer_path,
                                                  ROOT / 'scripts/engine/r16-studio-audio-journey-probe.mjs',
                                                  ROOT / 'scripts/engine/analyze-r16-player-audio-journey.py']},
                  limits=['One physical endpoint; no second-device admission.',
                          'Original signal scope only; no direct source clock, 30-cycle memory or whole-case promotion.',
                          'Private build reuse requires every original source/artifact binding to match.'])
    write(out / 'method.json', method)
    print(json.dumps(dict(prepared=str(out), fixtureCommand=method['fixtureCommand'])))


if __name__ == '__main__':
    main()
