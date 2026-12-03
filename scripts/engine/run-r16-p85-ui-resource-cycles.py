"""Measure current UI resources with an exact original lifecycle specialization."""
import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-P85-UI-RESOURCE-CYCLES.json'
spec = importlib.util.spec_from_file_location('memory_adapter', ROOT / 'scripts/engine/run-r16-memory-lifecycle.py')
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def builder(out, contract):
    original = ROOT / 'scripts/build-electron.mjs'
    source = original.read_text(encoding='utf8')
    changes = []
    for name in ['mikktspace-bundle-plugin.mjs', 'copy-installed-authoring-fixtures.mjs']:
        old, new = "'./" + name + "'", json.dumps((ROOT / 'scripts' / name).as_uri())
        assert source.count(old) == 1
        source = source.replace(old, new)
        changes.append(dict(original=old, replacement=new, occurrences=1))
    template = (ROOT / contract['observer']).read_text(encoding='utf8')
    types = dict(surface='NativeUiSurfaceV2', resources='NativeUiPresentationResourcesV2')
    appends = {(ROOT / contract['methods'][kind]).resolve().as_posix():
        template.replace('__CLASS__', name).replace('__KIND__', json.dumps(kind))
        for kind, name in types.items()}
    config = read(ROOT / 'docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json')
    configuration = ROOT / contract['methods']['configuration']
    assert sha(configuration) == contract['frozenInputs'][contract['methods']['configuration']]
    for edit in config['edits']:
        assert configuration.read_text(encoding='utf8').count(edit['before']) == 1
    plugin = ("{name:'r16-p85-ui-resource-measurement',enforce:'pre',transform(code,id){"
        "const path=id.replaceAll(" + json.dumps('\\') + ",'/').split('?')[0];"
        "const append=" + json.dumps(appends) + ";"
        "if(append[path])return{code:code+" + json.dumps('\n') + "+append[path],map:null};"
        "if(path===" + json.dumps(configuration.as_posix()) + "){"
        "for(const edit of " + json.dumps(config['edits']) + "){"
        "if(code.split(edit.before).length!==2)throw Error('COUNTER_SOURCE_CHANGED');"
        "code=code.replace(edit.before,edit.after);}return{code,map:null};}}}")
    anchor = 'plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
    assert source.count(anchor) == 1
    replacement = 'plugins: [' + plugin + ', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
    source = source.replace(anchor, replacement)
    changes.append(dict(original=anchor, replacement=replacement, occurrences=1))
    path = out / 'build-measured.mjs'
    path.write_text(source, encoding='utf8')
    write(out / 'build-method.json', dict(original=str(original), originalSha256=sha(original),
        generated=str(path), generatedSha256=sha(path), patches=changes,
        observer=str(ROOT / contract['observer']), observerSha256=sha(ROOT / contract['observer']),
        configuration=str(configuration), configurationSha256=sha(configuration),
        edits=config['edits'], productChange=False, qualification='NOT_RUN'))
    return path


