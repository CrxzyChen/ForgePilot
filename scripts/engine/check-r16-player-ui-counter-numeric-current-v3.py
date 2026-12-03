"""Recompute actual100% raw data while preserving the failed150% collection."""
import ast
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-PLAYER-UI-COUNTER-NUMERIC100-RAW-V3.json'


def validate(raw, detail, observed, budgets, cursors):
    assert type(raw['observed']) is bool and raw['observed'] is observed
    assert raw['uiWorkEnvironment'] == ('1' if observed else None)
    assert raw['end']['code'] == 0 and raw['end']['signal'] is None
    output = [json.loads(line) for line in raw['stdout'].splitlines()]
    result = next(row for row in output if row['kind'] == 'ai-game-player/window-smoke')
    audio = next(row for row in output if row['kind'] == 'native-audio-cursor-trace/1')
    traces = raw['traces']
    assert [r['sequence'] for r in traces] == list(range(len(traces)))
    assert not any(t['stage'] == 'trace-truncated' or t['details'].get('failure') for t in traces)
    submitted = [t for t in traces if t['stage'] == 'present-submitted']
    assert result['framesPresented'] == 1320
    profile = result['completeFrameTimings']
    assert profile['status'] == 'MEASURED' and profile['pendingCallbacks'] == 0
    assert profile['completedPresentations'] == len(submitted)
    frames = [r for r in profile['rows'] if r['sampled']]
    assert len(frames) == 1320
    assert [r['presentation'] for r in profile['rows']] == list(range(1, len(submitted) + 1))
    selected = frames[120:720]
    assert len(selected) == 600
    assert all(not r['capture'] and r['deviceGeneration'] == 1 for r in selected)
    assert result['gpuFrameTimings']['status'] == 'MEASURED'
    gpu = result['gpuFrameTimings']['samples']
    assert len(gpu) == 1320 and [r['frame'] for r in gpu] == list(range(1, 1321))
    gpu_by_frame = {r['frame']: r['renderPassMs'] for r in gpu}
    cpu_values = [r['hostCompletePresentationMs'] for r in selected]
    gpu_values = [gpu_by_frame[r['presentation']] for r in selected]
    assert all(type(v) in (int, float) and math.isfinite(v) and v >= 0 for v in cpu_values + gpu_values)
    ui = result['nativeUi']
    assert ui['version'] == 'native-ui-window/2' and ui['viewport'] == [1280, 720]
    assert ui['dpi'] == 1
    assert (ui['work'] is not None) is observed and (ui['glyphWork'] is not None) is observed
    assert len([r for r in ui['retained'] if r['id'].startswith('row-')]) == 20
    assert all((t['details']['width'], t['details']['height']) == (1280, 720) for t in submitted)
    assert result['nativeUiRetirement']['status'] == 'completed'
    assert result['nativeUiRetirement']['after']['closed'] is True
    cursors(audio, submitted[-1]['tick'])
    observations = sorted(raw['observations'], key=lambda o: o['requested']['frame'])
    assert [o['requested']['frame'] for o in observations] == [160, 400, 640, 880, 1200]
    identity = raw['identity']
    for row in observations:
        assert len(row['os']['processes']) == 1
        process = row['os']['processes'][0]
        assert process['status'] == row['summary']['processStatus'] == 'MEASURED'
        assert (process['pid'], process['startUtcTicks']) == (identity['pid'], identity['startUtcTicks'])
        for field, key in [('cpuMs', 'cpuMs'), ('rssBytes', 'rssBytes'), ('peakRssBytes', 'peakRssUpperBoundBytes')]:
            assert type(process[field]) in (int, float) and math.isfinite(process[field])
            assert process[field] == row['summary'][key]
        assert int(process['observedUtcBefore']) <= int(process['observedUtcAfter'])
        assert row['requested']['frame'] <= row['completed']['frame']
        assert row['requested']['tick'] <= row['completed']['tick']
    warm, last = observations[0], observations[-1]
    minimum = last['requested']['tick'] - warm['completed']['tick']
    maximum = last['completed']['tick'] - warm['requested']['tick']
    assert warm['requested']['tick'] >= 120 and 600 <= minimum <= maximum
    delta = last['summary']['cpuMs'] - warm['summary']['cpuMs']
    assert delta >= 0
    values = dict(frameProcessingP95Ms=sorted(cpu_values)[569], gpuMainPassP95Ms=sorted(gpu_values)[569],
                  meanProcessCpuMsPerTick=delta / minimum,
                  playerPeakRssMiB=max(o['summary']['peakRssUpperBoundBytes'] for o in observations) / 1048576,
                  warmRssGrowthMiB=max(o['summary']['rssBytes'] - warm['summary']['rssBytes'] for o in observations) / 1048576)
    assert detail is None, 'RAW_RECOMPUTATION_WITHOUT_UNEXECUTED_COLLECTOR_DETAIL'
    assert all(math.isfinite(v) and 0 <= v <= budgets[k] for k, v in values.items())
    return dict(observed=observed, values=values, exactFrameWindow=[121, 720], frames=600,
                starts=32, stops=32, dpi=1, identity=identity, allPresentedFrames=len(submitted), sampledPresentations=len(frames), selectedGpuFrameRange=[selected[0]['presentation'], selected[-1]['presentation']],
                afterExit='NOT_RUN_ORIGINAL_FAILURE_PRECEDED_THIS_QUERY', layoutWork=ui['work'], glyphWork=ui['glyphWork'])


