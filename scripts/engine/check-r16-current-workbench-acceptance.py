"""Run original UI journeys against the currently bound Workbench build."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-workbench-acceptance'
BUILD = 'artifacts/engine-functional/R16/memory-timeline-lifecycle-repetition-1/run-ymVeMZ/result.json'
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
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def main():
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    before = {p: sha(p) for p in [__file__, BUILD, 'scripts/engine/r16-mixed-workbench-input-probe.mjs',
              'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
              *[p for row in FAMILIES.values() for p in row[:2]]]}
    write(out / 'method.json', dict(identity='r16-current-workbench-acceptance/1',
        scope='Current ordinary Studio input, scene and source journey refresh. No formal task acceptance, actual Player144DPI or performance qualification.',
        reason='Old whole-source journey bindings precede current host, retirement, font/glyph and PCM changes.',
        plan='Three sequential independent parents at Chromium DPR1/1.5/2 per original family. Preserve all87 original cases and every source assertion. Reuse byte-verified current app; never rebuild or replace active client.',
        auditPolicy='Run original auditors unchanged. Historical complete-source closure failures remain FAIL; only separately named current journey/matrix/negative cases can pass.',
        hashes=before, qualification='NOT_RUN'))
    journeys, audits, failure = {}, {}, None
    try:
        original = read(BUILD)
        assert original['status'] == 'PASS' and original['changedInputs'] == original['skips'] == []
        assert original['cases'][0]['status'] == 'PASS' and original['cases'][0]['details']['fullWorkbench']
        assert original['cases'][0]['details']['cycles'] == 39
        checked = {}
        for field in ['hashes', 'artifactHashes']:
            for path, expected in original[field].items():
                resolved = str((ROOT / path).resolve())
                if resolved not in checked:
                    checked[resolved] = sha(resolved)
                assert checked[resolved] == expected, path
        app = Path(original['cases'][0]['details']['receipt']).parent / 'app'
        assert (app / 'dist/electron/main/main.js').is_file()
        reuse = out / 'build-reuse-result.json'
        write(reuse, dict(status='PASS', qualification='NOT_RUN', changedInputs=[], skips=[], failures=[],
            scope='Source/binary/build reuse only; parent memory trend remains REVIEW_REQUIRED.',
            cases=[dict(id='current-build-source-and-artifact-bindings-match', status='PASS',
                        details=dict(appRoot=str(app), source=BUILD, checkedBindings=len(checked)))],
            hashes={**original['hashes'], BUILD: sha(BUILD), str(Path(__file__)): sha(__file__)},
            artifactHashes=original['artifactHashes']))

        for family, (runner, auditor, count) in FAMILIES.items():
            journeys[family] = []
            for dpi in [1, 1.5, 2]:
                command = ['node', runner, str(dpi), str(reuse)]
                done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace',
                    timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
                write(out / f'{family}-{dpi}-command.json', dict(command=command, exitCode=done.returncode,
                    stdout=done.stdout, stderr=done.stderr))
                locations = re.findall(r'; (.+)\r?$', done.stdout, re.MULTILINE)
                assert len(locations) == 1, f'{family}/{dpi}: missing receipt: {done.stdout[-800:]} {done.stderr[-800:]}'
                path = Path(locations[0].strip()) / 'result.json'
                gate = read(path)
                journeys[family].append(str(path))
                print(json.dumps(dict(family=family, dpi=dpi, status=gate['status'], receipt=str(path))), flush=True)
                assert done.returncode == 0 and gate['status'] == 'PASS', str(path)
                assert gate['changedInputs'] == gate['skips'] == [] and len(gate['cases']) == 1
                detail = gate['cases'][0]['details']
                assert gate['cases'][0]['status'] == 'PASS' and detail['cases'] == count
                raw = read(detail['receipt'])
                assert raw['status'] == 'PASS' and len(raw['cases']) == count
                assert all(c['status'] == 'PASS' for c in raw['cases']) and not raw['errors']
            command = [sys.executable, '-X', 'utf8', auditor, *journeys[family]]
            done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace',
                timeout=240, creationflags=subprocess.CREATE_NO_WINDOW)
            write(out / f'{family}-audit-command.json', dict(command=command, exitCode=done.returncode,
                stdout=done.stdout, stderr=done.stderr))
            row = json.loads(done.stdout.strip().splitlines()[-1])
            path = row.get('path') or row.get('output') or row.get('result')
            assert path, row
            audits[family] = path
            audit = read(path)
            failed = [c for c in audit['cases'] if c['status'] != 'PASS']
            print(json.dumps(dict(family=family, auditStatus=audit['status'],
                                 failedCases=[c['id'] for c in failed], audit=path)), flush=True)
            # Historical closure is explicitly separate, never relabelled PASS.
            assert all(c['id'] == HISTORICAL.get(family) for c in failed), failed
            assert done.returncode == (1 if failed else 0)
        assert all(sha(p) == digest for p, digest in before.items())
    except Exception:
        failure = traceback.format_exc()
    report = dict(identity='r16-current-workbench-acceptance/1',
        status='FAIL' if failure else 'CURRENT_JOURNEYS_PASS_HISTORICAL_AUDIT_FAILURES_PRESERVED',
        qualification='NOT_RUN', journeys=journeys, audits=audits, failure=failure,
        originalRunnersAndAuditorsUnchanged=all(sha(p) == h for p, h in before.items()),
        hashes=before, artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()},
        scope='Ordinary Studio Chromium DPR journey evidence only. No physical Player144DPI, global formal case or performance acceptance inferred.')
    write(out / 'result.json', report)
    print(json.dumps(dict(output=str(out / 'result.json'), status=report['status'], failure=failure)), flush=True)
    return int(failure is not None)


if __name__ == '__main__':
    raise SystemExit(main())