def prepare(out, control):
    contract = read(CONTRACT)
    assert contract['identity'] == 'r16-p85-ui-resource-cycles/1'
    for path, expected in contract['frozenInputs'].items():
        assert sha(ROOT / path) == expected, path
    build = builder(out, contract)
    generated, manifest = out / 'collector.ts', out / 'method.json'
    source, base_patches = adapter.specialize(adapter.ORIGINAL.read_text(encoding='utf8'), manifest, generated)
    patches = []
    def replace(old, new, count=1):
        nonlocal source
        assert source.count(old) == count, (old[:100], source.count(old))
        source = source.replace(old, new)
        patches.append(dict(original=old, replacement=new, occurrences=count))
    replace('r16-memory-amendment-workbench', 'r16-p85-ui-resource-workbench', 2)
    replace('"memory-amendment-workbench-repetition-"', '"p85-ui-resource-' + ('control-' if control else 'full-') + '"')
    replace('"MEMORY_AMENDMENT_COLLECTION_NOT_QUALIFICATION"', '"CURRENT_UI_RESOURCE_OBSERVATION_NOT_MEMORY_QUALIFICATION"')
    replace('["scripts/build-electron.mjs"]', '[' + json.dumps(str(build)) + ']')
    replace('const inputs = [', 'const inputs = [\n' + ''.join('  ' + json.dumps(str(p)) + ',\n'
        for p in [Path(__file__).resolve(), CONTRACT, ROOT / contract['observer'], build, out / 'build-method.json']))
    # Captures actual native counters without exposing an alternate public port.
    replace('let resourceRequests=0;const handle=', 'let nativePublications=[],nativeOverflow=0;let resourceRequests=0;const handle=')
    replace("const afterCloseMain=process.memoryUsage(),rendererHeap=", "const resourceEvents=await js('globalThis.__r16UiResourceObserver.drain()');write('ui-resource-cycle-'+cycle,{cycle,...resourceEvents,nativePublications,nativeOverflow});nativePublications=[];nativeOverflow=0;\n const afterCloseMain=process.memoryUsage(),rendererHeap=")
    anchor = "app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.on('console-message'"
    replacement = """app.on('browser-window-created',(_e,w)=>{win=w;const originalSend=w.webContents.send.bind(w.webContents);w.webContents.send=(channel,...args)=>{if(channel==='studio:workspace:native-ui-state'&&args[0]?.value?.version==='native-ui-publication/2'){const p=args[0].value;if(nativePublications.length>=8192)nativeOverflow++;else nativePublications.push({token:p.token,sequence:p.sequence,baseSequence:p.baseSequence,reset:p.reset,updates:p.updates.length,removed:p.removed.length,order:p.order?.length??null,work:structuredClone(p.work)});}return originalSend(channel,...args);};w.webContents.on('console-message'"""
    replace(anchor, replacement)
    replace('files.push(entry);', 'files.push(entry);\nwriteFileSync(' + json.dumps(str(out / 'location.json')) + ', JSON.stringify({out}));')
    replace('name === "baseline-fonts.json" ||', 'name === "baseline-fonts.json" ||\n                /^ui-resource-cycle-\\d+[.]json$/.test(name) ||')
    if control:
        # Separate instrumentation control, never reused as30-cycle acceptance.
        for old, new in [('cycle<39', 'cycle<3'), ('total:39', 'total:3'),
            ('assert.equal(records.cycles, 39);', 'assert.equal(records.cycles, 3);'),
            ('assert.equal(records.observations, 79);', 'assert.equal(records.observations, 7);'),
            ('assert.equal(result.cycles, 39);', 'assert.equal(result.cycles, 3);')]:
            replace(old, new)
    generated.write_text(source, encoding='utf8')
    inputs = [Path(__file__).resolve(), CONTRACT, ROOT / contract['observer'], adapter.ORIGINAL,
        ROOT / 'scripts/engine/check-r16-ui-resource-observer.mjs',
        Path(adapter.__file__), adapter.CONTRACT, adapter.EVALUATOR, ROOT / 'Cargo.lock',
        ROOT / 'target/release/ai-game-player.exe', ROOT / 'sdk/game-sdk/game-sdk.d.ts',
        ROOT / 'studio/electron/renderer/native-ui-glyph-cache-v2.ts',
        ROOT / 'scripts/build-electron.mjs', ROOT / 'docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json']
    inputs.extend(ROOT / path for path in contract['methods'].values())
    manifest_data = dict(identity=adapter.IDENTITY, resourceIdentity=contract['identity'],
        controlOnly=control, contractSha256=sha(adapter.CONTRACT), resourceContractSha256=sha(CONTRACT),
        warmupCycles=9, measuredCycles=30, qualification='NOT_RUN', originalSha256=sha(adapter.ORIGINAL),
        generatedSha256=sha(generated), basePatches=base_patches, patches=patches,
        hashes={str(p): sha(p) for p in inputs})
    write(manifest, manifest_data)
    delivery = ROOT / contract['delivery']
    return ['node', str(generated), '1', str(delivery)], manifest_data


