"""Refresh existing R16 font/resource cases after their source bindings changed."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-font-negatives'
RUNNERS = [
    'scripts/engine/check-r16-font-profile-v2.ts',
    'scripts/engine/check-r16-ui-resources-v2.ts',
    'scripts/engine/check-r16-ui-resource-host-v2.ts',
    'scripts/engine/check-r16-font-profile-renderer.ts',
]
PRIOR = {
    'profile': 'artifacts/engine-functional/R16/font-profile-v2/run-i6qB0l/result.json',
    'resources': 'artifacts/engine-functional/R16/ui-resources-v2/run-vIlEKM/result.json',
    'host': 'artifacts/engine-functional/R16/ui-resource-host-v2/run-GMH9ns/result.json',
    'rendererPhysical200': 'artifacts/engine-functional/R16/font-profile-renderer-dpi200/run-SnsXpq/result.json',
}
UI_BINDING = 'artifacts/engine-functional/r16-font-profile-upgrade/current-ui-binding-gc2xpxz2/result.json'


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def binding_changes(receipt):
    return [dict(map=kind, path=path, recorded=digest, current=sha(path))
            for kind in ['hashes', 'artifactHashes'] for path, digest in receipt.get(kind, {}).items()
            if sha(path) != digest]


def main():
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    before = {p: sha(p) for p in RUNNERS + [__file__, *PRIOR.values(), UI_BINDING,
        'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
        'target/debug/ui-runtime-v2.exe', 'target/debug/ai-game-player.exe',
        'target/release/ai-game-player.exe']}
    old = {name: read(path) for name, path in PRIOR.items()}
    applicability = {name: dict(receipt=PRIOR[name], recordedStatus=data['status'],
                               changedBindings=binding_changes(data)) for name, data in old.items()}
    write(out / 'prior-applicability.json', applicability)
    write(out / 'method.json', dict(identity='r16-current-font-negatives/1',
        scope='Original font/resource and production-surface cases only; not complete P85-01-C2 or physical Player/OS three-DPI qualification.',
        reason='Native host adapter and renderer resource/glyph/surface sources changed after the old selected receipts.',
        method='Run original unmodified probes sequentially. Keep every original case ID and assertion. Use current font-profile raw coverage via an explicit format adapter. Preserve original receipts and all failures.',
        expectedCases=dict(profile=3, resources=5, host=3, renderer=1, rendererPhysical200=1),
        qualification='NOT_RUN', hashes=before))
    receipts, commands = {}, []

    def run(name, arguments, expected_count, original=None):
        command = ['node', *arguments]
        completed = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8',
            errors='replace', timeout=300, creationflags=subprocess.CREATE_NO_WINDOW)
        commands.append(dict(name=name, command=command, exitCode=completed.returncode))
        write(out / (name + '-command.json'), dict(**commands[-1], stdout=completed.stdout, stderr=completed.stderr))
        candidates = re.findall(r'; (.+)\r?$', completed.stdout, re.MULTILINE)
        assert len(candidates) == 1, f'{name}: missing/ambiguous gate receipt: {completed.stdout[-1000:]} {completed.stderr[-1000:]}'
        path = Path(candidates[0].strip()) / 'result.json'
        data = read(path)
        receipts[name] = str(path)
        print(json.dumps(dict(stage=name, status=data['status'], cases=len(data['cases']), receipt=str(path))), flush=True)
        assert len(data['cases']) == expected_count
        if original:
            assert [c['id'] for c in data['cases']] == [c['id'] for c in old[original]['cases']]
        assert completed.returncode == 0 and data['status'] == 'PASS'
        assert all(c['status'] == 'PASS' for c in data['cases'])
        assert data['skips'] == data['changedInputs'] == []
        assert not binding_changes(data)
        return path, data

    failure = None
    try:
        # Read-only identity validation for the unchanged native UI helper.
        assert not binding_changes(read(UI_BINDING))
        profile_path, profile = run('profile', [RUNNERS[0]], 3, 'profile')
        coverage = next(p for p in profile['artifactHashes'] if p.replace('\\', '/').endswith('/player-coverage.json'))
        adapter = out / 'coverage-adapter.json'
        write(adapter, dict(status='PASS', output=coverage,
            hashes={str(p): sha(p) for p in [profile_path, coverage,
                    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
                    'target/r16-font-coverage/debug/r16-font-coverage-probe.exe',
                    'scripts/engine/r16-font-coverage-probe.rs']},
            scope='Format adapter of current measured coverage, no new measurements or historical PASS promotion.'))
        resource_path, _ = run('resources', [RUNNERS[1], str(adapter)], 5, 'resources')
        run('host', [RUNNERS[2], UI_BINDING, str(resource_path)], 3, 'host')
        run('renderer', [RUNNERS[3], str(profile_path)], 1, 'rendererPhysical200')
        run('rendererPhysical200', [RUNNERS[3], str(profile_path), '--physical-dpi200'], 1, 'rendererPhysical200')
        assert all(sha(p) == digest for p, digest in before.items())
    except Exception:
        failure = traceback.format_exc()
    result = dict(identity='r16-current-font-negatives/1', status='FAIL' if failure else 'CURRENT_SCOPED_CASES_PASS',
        receipts=receipts, commands=commands, failure=failure, qualification='NOT_RUN',
        scope='Current parser/resource/host and renderer replacement evidence only. Player window, input conflict, invalid layout and full formal C2 remain separate.',
        historicalReceiptsPreserved=all(sha(p) == before[p] for p in PRIOR.values()),
        originalRunnersPreserved=all(sha(p) == before[p] for p in RUNNERS),
        changedInputs=[p for p, digest in before.items() if sha(p) != digest],
        hashes=before, artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()})
    write(out / 'result.json', result)
    print(json.dumps({'output': str(out / 'result.json'), 'status': result['status'], 'failure': failure}), flush=True)
    return int(failure is not None)


if __name__ == '__main__':
    raise SystemExit(main())
