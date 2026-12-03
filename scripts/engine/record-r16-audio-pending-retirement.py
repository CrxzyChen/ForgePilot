"""Verify the narrow retirement repair without promoting round qualification."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASELINE = 'artifacts/engine-functional/R16/audio-pending-retirement/run-st16ty/result.json'
CURRENT = [
    ('artifacts/engine-functional/R16/audio-pending-retirement/run-kSOltS/result.json', 7),
    ('artifacts/engine-functional/R16/studio-audio-host/run-SxB0sy/result.json', 9),
    ('artifacts/engine-functional/R16/audio2-device/run-R0oK7f/result.json', 9),
    ('artifacts/engine-functional/R16/audio2-output/run-lQf23L/result.json', 11),
    ('artifacts/engine-functional/R16/pcm-cache-web-audio/run-HOX9P8/result.json', 1),
    ('artifacts/engine-functional/R16/pcm-scan-semantics/run-jXsRV0/result.json', 3),
]
PRODUCT = 'studio/electron/renderer/native-audio-output-v2.ts'
CHECK = 'scripts/engine/check-r16-audio-pending-retirement.ts'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def verify():
    baseline = read(BASELINE)
    assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 7
    assert len(baseline['cases']) == 7 and not baseline['skips'] and not baseline['changedInputs']
    for source, snapshot in baseline['sourceSnapshots'].items():
        assert digest((ROOT / BASELINE).parent / snapshot) == baseline['hashes'][source], source
    original = ((ROOT / BASELINE).parent / baseline['sourceSnapshots'][PRODUCT]).read_text(encoding='utf-8')
    expected = original.replace('  #pumping = false;\n', '  #pumping = false;\n  #pumpTask: Promise<void> | undefined;\n', 1)
    expected = expected.replace('      void this.#pump();', '      this.#pumpTask = this.#pump();', 1)
    expected = expected.replace('    const close = this.#tail.then(() => this.#retire());', '''    const close = this.#tail.then(async () => {
      await this.#retire();
      // Invalidation prevents late publication, but does not retire pending
      // resource I/O or PCM decoding. Keep terminal ownership until that lane
      // settles; the controller's existing deadline still bounds caller wait.
      await this.#pumpTask;
    });''', 1)
    assert expected == (ROOT / PRODUCT).read_text(encoding='utf-8'), 'unreviewed product difference'
    original_check = ((ROOT / BASELINE).parent / baseline['sourceSnapshots'][CHECK]).read_text(encoding='utf-8')
    assert original_check.replace('for (const timer of [...timers])', 'for (const timer of timers)') == (ROOT / CHECK).read_text(encoding='utf-8'), 'baseline assertions changed'
    bindings = {}
    for receipt, count in CURRENT:
        report = read(receipt)
        assert report['status'] == 'PASS'
        assert len(report['cases']) == count and all(c['status'] == 'PASS' for c in report['cases'])
        assert not report['failures'] and not report['skips'] and not report['changedInputs']
        assert report['hashes'][PRODUCT] == digest(ROOT / PRODUCT)
        for path, sha in {**report['hashes'], **report['artifactHashes']}.items():
            assert digest(ROOT / path) == sha, path
            assert bindings.get(path, sha) == sha, path
            bindings[path] = sha
        bindings[receipt] = digest(ROOT / receipt)
    assert [c['id'] for c in baseline['cases']] == [c['id'] for c in read(CURRENT[0][0])['cases']]
    for case in read(CURRENT[0][0])['cases']:
        work = case['details']['work']
        assert work['decodeLanes'] == work['reservedBytes'] == work['residentBytes'] == work['activeVoices'] == 0
        assert not work['available']
    bindings[BASELINE] = digest(ROOT / BASELINE)
    bindings[str(Path(__file__).relative_to(ROOT)).replace('\\', '/')] = digest(Path(__file__))
    base = ROOT / 'artifacts/engine-functional/r16-audio-pending-retirement'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
    record = {
        'identity': 'r16-audio-pending-retirement-record/1', 'status': 'PASS',
        'scope': 'TERMINAL_OUTPUT_RESOURCE_LANE_OWNERSHIP_ONLY',
        'baseline': {'path': BASELINE, 'failures': 7, 'immutableSnapshotsVerified': True},
        'current': [{'path': path, 'passedCases': count} for path, count in CURRENT],
        'caseCount': sum(count for _, count in CURRENT), 'failures': [], 'skips': [],
        'sourceBindings': bindings, 'bindingCount': len(bindings),
        'qualification': 'INCOMPLETE', 'formalAdmission': False,
        'formalProgress': {'accepted': 33, 'total': 48, 'R16': '3/6', 'R17': '0/6'},
        'limits': [
            'Pending-I/O fault cases use production owners and controlled operations; no real endpoint failure is inferred.',
            'Actual WebAudio cold/warm playback, recovery and retirement passed separately; no loopback or second-endpoint qualification.',
            'The five-second deadline limits replies, not native I/O lifetime. Unsettled I/O stays owned and blocks successors.',
            'Prior Workbench/memory recordings retain their old output-source binding and are not readmitted for this repair.',
            'No complete memory, GPU timing or performance qualification is inferred; physical second endpoint remains DEFERRED_NOT_RUN.',
        ],
    }
    target = out / 'record.json'
    target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'status': 'PASS', 'path': str(target), 'sha256': digest(target), 'bindings': len(bindings), 'cases': record['caseCount']}))


if __name__ == '__main__':
    verify()