def assess(raw, control):
    contract = read(CONTRACT)
    limits = contract['limits']
    cycles = read(raw / 'cycles.json')
    assert len(cycles) == (3 if control else 39)
    totals = dict(applications=0, incremental=0, unchanged=0, dpiMaintenance=0,
        surfaceRetirements=0, resourceRetirements=0, nativePublications=0)
    peaks = dict(glyphEntries=0, glyphBytes=0, metricPairs=0, surfaces=0, decodedBytes=0)
    for number, cycle in enumerate(cycles):
        assert cycle['cycle'] == number and cycle['completedFrames'] == 120 and cycle['committedTicks'] >= 120
        assert cycle['closeMs'] <= limits['closeMs']
        assert cycle['audioClosed']['liveCursors'] == 0 and cycle['audioClosed']['contexts'] == []
        record = read(raw / f'ui-resource-cycle-{number}.json')
        assert record['cycle'] == number and not record['overflow'] and not record['nativeOverflow'] and not record['errors']
        assert record['installations'] == dict(surface=1, resources=1)
        before, applied, retired, loaded, resource_retired = {}, set(), set(), set(), set()
        previous_at = -1
        for event in record['events']:
            owner, operation, work = event['id'], event['operation'], event['work']
            assert type(owner) is int and owner > 0
            assert isinstance(event['at'], (int, float)) and math.isfinite(event['at']) and event['at'] >= previous_at
            previous_at = event['at']
            if event['kind'] == 'surface':
                assert operation in ['before-apply', 'after-apply', 'before-dispose', 'after-dispose']
                assert work['dpi'] in [1, 1.5, 2]
                assert all(type(work[k]) is int and work[k] >= 0 for k in ['nodes', 'built', 'spareNodes', 'created', 'reused'])
                glyphs = work['glyphs']
                for key in ['entries','bytes','rasterizations','evictions','metricContexts','metricPairs','measurementPixels','leases']:
                    assert type(glyphs[key]) is int and glyphs[key] >= 0, key
                assert glyphs['entries'] <= limits['glyphEntries'] and glyphs['bytes'] <= limits['glyphBytes']
                assert glyphs['metricPairs'] <= limits['metricPairs']
                assert glyphs['metricContexts'] <= 1 and glyphs['measurementPixels'] <= 1
                assert work['nodes'] <= limits['visibleNodes'] and work['nodes'] + work['spareNodes'] <= limits['surfaceAndSpareNodes']
                for key, value in [('glyphEntries',glyphs['entries']),('glyphBytes',glyphs['bytes']),
                                   ('metricPairs',glyphs['metricPairs']),('surfaces',work['nodes']+work['spareNodes'])]:
                    peaks[key] = max(peaks[key], value)
                if operation == 'before-apply':
                    assert owner not in before
                    before[owner] = event
                elif operation == 'after-apply':
                    old = before.pop(owner)
                    assert old['sequence'] == event['sequence']
                    delta = work['built'] - old['work']['built']
                    # apply() defaults its third argument to the real window DPI.
                    # The original recorded getters contain the effective value.
                    maintenance = work['dpi'] != old['work']['dpi']
                    assert delta == (work['nodes'] if maintenance else old['updates'])
                    totals['applications'] += 1
                    if maintenance: totals['dpiMaintenance'] += 1
                    elif old['updates'] == 0: totals['unchanged'] += 1
                    elif not old['reset']:
                        assert old['updates'] == 1 and delta == 1
                        totals['incremental'] += 1
                    applied.add(owner)
                elif operation == 'after-dispose':
                    assert work['nodes'] == work['spareNodes'] == 0
                    assert all(glyphs[k] == 0 for k in ['entries','bytes','leases','metricContexts','metricPairs','measurementPixels'])
                    retired.add(owner); totals['surfaceRetirements'] += 1
            else:
                assert event['kind'] == 'resources'
                assert operation in ['loaded', 'before-dispose', 'after-dispose']
                assert all(type(work[k]) is int and work[k] >= 0 for k in ['images', 'decodedBytes', 'decodes', 'releasedPayloadBytes', 'fontVerifications'])
                assert all(type(v) is int and v >= 0 for v in work['sharedFont'].values())
                assert 0 <= work['decodedBytes'] <= limits['decodedImageBytes']
                assert work['sharedFont']['entries'] <= limits['fontResidentEntries']
                peaks['decodedBytes'] = max(peaks['decodedBytes'], work['decodedBytes'])
                if operation == 'loaded': loaded.add(owner)
                elif operation == 'after-dispose':
                    assert work['closed'] and not work['fontRegistered'] and not work['ready']
                    assert work['images'] == work['decodedBytes'] == work['sharedFont']['registeredOwners'] == 0
                    resource_retired.add(owner); totals['resourceRetirements'] += 1
        assert not before and applied and applied <= retired and loaded and loaded <= resource_retired
        publications = record['nativePublications']
        assert len(publications) > 120
        previous = None
        for publication in publications:
            assert type(publication['reset']) is bool
            assert type(publication['sequence']) is int and publication['sequence'] > 0
            assert type(publication['updates']) is int and 0 <= publication['updates'] <= limits['visibleNodes']
            assert publication['removed'] == 0 and publication['order'] in [None, limits['visibleNodes']]
            assert publication['baseSequence'] is None if publication['reset'] else type(publication['baseSequence']) is int
            work = publication['work']
            assert work is not None
            assert all(type(v) is int and v >= 0 for v in work.values())
            assert work['maxVisibleNodes'] <= limits['visibleNodes']
            if previous and publication['token'] == previous['token']:
                assert publication['sequence'] == previous['sequence'] + 1
                assert publication['baseSequence'] == (None if publication['reset'] else previous['sequence'])
                if not publication['reset']:
                    assert publication['updates'] <= 1
                    assert work['stateNodes'] - previous['work']['stateNodes'] == publication['updates']
                    assert work['layoutNodes'] == previous['work']['layoutNodes']
                    assert work['rangeSelections'] == previous['work']['rangeSelections']
            previous = publication
        totals['nativePublications'] += len(publications)
    assert totals['incremental'] > len(cycles) * 120
    return dict(status='PASS', cycles=len(cycles), measuredCycles=0 if control else 30,
        controlOnly=control, totals=totals, peaks=peaks, qualification='NOT_RUN',
        scope=contract['scope'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--control', action='store_true')
    parser.add_argument('--prepare-only', action='store_true')
    parser.add_argument('--assess', type=Path)
    args = parser.parse_args()
    if args.assess:
        result = assess(args.assess.resolve(), args.control)
        write(args.assess / 'ui-resource-assessment.json', result)
        print(json.dumps(result)); return 0
    base = ROOT / 'artifacts/engine-functional/r16-p85-ui-resource-cycles'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='control-' if args.control else 'full-', dir=base))
    failure, command, manifest, result = None, None, None, None
    try:
        command, manifest = prepare(out, args.control)
        print(json.dumps(dict(output=str(out), command=command, control=args.control)), flush=True)
        if args.prepare_only: return 0
        child = subprocess.Popen(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            encoding='utf8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW)
        with (out / 'process.log').open('w', encoding='utf8') as log:
            for line in child.stdout:
                log.write(line); log.flush(); print(line, end='', flush=True)
        exit_code = child.wait()
        location = read(out / 'location.json')
        raw = Path(location['out'])
        result = assess(raw, args.control)
        write(raw / 'ui-resource-assessment.json', result)
        if not args.control: assert exit_code == 0, f'Original9+30 collection/evaluator exit{exit_code}'
        else:
            # The unchanged amplitude evaluator rejects3cycles by design;
            # the first original workload case and our counter controls must pass.
            gate_paths = list((ROOT / 'artifacts/engine-functional/R16').glob('p85-ui-resource-control-1/run-*/result.json'))
            gate = max(gate_paths, key=lambda p:p.stat().st_mtime)
            data = read(gate)
            assert data['cases'][0]['status'] == 'PASS' and len(data['cases']) == 2
        assert all(sha(p) == v for p,v in manifest['hashes'].items())
    except Exception:
        failure = traceback.format_exc()
    report = dict(identity='r16-p85-ui-resource-cycles/1', status='FAIL' if failure else 'PASS',
        qualification='NOT_RUN', controlOnly=args.control, command=command, failure=failure,
        observations=result, manifest=str(out / 'method.json'),
        hashes=manifest['hashes'] if manifest else {},
        artifactHashes={str(p):sha(p) for p in out.iterdir() if p.is_file()})
    write(out / 'result.json', report)
    print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], failure=failure)))
    return 1 if failure else 0


if __name__ == '__main__':
    raise SystemExit(main())
