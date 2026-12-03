"""Current real-GPU diagnostic, recorded steady cursors, and callback ownership."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-RESOURCE-AUDIO-TAIL-WORK.json'


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def steady(raw):
    assert raw['end']['code'] == 0 and raw['end']['signal'] is None
    outputs = [json.loads(line) for line in raw['stdout'].splitlines() if line.startswith('{')]
    journals = [o for o in outputs if o.get('kind') == 'native-audio-cursor-trace/1']
    assert len(journals) == 1
    journal = journals[0]
    assert journal['status'] == 'complete' and journal['retired']
    assert not journal['clockFailed'] and not journal['truncated'] and journal['failure'] is None
    records = journal['records']
    assert [r['sequence'] for r in records] == list(range(len(records)))
    assert len({r['session'] for r in records}) == len({r['execution'] for r in records}) == 1
    assert set(r['stage'] for r in records) == {
        'voice-admitted', 'device-start-accepted', 'device-batch-committed', 'device-stop-issued'}
    starts = [r for r in records if r['stage'] == 'device-start-accepted']
    stops = [r for r in records if r['stage'] == 'device-stop-issued']
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert len(starts) == len(stops) == 32
    assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == expected
    assert all(r['voice']['active'] and r['voice']['playing'] and r['voice']['looping'] for r in starts)
    assert max(r['tick'] for r in starts) < 121 and min(r['tick'] for r in stops) > 720
    presents = [r for r in raw['traces'] if r['stage'] == 'present-submitted' and 121 <= r['tick'] <= 720]
    assert [r['tick'] for r in presents] == list(range(121, 721))
    assert max(int(r['unixAfterNs']) for r in starts) < int(presents[0]['clockBridge']['unixBeforeNs'])
    assert min(int(r['unixBeforeNs']) for r in stops) > int(presents[-1]['clockBridge']['unixAfterNs'])
    for frame in presents:
        assert sum(r['tick'] <= frame['tick'] for r in starts) - sum(r['tick'] <= frame['tick'] for r in stops) == 32
    return dict(steadyActiveVoices=32, measuredFrames=600, frameTicks=[121, 720],
        lastStartTick=max(r['tick'] for r in starts), firstStopTick=min(r['tick'] for r in stops),
        semanticLoopingCursorsOnly=True, callbackConsumptionOrAcousticTimingAdmitted=False,
        retired=True, rawProcessExit=raw['end'])


def gpu(result):
    assert result['scope'] == 'ACTUAL_OFFSCREEN_GPU_NOT_WINDOW_QUALIFICATION'
    assert [m['dpi'] for m in result['modes']] == [1, 1.5, 2]
    for mode in result['modes']:
        assert mode['warmFrames'] == 120 and mode['initialUploads']['uploads'] > 0
        assert mode['warmUploads'] == mode['fileReads'] == mode['postCloseTextures'] == 0
        assert mode['identicalWarmPng'] and mode['nonBackgroundPixels'] > 100
        assert mode['quadrantPositionChecks'] == mode['extentChecks'] == 4
    return dict(hotStaticImageUploads=0, actualGpu=True, dpi=[1, 1.5, 2],
        unchangedFrames=360, nativeDefaultWindowQualification=False,
        scope='Unchanged image plus glyph draw list on the installed real GPU renderer; every upload counter remains unchanged.')


def main():
    policy = read(CONFIG)
    hashes, cache = {}, {}

    def sha(path):
        path = (ROOT / path).resolve()
        if path not in cache:
            with path.open('rb') as stream:
                cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
        return cache[path]

    def bind(path, expected=None):
        actual = sha(path)
        assert expected is None or actual == expected, str(path)
        hashes[str((ROOT / path).resolve())] = actual

    def receipt(selected, bind_lineage=True):
        bind(selected['path'], selected['sha256'])
        value = read(selected['path'])
        assert value['status'] == selected['status']
        assert [c['id'] for c in value['cases']] == selected['caseIds']
        assert all(c['status'] == 'PASS' for c in value['cases'])
        assert not value.get('failures') and not value.get('skips') and not value.get('changedInputs')
        if bind_lineage:
            for field in ('hashes', 'artifactHashes'):
                for path, expected in value.get(field, {}).items():
                    bind(path, expected)
        return value

    for path, expected in policy['inputs'].items():
        bind(path, expected)
    bind(CONFIG)
    base = ROOT / 'artifacts/engine-functional/r16-resource-audio-tail-work'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    cases, failures, artifacts = [], [], []

    def case(name, action):
        try:
            cases.append(dict(id=name, status='PASS', details=action()))
        except Exception as error:
            entry = dict(id=name, status='FAIL', error=repr(error))
            cases.append(entry)
            failures.append(entry)

    parents = {}

    def lineage():
        for key, selected in policy['receipts'].items():
            parents[key] = receipt(selected)
        return dict(currentObservedBindings=len(hashes), sourceDrift=0,
            scope='Exact current150% native Player recording, current default binary build, and prior pure-counter supplements only.')
    case('exact-current-parent-source-binary-and-raw-artifact-lineage', lineage)
    if not failures:
        print(json.dumps(dict(stage='CURRENT_LINEAGE_VERIFIED', bindings=len(hashes))), flush=True)

        def recorded():
            raw_paths = [p for p in parents['player150']['artifactHashes'] if Path(p).name.startswith('raw-')]
            assert sorted(Path(p).name for p in raw_paths) == ['raw-0.json', 'raw-1.json', 'raw-2.json']
            rows = [dict(raw=p, **steady(read(p))) for p in sorted(raw_paths)]
            return dict(repetitions=3, rows=rows, steadyActiveVoices=32, measuredFrames=1800,
                scope='Three current-source actual144DPI ordinary Player windows; no Studio/callback/acoustic qualification.')
        case('recorded-three-current-player-steady32-voice-windows', recorded)

        def real_gpu():
            package = read(policy['package'])
            native = package['runtime']['native']
            request = dict(bundle=native['ui'], actions=native['program']['input_actions'],
                registry=native['program']['registry'], resources=native['resources'])
            request_path = out / 'gpu-request.json'
            request_path.write_text(json.dumps(request), encoding='utf8')
            artifacts.append(request_path)
            command = [str(ROOT / policy['binary']), '--inspect-ui-raster-v2-stdin',
                str((ROOT / policy['package']).parent), '--ui-raster-output', str(out / 'gpu')]
            completed = subprocess.run(command, input=request_path.read_bytes(), capture_output=True,
                cwd=ROOT, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
            for name, data in [('gpu-stdout.txt', completed.stdout), ('gpu-stderr.txt', completed.stderr)]:
                path = out / name; path.write_bytes(data); artifacts.append(path)
            assert completed.returncode == 0, completed.stderr.decode('utf8', errors='replace')
            value = json.loads(completed.stdout)
            path = out / 'gpu-result.json'; path.write_text(json.dumps(value, indent=2), encoding='utf8'); artifacts.append(path)
            artifacts.extend((out / 'gpu').glob('*.png'))
            return dict(command=command, exit=completed.returncode, **gpu(value))
        case('unchanged-static-image-real-gpu-three-dpi-original-probe', real_gpu)

        def callbacks():
            command = ['node', policy['callbackRunner']]
            completed = subprocess.run(command, capture_output=True, cwd=ROOT, timeout=30,
                creationflags=subprocess.CREATE_NO_WINDOW)
            for name, data in [('callbacks-stdout.txt', completed.stdout), ('callbacks-stderr.txt', completed.stderr)]:
                path = out / name; path.write_bytes(data); artifacts.append(path)
            assert completed.returncode == 0, completed.stderr.decode('utf8', errors='replace')
            text = completed.stdout.decode('utf8').strip()
            folder = Path(text.split('; ')[-1])
            path = folder / 'result.json'; bind(path); value = read(path)
            assert value['status'] == 'PASS' and len(value['cases']) == 4
            assert not value['failures'] and not value['skips'] and not value['changedInputs']
            for field in ('hashes', 'artifactHashes'):
                for path, expected in value[field].items(): bind(path, expected)
            assert all(c['details']['retiredDeviceCallbacksPublishing'] == 0 for c in value['cases'])
            return dict(receipt=str(folder / 'result.json'), originalProductCallbacks=True,
                controlledDelivery=True, actualPhysicalDeviceLoss=False,
                retiredDeviceCallbacksPublishing=0, cases=4)
        case('retired-product-device-callback-publication-controls', callbacks)

        def corruptions():
            raw_path = next(p for p in parents['player150']['artifactHashes'] if Path(p).name == 'raw-0.json')
            raw = read(raw_path)
            controls = []
            for name, mutate in [
                ('failed-process', lambda r:r['end'].update(code=1)),
                ('missing-measured-frame', lambda r:r.update(traces=[x for x in r['traces'] if not(x['stage']=='present-submitted' and x['tick']==300)])),
                ('repeated-measured-frame', lambda r:r['traces'].append(next(x for x in r['traces'] if x['stage']=='present-submitted' and x['tick']==300))),
            ]:
                changed = copy.deepcopy(raw); mutate(changed)
                try: steady(changed)
                except AssertionError: controls.append(dict(id=name, status='PASS'))
                else: raise AssertionError(name)
            journal = next(json.loads(line) for line in raw['stdout'].splitlines() if line.startswith('{') and 'native-audio-cursor-trace/1' in line)
            for name, mutate in [
                ('truncated-journal', lambda j:j.update(truncated=True)),
                ('clock-failed', lambda j:j.update(clockFailed=True)),
                ('not-retired', lambda j:j.update(retired=False)),
                ('missing-voice-start', lambda j:j.update(records=[r for r in j['records'] if not(r['stage']=='device-start-accepted' and r['voice']['id']=='voice:neutral-00')])),
                ('nonlooping-voice', lambda j:next(r for r in j['records'] if r['stage']=='device-start-accepted')['voice'].update(looping=False)),
                ('early-stop', lambda j:next(r for r in j['records'] if r['stage']=='device-stop-issued').update(tick=300)),
                ('late-start', lambda j:next(r for r in j['records'] if r['stage']=='device-start-accepted').update(tick=300)),
            ]:
                changed = copy.deepcopy(raw); j = copy.deepcopy(journal); mutate(j)
                changed['stdout'] = '\n'.join(json.dumps(j) if line.startswith('{') and 'native-audio-cursor-trace/1' in line else line for line in raw['stdout'].splitlines())
                try: steady(changed)
                except AssertionError: controls.append(dict(id=name, status='PASS'))
                else: raise AssertionError(name)
            if (out / 'gpu-result.json').exists():
                value = read(out / 'gpu-result.json')
                for name, mutate in [
                    ('fabricated-warm-upload', lambda g:g['modes'][0].update(warmUploads=1)),
                    ('missing-dpi', lambda g:g['modes'].pop()),
                    ('failed-original-pixel-assertion', lambda g:g['modes'][0].update(identicalWarmPng=False)),
                ]:
                    changed = copy.deepcopy(value); mutate(changed)
                    try: gpu(changed)
                    except AssertionError: controls.append(dict(id=name, status='PASS'))
                    else: raise AssertionError(name)
            return dict(controls=controls, count=len(controls), detachedOnly=True)
        case('missing-failed-and-corrupted-work-records-rejected', corruptions)

    work = []
    if 'work' in parents:
        work = copy.deepcopy(parents['work']['work'])
        by_name = {w['metric']:w for w in work}
        if 'scroll' in parents:
            for name, value in [('listScrollVisitedNodesMax', parents['scroll']['maximumVisitedNodes']),
                    ('retainedRowsFractionalMax', parents['scroll']['maximumRetainedRows']),
                    ('maxFixtureRetainedNodes', parents['scroll']['maximumRetainedTotal'])]:
                by_name[name].update(value=value, status='PASS_SCOPED', scope=parents['scroll']['scope'])
        for case_name, metric in [('recorded-three-current-player-steady32-voice-windows', 'steadyActiveVoices'),
                ('unchanged-static-image-real-gpu-three-dpi-original-probe', 'hotStaticImageUploads'),
                ('retired-product-device-callback-publication-controls', 'retiredDeviceCallbacksPublishing')]:
            selected = next((c for c in cases if c['id'] == case_name and c['status'] == 'PASS'), None)
            if selected:
                by_name[metric].update(value=selected['details'][metric], status='PASS_SCOPED',
                    scope=selected['details'].get('scope', 'Actual product callbacks with controlled async/events; physical device callback delivery remains unmeasured.'))
        assert len(work) == 20 and len(by_name) == 20
        for row in work:
            if row['status'] == 'PASS_SCOPED':
                assert row['value'] <= row['expected']
        assert by_name['liveSessionsAfterClose']['value'] is None
        by_name['liveSessionsAfterClose']['scope'] = 'Internal live session registry after close is unobserved. Process-query NOT_RUN/errors or closed UI flags do not establish a zero.'

    # Detect inputs changing during actual execution, using a fresh uncached hash.
    changed = []
    for path, expected in hashes.items():
        with Path(path).open('rb') as stream: actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        if actual != expected: changed.append(dict(path=path, before=expected, after=actual))
    result = dict(identity=policy['identity'], status='PASS_SCOPED' if not failures and not changed else 'FAIL',
        cases=cases, failures=failures, skips=[], changedInputs=changed, hashes=hashes,
        artifactHashes={str(p):sha(p) for p in artifacts}, work=work,
        scopedPassed=sum(r['status']=='PASS_SCOPED' for r in work),
        unmeasured=[r['metric'] for r in work if r['value'] is None],
        qualification='NOT_RUN', formalAdmission=False,
        defaultStudioOrWholeWindowGpuQualification=False, physicalSecondOutputAdmitted=False,
        scope=policy['scope'])
    path = out / 'result.json'; path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path), scopedPassed=result['scopedPassed'],
        unmeasured=result['unmeasured'], cases=len(cases), failures=failures), ensure_ascii=False), flush=True)
    if result['status'] == 'FAIL': raise SystemExit(1)


if __name__ == '__main__':
    main()
