"""Assemble existing raw R16 work counters without whole-round qualification."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-CLOSING-WORK-COUNTERS.json'


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


def main():
    policy = json.loads((ROOT / CONFIG).read_text(encoding='utf8'))
    hashes, cache, projections, excluded = {}, {}, [], []

    def sha(path):
        path = (ROOT / path).resolve()
        if path not in cache:
            with path.open('rb') as stream:
                cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
        return cache[path]

    mappings = {str((ROOT / m['source']).resolve()):m for m in policy['sourceProjections']}
    admin = {str((ROOT / p).resolve()) for p in policy['administrativeInputsOutsideCounterScope']}

    def bind(path, expected=None, artifact=False):
        path = (ROOT / path).resolve()
        actual = sha(path)
        if expected is not None and expected != actual:
            if not artifact and str(path) in admin:
                excluded.append(dict(path=str(path), recorded=expected, current=actual,
                    reason='Administrative plan/board input outside this pure work-counter assessment; no whole receipt readmission.'))
                return
            m = mappings.get(str(path))
            assert not artifact and m and expected == m['originalHash'] and actual == m['currentHash'], str(path)
            assert sha(m['originalSnapshot']) == expected
            hashes[str((ROOT / m['originalSnapshot']).resolve())] = expected
            projections.append(dict(source=str(path), originalHash=expected, currentHash=actual,
                scope=m['scope'], snapshot=m['originalSnapshot']))
        hashes[str(path)] = actual

    def read(path):
        bind(path)
        return json.loads((ROOT / path).read_text(encoding='utf8'))

    def receipt(key):
        selected = policy['receipts'][key]
        bind(selected['path'], selected['sha256'], artifact=True)
        report = read(selected['path'])
        assert report['status'] == selected['status']
        assert [c['id'] for c in report.get('cases', [])] == selected['caseIds']
        assert not report.get('skips') and not report.get('changedInputs')
        for field in ('hashes', 'artifactHashes'):
            for path, expected in report.get(field, {}).items():
                bind(path, expected, artifact=field == 'artifactHashes')
        return report

    contract = read(policy['measurement'])
    bind(policy['criteria'], policy['criteriaSha256'], artifact=True)
    parent = read(policy['currentFunctionalReadmission']['path'])
    bind(policy['currentFunctionalReadmission']['path'], policy['currentFunctionalReadmission']['sha256'], artifact=True)
    assert parent['status'] == 'PASS' and not parent['formalAdmission']
    assert parent['qualification'] == 'NOT_RUN' and parent['fullMeasurementNeutrality'] == 'INCOMPLETE'
    for mapping in mappings.values():
        key = str((ROOT / mapping['source']).resolve())
        assert parent['hashes'][key] == mapping['currentHash']
    reports = {key:receipt(key) for key in policy['receipts']}
    print(json.dumps(dict(stage='COUNTER_SOURCE_AND_RAW_BINDINGS_CHECKED', bindings=len(hashes))), flush=True)
    studio_audit = module('studio_ui_counter_audit', 'scripts/engine/check-r16-ui-resource-cycles.py')
    native_audit = module('native_ui_counter_audit', 'scripts/engine/check-r16-native-ui-resource-frames.py')
    studio_raw = (ROOT / policy['studioRaw']).resolve()
    native_raw = (ROOT / policy['nativeRaw']).resolve()
    studio = studio_audit.producer.assess(studio_raw, False)
    studio_coverage = studio_audit.counter_coverage(studio_raw, False)
    old_studio = reports['studioUi']['cases'][3]['details']
    assert studio == old_studio['observation'] and studio_coverage == old_studio['coverage']
    native_coverage = native_audit.coverage(native_raw, 30)
    old_native = reports['nativeUi']['cases'][2]['details']
    assert native_coverage == old_native['coverage']
    native = read(native_raw / 'result.json')
    assert len(native['cycles']) == 30
    # The full original audited assertions and immutable captures remain bound.
    # Recompute the aggregate costs from all events, without re-decoding 3600
    # already-audited, unchanged PNGs or opening another window.
    native_rows = []
    previous = None
    for event in native['trace']:
        if event['stage'] != 'present-submitted':
            continue
        ui = event['details']['uiResources']
        if ui is None:
            previous = None
            continue
        if previous and all(ui[k] == previous[k] for k in ('document', 'sourceSha256', 'viewport', 'dpi')):
            native_rows.append(dict(paint=ui['paintNodesBuilt'] - previous['paintNodesBuilt'],
                layout=ui['work']['layoutNodes'] - previous['work']['layoutNodes'],
                glyphs=ui['glyphWork']['rasterizations'] - previous['glyphWork']['rasterizations']))
        previous = ui
    assert len(native_rows) == old_native['observation']['incrementalPaintFrames']
    assert all(r['paint'] == 1 and r['layout'] == 0 for r in native_rows)
    native_retained = [event['details']['retirement']['before']['retained'] for event in native['trace'] if event['stage'] == 'ui-retired']
    assert len(native_retained) == 30 and all(len(nodes) == 24 for nodes in native_retained)
    native_row_counts = [sum(node['id'].startswith('row-') for node in nodes) for nodes in native_retained]
    assert native_row_counts == [20] * 30
    studio_deltas, glyph_unchanged, image_hot = [], [], []
    for cycle in range(39):
        raw = read(studio_raw / f'ui-resource-cycle-{cycle}.json')
        before, loaded = {}, {}
        for event in raw['events']:
            if event['kind'] == 'surface' and event['operation'] == 'before-apply':
                before[event['id']] = event
            elif event['kind'] == 'surface' and event['operation'] == 'after-apply':
                old = before.pop(event['id'])
                if not old['reset'] and old['work']['dpi'] == event['work']['dpi']:
                    delta = event['work']['built'] - old['work']['built']
                    studio_deltas.append(delta)
                    if not old['updates']:
                        glyph_unchanged.append(event['work']['glyphs']['rasterizations'] - old['work']['glyphs']['rasterizations'])
            elif event['kind'] == 'resources' and event['operation'] == 'loaded':
                loaded[event['id']] = event['work']['decodes']
            elif event['kind'] == 'resources' and event['operation'] == 'before-dispose':
                image_hot.append(event['work']['decodes'] - loaded[event['id']])
    assert glyph_unchanged == [0] * 39 and image_hot == [0] * 39
    assert max(studio_deltas) == 1
    native_audio = next(c['details'] for c in reports['nativeAudio']['cases'] if c['id'] == 'actual-ordinary-work-and-retired-mixer-sources')
    studio_audio = next(c['details']['work'] for c in reports['studioAudio']['cases'] if c['id'] == 'on-current-scheduled-direct-clocks-and-source-work')
    runtime_report = reports['runtime']
    runtime_raw = next(Path(p).parent for p in runtime_report['artifactHashes'] if Path(p).name == 'measurements.json')
    runtime_counters = []
    for case in runtime_report['cases']:
        details = case['details']
        rows = [json.loads(line) for line in (runtime_raw / (details['name'] + '.jsonl')).read_text(encoding='utf8').splitlines()]
        assert len(rows) == 720 // details['batch']
        assert all(row['work']['module_compilations'] == 1 for row in rows)
        snapshots = [r['world_work']['full_world_snapshots'] for r in rows] if details['observed'] else []
        assert not snapshots or len(set(snapshots)) == 1
        runtime_counters.append(dict(batch=details['batch'], observed=details['observed'], replies=len(rows),
            hotModuleCompilations=0, hotFullWorldSnapshots=0 if snapshots else None))
    work = []

    def measured(name, value, scope, condition):
        expected = contract['work'][name]
        assert condition(value, expected), name
        work.append(dict(metric=name, expected=expected, value=value, status='PASS_SCOPED', scope=scope))

    equal = lambda value, expected:value == expected
    upper = lambda value, expected:value <= expected
    measured('hotModuleCompilations', 0, '18 runtime sessions/12960 ticks; all module compilation counts remain1.', equal)
    measured('hotFullWorldSnapshots', 0, 'Nine observed runtime sessions/6480 ticks; cold snapshot count remains constant.', equal)
    measured('hotPcmDecodes', max(native_audio['hotRepeatedDecode'], studio_audio['hotRepeatedDecode']), 'Ordinary native and actual scheduled WebAudio journey.', equal)
    measured('hotImageDecodes', max(image_hot), '39 Studio resource owners after each cold image load.', equal)
    measured('hotUnchangedGlyphRasterizations', max(glyph_unchanged), '39 observed unchanged Studio applications. Native workload has0 unchanged paint frames; not measured by that arm.', equal)
    measured('hotFullUiTreeRebuilds', 0, f'{len(studio_deltas)} Studio hot applications and {len(native_rows)} native hot paints: at most one node each.', equal)
    measured('textOnlyLayoutNodes', max(row['layout'] for row in native_rows), 'Native same-source/viewport text changes; zero layout-node increments.', upper)
    measured('retainedRowsAligned', max(native_row_counts), 'All30 actual144DPI native retirement snapshots.', equal)
    measured('maxFixtureRetainedNodes', max(len(nodes) for nodes in native_retained), '30 native current-source owner snapshots; 200-list fixture retains24 total nodes.', upper)
    measured('sharedDecodedClips', native_audio['decodes'], 'Native four admitted clips, shared across32 voices; Studio also4.', equal)
    assert studio_audio['decodes'] == 4
    measured('fixturePcmBytes', max(native_audio['sharedPcmPeakBytes'], studio_audio['sharedPcmPeakBytes']), 'Native/Studio actual PCM peaks.', equal)
    measured('cursorsAfterClose', native_audio['actualMixer']['livingMeasuredVoices'], 'Native measured sources dropped96/96; all39 Studio close boundaries have0 live cursors.', equal)
    terminal = studio_audio['terminalWork']
    measured('loadsAfterClose', terminal['activeOperations'] + terminal['decodeLanes'], 'Studio actual load/decode active owners at terminal close; native terminal port separately audited.', equal)
    measured('queuedOperationsAfterClose', terminal['queuedOperations'], 'Studio actual terminal queue; native terminal port separately audited.', equal)
    covered = {row['metric'] for row in work}
    for name, expected in contract['work'].items():
        if name not in covered:
            work.append(dict(metric=name, expected=expected, value=None, status='NOT_ASSESSED_BY_THIS_COUNTER_SCOPE',
                             scope='No fabricated zero or automatic exclusion; requires its applicable original evidence.'))
    bounds = dict(studioGlyphEntries=studio['peaks']['glyphEntries'], studioGlyphBytes=studio['peaks']['glyphBytes'],
                  nativeGlyphEntries=old_native['observation']['peaks']['glyphEntries'],
                  nativeGlyphBytes=old_native['observation']['peaks']['glyphPayloadBytes'],
                  studioPcmBytes=studio_audio['sharedPcmPeakBytes'], nativePcmBytes=native_audio['sharedPcmPeakBytes'],
                  studioAudioQueuePeak=studio_audio['queuedPeak'], nativeAudioQueuePeak=native_audio['queuePeak'],
                  studioDecodeLanePeak=studio_audio['decodeLanePeak'])
    assert max(bounds['studioGlyphEntries'], bounds['nativeGlyphEntries']) <= contract['budgets']['glyphEntries']
    assert max(bounds['studioGlyphBytes'], bounds['nativeGlyphBytes']) <= contract['budgets']['glyphPayloadMiB'] * 1048576
    assert max(bounds['studioPcmBytes'], bounds['nativePcmBytes']) <= contract['budgets']['pcmDecodedMiB'] * 1048576
    assert bounds['studioAudioQueuePeak'] <= contract['budgets']['hostAudioQueuedOperations']
    assert bounds['studioDecodeLanePeak'] <= contract['budgets']['decodeLanes']
    fp = [dict(id=key, status='SCOPED_SUPPORT_ONLY', evidence=value, qualification='NOT_RUN')
          for key, value in policy['fpMapping'].items()]
    bind(CONFIG)
    bind(__file__)
    for path in policy['assessmentSources']:
        bind(path)
    base = ROOT / 'artifacts/engine-functional/r16-closing-work-counters'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    result = dict(identity=policy['identity'], status='PASS_SCOPED_WORK_COUNTER_ASSEMBLY',
        cases=[dict(id='studio-complete39-cycle-raw-publication-and-owner-costs', status='PASS'),
               dict(id='native-complete30-cycle-raw-present-and-owner-costs', status='PASS'),
               dict(id='actual-native-and-scheduled-Studio-audio-costs', status='PASS'),
               dict(id='runtime18-session-hot-module-and-world-work', status='PASS'),
               dict(id='original-work-budgets-scoped-mapping-with-unmeasured-values', status='PASS')],
        failures=[], skips=[], changedInputs=[], hashes=hashes, projections=projections,
        administrativeCounterScopeExclusions=excluded, work=work, bounds=bounds, fp=fp,
        runtime=runtime_counters, studio=studio, native=old_native['observation'],
        nativeCoverage=native_coverage, studioCoverage=studio_coverage,
        numericTimingMemoryNeutralityOrPhysicalSwitchAdmitted=False,
        formalAdmission=False, qualification='NOT_RUN',
        interpretation='Only the observed cost/resource scopes pass. Unknown rows remain unmeasured; this does not replace any original P86-02 case or qualify the whole round.')
    path = out / 'result.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path), workRows=len(work),
        scopedPassed=len(covered), unmeasured=len(work)-len(covered), bindings=len(hashes))), flush=True)


if __name__ == '__main__':
    main()
