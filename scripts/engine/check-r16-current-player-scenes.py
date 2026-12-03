"""Refresh original Player scene/failed-audio cases on available actual DPI."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-player-scenes'
CONFIG = {
    '100': dict(normal='check-r16-mixed-player-scene-journey.ts',
                failure='check-r16-mixed-player-scene-failure-audio.ts',
                normalAudit='check-r16-mixed-player-scene-evidence.py',
                failureAudit='check-r16-player-scene-failure-audio-evidence.py',
                failureHelper='scripts/engine/check-r16-mixed-player-dpi100-scene-failure-window.py',
                previousNormal='artifacts/engine-functional/R16/mixed-player-scene-journey/run-SpiIKn/result.json',
                previousFailure='artifacts/engine-functional/R16/mixed-player-scene-failure-audio/run-tLTN1b/result.json'),
    '200': dict(normal='check-r16-mixed-player-dpi200-scene-journey.ts',
                failure='check-r16-mixed-player-dpi200-scene-failure-audio.ts',
                normalAudit='check-r16-mixed-player-dpi200-scene-evidence.py',
                failureAudit='check-r16-player-dpi200-scene-failure-audio-evidence.py',
                previousNormal='artifacts/engine-functional/R16/mixed-player-dpi200-scene-journey/run-S7nInQ/result.json',
                previousFailure='artifacts/engine-functional/R16/mixed-player-dpi200-scene-failure-audio/run-zpfDbx/result.json'),
}


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    build = Path(sys.argv[1]).resolve()
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps(dict(output=str(out))), flush=True)
    tracked = [__file__, str(build), 'target/release/ai-game-player.exe',
               'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
               'scripts/engine/check-r16-player-scene-window.py',
               'scripts/engine/check-r16-mixed-player-scene-window.py',
               'scripts/engine/check-r16-mixed-player-scene-failure-audio.py',
               'scripts/engine/check-r16-mixed-player-dpi200-scene-window.py',
               'scripts/engine/check-r16-mixed-player-dpi200-input-window.py',
               'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
               'scripts/engine/check-r16-mixed-player-input-window.py']
    for config in CONFIG.values():
        tracked.extend('scripts/engine/' + config[k] for k in ['normal', 'failure', 'normalAudit', 'failureAudit'])
        tracked.extend(config[k] for k in ['previousNormal', 'previousFailure'])
        if 'failureHelper' in config:
            tracked.append(config['failureHelper'])
    before = {path: sha(path) for path in tracked}
    applicability = {}
    digest_cache = {}
    for scale, config in CONFIG.items():
        applicability[scale] = {}
        for name in ['previousNormal', 'previousFailure']:
            prior = read(config[name]); changes = []
            for field in ['hashes', 'artifactHashes']:
                for p, h in prior[field].items():
                    key = (ROOT / p).resolve()
                    if key not in digest_cache:
                        digest_cache[key] = sha(key)
                    if h != digest_cache[key]:
                        changes.append(dict(map=field, path=p, recorded=h, current=digest_cache[key]))
            applicability[scale][name] = dict(receipt=config[name], changes=changes)
    write(out / 'prior-applicability.json', applicability)
    write(out / 'method.json', dict(identity='r16-current-player-scenes/1', qualification='NOT_RUN',
        scope='Original current-source scene and failed-session cleanup at actual96/192DPI. No actual144DPI, source hot reload, glyph pressure,30cycle or performance acceptance.',
        method='Unchanged original runners, original24scene assertions andtwo separate audio-observed fatal windows per DPI. Current locked build and compiler/fixture closure; original audit case identities preserved. No display changes or foreground API.',
        windows=10, sameParentTransitions=8, originalSceneAssertions=48, additionalFatalWindows=4,
        expectedAudioStartStopPairs=448, hashes=before))
    receipts, failure = {}, None

    def command(name, args):
        child = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding='utf8', errors='replace',
                               timeout=780, creationflags=subprocess.CREATE_NO_WINDOW)
        write(out / (name + '-command.json'), dict(command=args, exit=child.returncode, stdout=child.stdout, stderr=child.stderr))
        return child

    def gate(scale, name, config):
        args = ['node', 'scripts/engine/' + config[name], str(build)]
        if name == 'failure' and 'failureHelper' in config:
            args.append(config['failureHelper'])
        child = command(scale + '-' + name, args)
        locations = re.findall(r'; (.+)\r?$', child.stdout, re.MULTILINE)
        assert len(locations) == 1, child.stdout[-1000:] + child.stderr[-1000:]
        path = Path(locations[0].strip()) / 'result.json'; result = read(path)
        receipts[scale][name] = str(path)
        print(json.dumps(dict(scale=scale, stage=name, status=result['status'], receipt=str(path))), flush=True)
        prior = read(config['previousNormal' if name == 'normal' else 'previousFailure'])
        assert [c['id'] for c in result['cases']] == [c['id'] for c in prior['cases']]
        assert child.returncode == 0 and result['status'] == 'PASS'
        assert len(result['cases']) == (3 if name == 'normal' else 2)
        assert all(c['status'] == 'PASS' for c in result['cases'])
        assert result['failures'] == result['skips'] == result['changedInputs'] == []
        for field in ['hashes', 'artifactHashes']:
            for p, h in result[field].items():
                assert sha(p) == h, p
        return path

    def audit(scale, name, config, arguments, count):
        child = command(scale + '-' + name, [sys.executable, '-X', 'utf8', 'scripts/engine/' + config[name], *map(str, arguments)])
        summary = json.loads(child.stdout.strip().splitlines()[-1])
        path = summary['path']; report = read(path); receipts[scale][name] = path
        print(json.dumps(dict(scale=scale, stage=name, status=report['status'], receipt=path)), flush=True)
        assert child.returncode == 0 and report['status'] == 'PASS', summary
        assert len(report['cases']) == count and all(c['status'] == 'PASS' for c in report['cases'])

    try:
        current = read(build)
        assert current['status'] == 'PASS' and current['failures'] == current['skips'] == current['changedInputs'] == []
        for field in ['hashes', 'artifactHashes']:
            for p, h in current[field].items():
                assert sha(p) == h, p
        for scale, config in CONFIG.items():
            receipts[scale] = {}
            normal = gate(scale, 'normal', config)
            audit(scale, 'normalAudit', config, [normal], 5 if scale == '100' else 6)
            failed = gate(scale, 'failure', config)
            audit(scale, 'failureAudit', config, [normal, failed], 3 if scale == '100' else 4)
        assert all(sha(p) == h for p, h in before.items())
    except Exception:
        failure = traceback.format_exc()
    result = dict(identity='r16-current-player-scenes/1', status='FAIL' if failure else 'CURRENT_ACTUAL100_AND200_SCENE_CASES_PASS',
        qualification='NOT_RUN', receipts=receipts, failure=failure, hashes=before,
        artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()},
        scope='Original synthetic-input scene/image/audio ownership only. Actual144DPI,30cycle,per-frameglyph and performance qualification remain separate.')
    write(out / 'result.json', result)
    print(json.dumps(dict(output=str(out / 'result.json'), status=result['status'], failure=failure)), flush=True)
    return int(failure is not None)


if __name__ == '__main__':
    raise SystemExit(main())
