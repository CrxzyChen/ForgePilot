"""Apply the approved PCM ownership count to original full Studio journeys."""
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
CONTRACT = ROOT / 'docs/testing/R16-WARM-PCM-JOURNEYS.json'
PREVIOUS = ROOT / 'artifacts/engine-functional/r16-current-workbench-acceptance/run-_8_3qbsy'
BASE = ROOT / 'artifacts/engine-functional/r16-warm-pcm-journeys'


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def specialize(original, output, family, auditor):
    text = original.read_text(encoding='utf8')
    patches = []
    def replace(before, after):
        nonlocal text
        assert text.count(before) == 1, (str(original), before, text.count(before))
        text = text.replace(before, after)
        patches.append(dict(original=before, replacement=after, occurrences=1))
    if auditor:
        if family == 'scenes':
            replace("assert after['decodes'] == before['decodes']+4", "assert after['decodes'] == before['decodes'] == 4")
            replace("assert audio['decodes'] == 20", "assert audio['decodes'] == 4")
        else:
            replace("assert row['audio']['decodes']==8", "assert row['audio']['decodes']==4")
            replace("assert row['audio']['decodes']==12", "assert row['audio']['decodes']==4")
            replace("'pcmDecodes':12", "'pcmDecodes':4")
    else:
        if family == 'scenes':
            replace('assert.equal(audioAfter.decodes,audioBefore.decodes+4);',
                    'assert.equal(audioBefore.decodes,4);assert.equal(audioAfter.decodes,4);')
            replace("cases.push({id:'mixed32voice-scene-and-final-audio-native-retirement'",
                    "assert.equal(audio.decodes,4);cases.push({id:'mixed32voice-scene-and-final-audio-native-retirement'")
        else:
            replace("cases.push({id:'mixed-source-reopen-final-audio-and-native-retirement'",
                    "assert.equal(closed.audio.decodes,4);cases.push({id:'mixed-source-reopen-final-audio-and-native-retirement'")
        replace('const inputs = [', 'const inputs = [\n' + ''.join('  ' + json.dumps(str(p)) + ',\n'
                for p in [Path(__file__).resolve(), CONTRACT, output, output.with_suffix('.patches.json')]))
        for match in list(re.finditer(r'''from (["'])(\.[^"']+)\1''', text)):
            replace(match.group(0), 'from ' + json.dumps((original.parent / match.group(2)).resolve().as_uri()))
    output.write_text(text, encoding='utf8')
    write(output.with_suffix('.patches.json'), dict(identity='r16-warm-pcm-journeys/1', family=family,
        auditor=auditor, original=str(original), originalSha256=sha(original), generatedSha256=sha(output),
        patches=patches, contractSha256=sha(CONTRACT)))


def main():
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    prior = read(PREVIOUS / 'result.json')
    assert prior['status'] == 'FAIL' and len(prior['journeys']['input']) == 3
    reuse = PREVIOUS / 'build-reuse-result.json'
    families = {
        'scenes': ('scripts/engine/check-r16-mixed-workbench-scenes.ts', 'scripts/engine/check-r16-mixed-workbench-scenes-evidence.py', 11),
        'source': ('scripts/engine/check-r16-mixed-workbench-source.ts', 'scripts/engine/check-r16-mixed-workbench-source-evidence.py', 9),
    }
    before = {str(p): sha(p) for p in [Path(__file__).resolve(), CONTRACT,
        ROOT / 'docs/testing/R16-PCM-WARM-CACHE-ADOPTION.json', PREVIOUS / 'result.json', reuse,
        *[ROOT / p for row in families.values() for p in row[:2]] ]}
    write(out / 'before.json', before)
    journeys, audits, failure, generated = {}, {}, None, {}
    try:
        for path in [reuse, *map(Path, prior['journeys']['input'])]:
            receipt = read(path)
            assert receipt['status'] == 'PASS' and receipt['changedInputs'] == receipt['skips'] == []
            for name in ['hashes', 'artifactHashes']:
                for p, expected in receipt.get(name, {}).items():
                    assert sha(p) == expected, p
        journeys['input'] = prior['journeys']['input']
        audits['input'] = prior['audits']['input']
        for family, (runner, auditor, count) in families.items():
            runner_path, audit_path = out / (family + '.ts'), out / (family + '-audit.py')
            specialize(ROOT / runner, runner_path, family, False)
            specialize(ROOT / auditor, audit_path, family, True)
            generated[family] = dict(runner=str(runner_path), auditor=str(audit_path))
            journeys[family] = []
            for dpi in [1, 1.5, 2]:
                command = ['node', str(runner_path), str(dpi), str(reuse)]
                done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace',
                    timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
                write(out / f'{family}-{dpi}-command.json', dict(command=command, exitCode=done.returncode,
                    stdout=done.stdout, stderr=done.stderr))
                candidates = re.findall(r'; (.+)\r?$', done.stdout, re.MULTILINE)
                assert len(candidates) == 1, done.stdout[-1000:] + done.stderr[-1000:]
                path = Path(candidates[0].strip()) / 'result.json'
                gate = read(path); journeys[family].append(str(path))
                print(json.dumps(dict(family=family, dpi=dpi, status=gate['status'], receipt=str(path))), flush=True)
                assert done.returncode == 0 and gate['status'] == 'PASS', str(path)
                assert gate['changedInputs'] == gate['skips'] == []
                detail = gate['cases'][0]['details']
                assert detail['cases'] == count
                raw = read(detail['receipt'])
                assert len(raw['cases']) == count and all(c['status'] == 'PASS' for c in raw['cases'])
            command = [sys.executable, '-X', 'utf8', str(audit_path), *journeys[family]]
            done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8', errors='replace',
                timeout=240, creationflags=subprocess.CREATE_NO_WINDOW)
            write(out / (family + '-audit-command.json'), dict(command=command, exitCode=done.returncode,
                stdout=done.stdout, stderr=done.stderr))
            row = json.loads(done.stdout.strip().splitlines()[-1])
            path = row.get('path') or row.get('output') or row.get('result'); assert path
            audits[family] = path
            audit = read(path)
            failed = [c for c in audit['cases'] if c['status'] != 'PASS']
            print(json.dumps(dict(family=family, auditStatus=audit['status'],
                                 failedCases=[c['id'] for c in failed], audit=path)), flush=True)
            assert all(family == 'scenes' and c['id'] == 'original-owner-boundary-failure-and-source-preserved' for c in failed), failed
            assert done.returncode == int(bool(failed))
        assert all(sha(p) == h for p, h in before.items())
    except Exception:
        failure = traceback.format_exc()
    result = dict(identity='r16-warm-pcm-journeys/1',
        status='FAIL' if failure else 'CURRENT_87_JOURNEYS_PASS_HISTORICAL_AUDIT_FAILURES_PRESERVED',
        qualification='NOT_RUN', failure=failure, journeys=journeys, audits=audits, generated=generated,
        hashes=before, artifactHashes={str(p): sha(p) for p in out.iterdir() if p.is_file()})
    write(out / 'result.json', result)
    print(json.dumps(dict(output=str(out / 'result.json'), status=result['status'], failure=failure)), flush=True)
    return int(failure is not None)


if __name__ == '__main__':
    raise SystemExit(main())
