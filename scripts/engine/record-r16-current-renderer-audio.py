"""Admit scoped current Electron checks without promoting formal task status."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()

def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p

result = read(BASE / 'result.json')
assert result['status'] == 'PASS' and result['changedInputs'] == []
assert result['preactorSha256'] == sha(BASE / 'preactor.json')
verify(result['hashes'])
assert [r['name'] for r in result['results']] == ['scheduled-default', 'hook-dpi-1', 'hook-dpi-1.5', 'hook-dpi-2']
reports = []
for row in result['results']:
    assert row['status'] == 'PASS' and row['processExit'] == 0
    assert row['receiptSha256'] == sha(row['receipt'])
    assert row['logSha256'] == sha(row['log'])
    gate = read(row['receipt'])
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
    verify({**gate['hashes'], **gate['artifactHashes']})
    details = gate['cases'][0]['details']
    raw_path = details.get('result', details.get('report'))
    raw = read(raw_path)
    assert raw['status'] == 'PASS'
    if row['name'] == 'scheduled-default':
        assert raw['actualWebAudio'] and not raw['audibleQualified']
        assert len(raw['realStarts']) == 96 and raw['diagnostics'] == []
        assert len(raw['contexts']) == 3
        assert all(c['retired'] and c['starts'] == 32 for c in raw['contexts'])
    else:
        assert len(raw['records']) == details['assertions'] == 6
        assert raw['records'][0]['state']['dpr'] == details['dpi']
    reports.append(ref(raw_path))

record_path = BASE / 'current-functional-record.json'
assert not record_path.exists()
record = dict(identity='r16-current-renderer-audio-record/1', status='CURRENT_DEFAULT_WEBAUDIO_AND_HOOK_SCALE_MATRIX_VERIFIED',
              collector=ref(BASE / 'result.json'), rawReports=reports, originalGateCases=4,
              hookAssertions=18, realScheduledStarts=96, currentInputBindings=len(result['hashes']),
              visualReview=dict(status='INSPECTED', scales=[1, 2], observations='Audio popover and controls are legible and contained in the viewport; three scales also retain original automated geometry/token assertions.'),
              scope='Actual isolated Electron default WebAudio and real Studio Hook/toolbar with injected publications; process-local scale factors 1/1.5/2. Does not establish full Workbench/public-project delivery, endpoint loopback, acoustic playback, physical device loss, a second physical output, OS DPI or performance qualification.',
              productSourceChanged=False, isolatedElectronProcessesStarted=True, defaultWebAudioStarted=True,
              physicalSecondOutput='DEFERRED_NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
              formalProgress=dict(accepted=33, total=48))
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
before = status_path.read_bytes()
(BASE / 'v2-status-before.json').write_bytes(before)
status = json.loads(before)
status['receipts']['currentRendererAudio'] = ref(record_path)
status['verification']['currentRendererAudioGateCases'] = 4
status['verification']['currentRendererAudioHookAssertions'] = 18
status['verification']['currentRendererAudioRealStarts'] = 96
status['windowsOrDevicesStarted'] = True
status['next'][1] = 'Current public/compiler, control/Worker/native and isolated real Electron default WebAudio/Hook slices have scoped current evidence. Refresh the affected ordinary full Workbench public-project endpoint-loopback path next; isolated injected-publication checks do not qualify that delivery path or whole tasks.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(record_path), originalGateCases=4, hookAssertions=18, realScheduledStarts=96, formalProgress='33/48', qualification='NOT_RUN')))
