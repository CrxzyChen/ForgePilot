"""Original owned Player wheel journeys with an existing source-bound observer."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import traceback
import os

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-NATIVE-UI-SCROLL-WORK.json'


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def main():
    policy = read(CONFIG)
    base = ROOT / 'artifacts/engine-functional/r16-native-ui-scroll-work'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    hashes = {}
    for path, expected in policy['inputs'].items():
        assert sha(path) == expected, 'Changed frozen input: ' + path
        hashes[str((ROOT / path).resolve())] = expected
    audit = read(policy['nativeObserverAudit'])
    assert audit['status'] == 'PASS' and audit['full'] and not audit['skips'] and not audit['failures']
    for path, expected in audit['hashes'].items():
        assert sha(path) == expected, 'Changed observer lineage: ' + path
        hashes[str((ROOT / path).resolve())] = expected
    cases = []
    env = dict(os.environ, AI_GAME_PLAYER_OBSERVE_UI_WORK='1')
    for offset in policy['offsets']:
        folder = out / ('wheel-' + str(offset))
        folder.mkdir()
        command = ['python', '-X', 'utf8', str(ROOT / policy['helper']),
                   policy['binary'], policy['package'], str(folder), str(offset)]
        proc = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True,
                              encoding='utf8', errors='replace', timeout=90,
                              creationflags=subprocess.CREATE_NO_WINDOW)
        (folder / 'process.json').write_text(json.dumps(dict(command=command, exit=proc.returncode,
            environment={'AI_GAME_PLAYER_OBSERVE_UI_WORK':'1'}, stdout=proc.stdout, stderr=proc.stderr),
            ensure_ascii=False, indent=2) + '\n', encoding='utf8')
        try:
            assert proc.returncode == 0, proc.stdout + proc.stderr
            result = read(folder / 'result.json')
            assert result['status'] == 'PASS' and not result['failures'] and not result['skips']
            assert result['monitorSelection']['verifiedWindowDpi'] == 144
            original = read(policy['originalRaw'] + '/wheel-' + str(offset) + '/result.json')
            assert [c['id'] for c in result['cases']] == [c['id'] for c in original['cases']]
            assert len(result['cases']) == policy['originalAssertionsPerWindow']
            assert all(c['status'] == 'PASS' for c in result['cases'])
            posted = [p for p in result['posted'] if p['message'] == 0x20a]
            assert len(posted) == 1
            tick = posted[0]['tick']
            presents = [r for r in result['trace'] if r['stage'] == 'present-submitted']
            assert all('uiResources' in r['details'] for r in presents)
            before = next(r for r in reversed(presents) if r['tick'] < tick)
            left = before['details']['uiResources']
            assert left is not None
            expected_changed = result['wheel']['clampedTarget'] > 0
            after = next(r for r in presents if r['sequence'] > before['sequence'] and r['tick'] >= tick
                         and r['details']['uiResources'] is not None
                         and (r['details']['uiResources']['work']['rangeSelections'] > left['work']['rangeSelections']
                              if expected_changed else r['tick'] > tick))
            right = after['details']['uiResources']
            assert all(left[k] == right[k] for k in ('document', 'sourceSha256', 'viewport', 'dpi'))
            visited = right['work']['layoutNodes'] - left['work']['layoutNodes']
            selections = right['work']['rangeSelections'] - left['work']['rangeSelections']
            assert type(visited) is int and 0 <= visited <= policy['visitedNodeMax']
            assert selections == (1 if expected_changed else 0)
            if not expected_changed:
                assert visited == 0
            rows = result['wheel']['retainedRows']
            assert 0 < len(rows) <= policy['fractionalRowMax']
            assert result['audioCheck']['starts'] == result['audioCheck']['terminalStops'] == 32
            assert result['audioCheck']['hotRestarts'] == 0
            case = dict(id='original-wheel-' + str(offset) + '-with-native-work', status='PASS',
                details=dict(originalAssertions=len(result['cases']), actualDpi=144, postedTick=tick,
                    beforeSequence=before['sequence'], afterSequence=after['sequence'],
                    before=left['work'], after=right['work'], visitedNodes=visited, rangeSelections=selections,
                    normalizedDelta=result['wheel']['normalizedLogicalDelta'],
                    exactFrozenOffset=result['wheel']['exactFrozenOffset'], retainedRows=len(rows),
                    originalResult=str(folder / 'result.json'), sourceOrViewportChanged=False))
        except Exception:
            case = dict(id='original-wheel-' + str(offset) + '-with-native-work', status='FAIL',
                        error=traceback.format_exc())
        cases.append(case)
        print(json.dumps(dict(offset=offset, status=case['status'],
            visited=case.get('details', {}).get('visitedNodes'), error=case.get('error'))), flush=True)
    for path in (CONFIG, __file__):
        hashes[str((ROOT / path).resolve())] = sha(path)
    artifact_hashes = {str(p):sha(p) for p in out.rglob('*') if p.is_file()}
    failures = [case for case in cases if case['status'] != 'PASS']
    result = dict(identity=policy['identity'], status='FAIL' if failures else 'PASS', cases=cases,
        failures=failures, skips=[], changedInputs=[], hashes=hashes, artifactHashes=artifact_hashes,
        qualification='NOT_RUN', formalAdmission=False, sourceEquivalentObserverOnly=True,
        rootProductOrDefaultBinaryChanged=False,
        scope='Seven complete unchanged original actual144DPI wheel journeys with existing source-equivalent read-only native UI counter observer. Not whole timing/observer-neutrality/device/memory qualification; exactFrozenOffset:false remains explicit.')
    path = out / 'result.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path), cases=len(cases), failures=len(failures))), flush=True)
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