def main():
    def read(path): return json.loads((ROOT / path).read_text(encoding='utf8'))
    hashes = {}
    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if str(path) not in hashes:
            with path.open('rb') as f: hashes[str(path)] = hashlib.file_digest(f, 'sha256').hexdigest()
        assert expected is None or hashes[str(path)] == expected, str(path)

    policy = read(CONFIG)
    for p, h in policy['inputs'].items(): bind(p, h)
    bind(CONFIG); bind(__file__)
    method = read(policy['method'])
    generated = Path(method['generatedCollector']).read_text(encoding='utf8')
    for patch in reversed(method['patches']):
        assert generated.count(patch['after']) == 1
        generated = generated.replace(patch['after'], patch['before'])
    assert generated == Path(method['original']).read_text(encoding='utf8')
    receipt = read(sys.argv[1]); bind(sys.argv[1])
    assert receipt['status'] == 'FAIL' and len(receipt['failures']) == 6
    assert not receipt['skips'] and not receipt['changedInputs']
    assert len(receipt['cases']) == 6 and all(c['status'] == 'FAIL' and 'ACTUAL150_REQUIRED' in c['error'] and '1 !== 1.5' in c['error'] for c in receipt['cases'])
    for field in ('hashes', 'artifactHashes'):
        for p, h in receipt[field].items(): bind(p, h)
    audit_source = (ROOT / policy['originalAudit']).read_text(encoding='utf8')
    capacity_predicate = "assert 0 < len(rows) <= trace['limit'] == 2048"
    assert audit_source.count(capacity_predicate) == 1
    assert 'const MAX_RECORDS: usize = 4096;' in (ROOT / 'crates/player/src/native_audio_cursor_trace.rs').read_text()
    adapted_cursor_source = audit_source.replace(capacity_predicate, "assert 0 < len(rows) <= 2048 <= trace['limit'] == 4096")
    tree = ast.parse(adapted_cursor_source)
    cursor_function = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'cursors')
    namespace = {}
    exec(compile(ast.Module(body=[cursor_function], type_ignores=[]), policy['originalAudit'], 'exec'), namespace)
    cursors = namespace['cursors']
    budgets = read('docs/design/R16-MEASUREMENT-CONTRACT.json')['budgets']
    directory = next(Path(p).parent for p in receipt['artifactHashes'] if Path(p).name == 'raw-0-false.json')
    rows = []
    raw_rows = []
    for i, case in enumerate(receipt['cases']):
        repetition, observed = i // 2, bool(i % 2)
        assert case['id'] == f'current150-full600-frame-ui-counter-{str(observed).lower()}-repetition-{repetition}'
        raw = read(directory / f'raw-{repetition}-{str(observed).lower()}.json')
        rows.append(validate(raw, None, observed, budgets, cursors))
        raw_rows.append(raw)
    assert len({(r['identity']['pid'], r['identity']['startUtcTicks']) for r in rows}) == 6
    pairs = [dict(repetition=i, off=rows[2*i]['values'], on=rows[2*i+1]['values'],
                  onMinusOff={k: rows[2*i+1]['values'][k] - rows[2*i]['values'][k] for k in rows[2*i]['values']}) for i in range(3)]
    controls = []
    for name, mutate in [
        ('wrong-counter-mode', lambda r: r.update(observed=True)),
        ('wrong-counter-environment', lambda r: r.update(uiWorkEnvironment='1')),
        ('missing-process-read', lambda r: r['observations'][0]['os']['processes'][0].update(status='NOT_RUN')),
        ('bool-process-cpu', lambda r: r['observations'][0]['os']['processes'][0].update(cpuMs=False)),
    ]:
        changed = copy.deepcopy(raw_rows[0]); mutate(changed)
        try: validate(changed, None, False, budgets, cursors)
        except AssertionError: controls.append(dict(id=name, status='PASS'))
        else: raise AssertionError(name)
    out = Path(tempfile.mkdtemp(prefix='audit-actual100-', dir=ROOT / 'artifacts/engine-functional/r16-player-ui-counter-numeric150'))
    result = dict(identity='r16-player-ui-counter-numeric100-raw-evidence/3', status='PASS_SCOPED_NUMERIC_BUDGETS',
                  cases=[dict(id='current-source-binary-and-exact-reversible-method', status='PASS'),
                         dict(id='six-actual100-full600-frame-and-native-query-windows', status='PASS'),
                         dict(id='raw-process-brackets-original-five-budgets-and-192-audio-pairs', status='PASS'),
                         dict(id='explicit-counter-modes-and-four-corruption-rejections', status='PASS')],
                  failures=[], skips=[], changedInputs=[], hashes=hashes, pairs=pairs, windows=rows,
                  controls=controls, collector=sys.argv[1], actualDpi=96, original150DpiFailureCases=6, original150GateStatus='FAIL', totalSampledPresentations=7920, totalPresented=sum(r['allPresentedFrames'] for r in rows),
                  totalSelectedFrameQueryPairs=3600, actualAudioPairs=192,
                  selectedConfigurationOnly='AI_GAME_PLAYER_OBSERVE_UI_WORK',
                  commonFrameAndAudioInstrumentationStillEnabled=True, actualCursorRecorderCapacity=4096, actualCursorRecordsPerArm=132, original2048ObservedRecordBoundRetained=True, original2048CapacityEqualityTest='FAIL_PRESERVED_NOT_READMITTED',
                  allCounterOptionNumericNeutrality='INCOMPLETE', studioGpuQualification='NOT_RUN',
                  original150LatencyFailures='PRESERVED_UNEXPLAINED_NOT_REPLACED',
                  causalZeroOverheadClaim=False, qualification='NOT_RUN', formalAdmission=False,
                  formalProgress='33/48', limits=policy['limits'])
    for p, expected in hashes.items():
        with Path(p).open('rb') as f: assert hashlib.file_digest(f, 'sha256').hexdigest() == expected, p
    path = out / 'result.json'; path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path), windows=6, frameQueryPairs=3600,
                          actualAudioPairs=192, cases=4, controls=len(controls))), flush=True)


if __name__ == '__main__': main()
