"""Current full Studio regressions for the corrected em-size glyph geometry."""
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-text-em-journeys'
FAMILIES = {
    'input': ('scripts/engine/check-r16-mixed-workbench-input-trace.ts', 'scripts/engine/check-r16-mixed-workbench-input-evidence.py', 9),
    'scenes': ('scripts/engine/check-r16-mixed-workbench-scenes.ts', 'scripts/engine/check-r16-mixed-workbench-scenes-evidence.py', 11),
    'source': ('scripts/engine/check-r16-mixed-workbench-source.ts', 'scripts/engine/check-r16-mixed-workbench-source-evidence.py', 9),
}
HISTORICAL = {'input': 'preserved-first-150-percent-wheel-unit-failure',
              'scenes': 'original-owner-boundary-failure-and-source-preserved'}


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    build_path = Path(sys.argv[1]).resolve()
    input100 = Path(sys.argv[2]).resolve() if len(sys.argv) == 3 else None
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    helper = ROOT / 'scripts/engine/check-r16-warm-pcm-journeys.py'
    module_spec = importlib.util.spec_from_file_location('warm_pcm_specialization', helper)
    module = importlib.util.module_from_spec(module_spec)
    module_spec.loader.exec_module(module)
    selected = [Path(__file__), build_path, helper, 'docs/testing/R16-TEXT-EM-METRICS.json',
                'docs/testing/R16-WARM-PCM-JOURNEYS.json', 'lib/roadmap.ts',
                'docs/design/ENGINE-FUNCTIONAL-PLAN.json', *[p for row in FAMILIES.values() for p in row[:2]]]
    before = {str(p): sha(p) for p in selected}
    if input100:
        before[str(input100)] = sha(input100)
    write(out / 'method.json', dict(identity='r16-text-em-journeys/1',
        reason='A proven Studio font-size correction changes actual glyph geometry at all three scales.',
        scope='Nine sequential ordinary Studio parents; original 87 cases. No RSS/GPU/device or formal acceptance.',
        build=str(build_path), originalInputProbeUnchanged=True,
        reusedInput100=str(input100) if input100 else None,
        reusePolicy='A supplied completed diagnostic parent retains all nine original input cases; the added command timeline does not replace the earlier unexplained startup failure.',
        pcmSpecialization='Only the previously approved 8/12/20-to-4 decode-count adaptation; exact reversible maps retained.',
        hashes=before))
    journeys, audits, generated, checked = {}, {}, [], {}
    failure = None
    try:
        build = read(build_path)
        assert build['status'] == 'PASS' and not build['changedInputs'] and not build['skips']
        for field in ['hashes', 'artifactHashes']:
            for p, h in build[field].items():
                assert sha(p) == h, p
        for family, (runner, auditor, count) in FAMILIES.items():
            if family != 'input':
                output = out / (family + '.ts')
                module.specialize(ROOT / runner, output, family, False)
                runner = str(output)
                output = out / (family + '-audit.py')
                module.specialize(ROOT / auditor, output, family, True)
                auditor = str(output)
                generated += [runner, auditor, str(out / (family + '.patches.json')),
                              str(out / (family + '-audit.patches.json'))]
            journeys[family] = []
            for dpi in [1, 1.5, 2]:
                if family == 'input' and dpi == 1 and input100:
                    path = input100
                    exit_code = 0
                else:
                    command = ['node', runner, str(dpi), str(build_path)]
                    done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8',
                        errors='replace', timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
                    write(out / f'{family}-{dpi}-command.json', dict(command=command, exitCode=done.returncode,
                        stdout=done.stdout, stderr=done.stderr))
                    locations = re.findall(r'; (.+)\r?$', done.stdout, re.MULTILINE)
                    assert len(locations) == 1, (done.stdout[-1000:], done.stderr[-1000:])
                    path = Path(locations[0].strip()) / 'result.json'
                    exit_code = done.returncode
                journeys[family].append(str(path))
                gate = read(path)
                print(json.dumps(dict(family=family, dpi=dpi, status=gate['status'], receipt=str(path))), flush=True)
                assert exit_code == 0 and gate['status'] == 'PASS', str(path)
                assert not gate['changedInputs'] and not gate['skips']
                raw = read(gate['cases'][0]['details']['receipt'])
                assert raw['status'] == 'PASS' and len(raw['cases']) == count
                assert all(row['status'] == 'PASS' for row in raw['cases'])
                for field in ['hashes', 'artifactHashes']:
                    for p, h in gate[field].items():
                        resolved = str((ROOT / p).resolve())
                        if resolved not in checked:
                            checked[resolved] = sha(resolved)
                        assert checked[resolved] == h, p
            command = [sys.executable, '-X', 'utf8', auditor, *journeys[family]]
            done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8',
                errors='replace', timeout=240, creationflags=subprocess.CREATE_NO_WINDOW)
            write(out / f'{family}-audit-command.json', dict(command=command, exitCode=done.returncode,
                stdout=done.stdout, stderr=done.stderr))
            row = json.loads(done.stdout.strip().splitlines()[-1])
            path = row.get('path') or row.get('output') or row.get('result')
            assert path, row
            audits[family] = path
            audit = read(path)
            failed = [c for c in audit['cases'] if c['status'] != 'PASS']
            print(json.dumps(dict(family=family, auditStatus=audit['status'],
                retainedHistoricalFailures=[c['id'] for c in failed], audit=path)), flush=True)
            assert all(c['id'] == HISTORICAL.get(family) for c in failed), failed
            assert done.returncode == (1 if failed else 0)
        assert all(sha(p) == h for p, h in before.items())
    except Exception:
        failure = traceback.format_exc()
    report = dict(identity='r16-text-em-journeys/1', qualification='NOT_RUN',
        status='FAIL' if failure else 'CURRENT_EM_JOURNEYS_PASS_HISTORICAL_AUDIT_FAILURES_PRESERVED',
        failure=failure, journeys=journeys, audits=audits, generated=generated,
        checkedCurrentBindings=len(checked), hashes=before,
        artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()},
        scope='Current font em-size functional regression only; no full-round acceptance or memory improvement claim.')
    write(out / 'result.json', report)
    print(json.dumps({'status': report['status'], 'receipt': str(out / 'result.json'), 'failure': failure}), flush=True)
    return int(failure is not None)


if __name__ == '__main__':
    raise SystemExit(main())
