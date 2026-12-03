"""Record scoped GPU close delivery without advancing formal R16 admission."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()


paths = {
    'build': 'artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/build-binding.json',
    'matrix': 'artifacts/engine-functional/r16-player-gpu-close-current/run-v_rta4kf/result.json',
    'audit': 'artifacts/engine-functional/r16-player-gpu-close-audit/record-yvsc6c71/record.json',
    'faultAudit': 'artifacts/engine-functional/r16-gpu-readback-fault-probe/audit-5yu3lnif/record.json',
    'faultWindow': 'artifacts/engine-functional/r16-gpu-fault-window-retirement/run-by504zh6/result.json',
    'initialUnitTests': 'artifacts/engine-functional/r16-player-gpu-close-unit/record-4tw2moku/record.json',
    'failureBaseline': 'artifacts/engine-functional/r16-player-gpu-close-baseline/run-lfxlgftl/result.json',
}
values = {k:read(ROOT/p) for k, p in paths.items()}
assert values['build']['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
assert values['matrix']['status'] == 'PASS_SCOPED_COLLECTION'
assert values['audit']['status'] == 'PASS_SCOPED_EVIDENCE' and len(values['audit']['cases']) == 7
assert values['faultAudit']['status'] == 'PASS_SCOPED_GPU_FAULT_BOUNDARY'
assert values['faultWindow']['status'] == 'PASS_SCOPED_FAULT_RETIREMENT'
assert values['failureBaseline']['status'] == 'BASELINE_CONFIRMED_GPU_EXPORT_MISSING'
hashes = {}
for key in ['audit', 'faultAudit', 'faultWindow']:
    for p, h in {**values[key]['hashes'], **values[key].get('artifactHashes', {})}.items():
        assert sha(p) == h, p
        hashes[p] = h
for p, h in values['build']['protectedHashes'].items(): assert sha(p) == h, p

# Independent raw terminal-window check, including exact expected voice IDs and
# ordered live-owner accounting rather than merely matching start/stop counts.
fault = values['faultWindow']
assert fault['changedInputs'] == [] and [c['label'] for c in fault['cases']] == ['baseline', 'current']
fault_folder = (ROOT/paths['faultWindow']).parent
current = fault['cases'][1]
assert current['exit'] == 0 and current['forced'] is False
trace = [json.loads(s) for s in (fault_folder/'current/stderr.jsonl').read_text(encoding='utf8').splitlines()]
assert [r['sequence'] for r in trace] == list(range(len(trace)))
assert all(r['stage'] != 'trace-truncated' and int(r['clockBridge']['unixBeforeNs']) <= int(r['clockBridge']['unixAfterNs']) for r in trace)
last = [r for r in trace if r['stage'] == 'present-submitted'][-1]
exit_ms = (int(current['endUtcNs'])-int(last['clockBridge']['unixBeforeNs']))/1e6
assert exit_ms == current['finalPresentToExitUpperMs'] <= 2000
assert abs(int(current['endUtcNs'])-int(current['startUtcNs'])-int(current['elapsedMonotonicNs'])) <= 20_000_000
outputs = [json.loads(s) for s in (fault_folder/'current/stdout.jsonl').read_text(encoding='utf8').splitlines()]
audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
smoke = next(r for r in outputs if r.get('kind') == 'ai-game-player/window-smoke')
ended = [r for r in trace if r['stage'] == 'window-loop-ended']
assert len(ended) == 1 and ended[0]['details']['failure'] is None
assert ended[0]['details']['gpuFrameTimings'] == smoke['gpuFrameTimings'] == current['gpu']
assert current['gpu']['status'] == 'FAIL' and 'Buffer::map_async' in current['gpu']['reason'] and current['gpu']['scopeErrors']
assert smoke['framesPresented'] == 120 and smoke['deviceRecoveryAttempts'] == 0
assert ended[0]['details']['nativeUiRetirement'] == smoke['nativeUiRetirement'] == current['ui']
assert current['ui']['status'] == 'completed' and current['ui']['after']['closed'] and current['ui']['after']['glyphResidency']['entries'] == 0
assert audio['status'] == 'complete' and audio['retired'] and audio['failure'] is None and not audio['truncated'] and not audio['clockFailed']
assert [r['sequence'] for r in audio['records']] == list(range(len(audio['records'])))
live, starts, stops = set(), set(), set()
for row in audio['records']:
    if row['stage'] == 'device-start-accepted':
        voice = row['voice']['id']; assert voice not in starts
        starts.add(voice); live.add(voice)
    elif row['stage'] == 'device-stop-issued':
        voice = row['voice']['id']; assert voice in live and voice not in stops and row['reason'] == 'output-stop'
        live.remove(voice); stops.add(voice)
    elif row['stage'] == 'device-batch-committed': assert row['liveVoices'] == len(live)
assert starts == stops == {f'voice:neutral-{i:02d}' for i in range(32)} and not live
assert fault['cases'][0]['exit'] == 101 and fault['cases'][0]['status'] == 'EXPECTED_BASELINE_PANIC'
assert 'Buffer::map_async' in (fault_folder/'baseline/stderr.jsonl').read_text(encoding='utf8')

cases = values['matrix']['cases']
on = [c['gpuAudit'] for c in cases if c['observed']]
summary = dict(actualDpi=[96,144], missingCurrentDpi=[192], parents=12, actions=240, exactPairedRgbImages=258,
    associatedGpuPresentations=sum(c['associatedPresentations'] for c in on),
    maxInputP95Ms=max(c['p95UpperBoundMs'] for c in cases), maxCloseMs=max(c['closeMs'] for c in on),
    maxObserverMs=max(c['observerMs'] for c in on), maxMainPassGpuMs=max(c['gpuMaxMs'] for c in on),
    normalAudioPairs=384, faultAudioPairs=32, faultAutomaticLimitToExitMs=exit_ms)
base = ROOT/'artifacts/engine-functional/r16-player-gpu-close-record'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
for p in [*paths.values(), __file__]: hashes[str(Path(p).resolve())] = sha(p)
record = dict(identity='r16-player-gpu-close-delivery/1', status='SCOPED_NATIVE_GPU_CLOSE_IMPLEMENTED_AND_VERIFIED',
    receipts={k:dict(path=p, sha256=sha(ROOT/p)) for k,p in paths.items()}, hashes=hashes, summary=summary,
    unitTestScope='12initial implementation tests passed with0failed/0ignored; original test bodies preserved. The subsequent error-scope change is covered by3real-device fault probes, the final12window matrix and the terminal-device-loss window. No claim of a new full Rust suite.',
    preservedFailures=['Original299CPU presentations with missing GPU export', 'Six192DPI preflight failures before spawning actors',
        'Fault probe constructor/link configuration failures with original snapshots', 'Device-lost readback panic in real GPU probe and pre-error-scope Player window'],
    limits=['Native main render pass and application present-submitted only; no physical scanout or compositor timing.',
        'Current192DPI profiling equivalence remains unavailable. Actual144DPI is measured only for this original input/close fixture, not all R16 workloads.',
        'Destroyed-device closure control uses automatic120-frame termination; ordinary user-close/cancel budgets remain separate.',
        'Live device-generation recovery/lost-segment integration and real3600-query capacity readback remain pending; existing unit capacity coverage is not those GPU measurements.',
        'Studio GPU association, retention/trend and workload/performance qualification remain incomplete; no formal R16/R17/R18 promotion.'],
    qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
(out/'record.json').write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
status_path = ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
status = read(status_path)
status['receipts']['currentPlayerGpuClose'] = dict(path=str((out/'record.json').relative_to(ROOT)).replace('\\','/'), sha256=sha(out/'record.json'))
status['currentPlayerGpuClose'] = dict(status=record['status'], **summary, qualification='NOT_RUN', formalAdmission=False,
    remaining=record['limits'])
status['productSourceChanged'] = True
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
assert read(status_path)['formalProgress'] == dict(accepted=33,total=48,R16='3/6',R17='0/6')
assert sha(out/'record.json') == read(status_path)['receipts']['currentPlayerGpuClose']['sha256']
print(json.dumps(dict(path=str(out/'record.json'),status=record['status'],summary=summary,formalProgress='33/48')),flush=True)
