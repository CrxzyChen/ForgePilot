"""Raw input boundary, composed image and retirement audit for held-DPI pairs."""
import ast
import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import traceback
import zlib

source = Path(sys.argv[1])
out = Path(tempfile.mkdtemp(prefix='evidence-', dir='artifacts/engine-functional/r16-player-held-dpi'))
report = {'identity': 'r16-player-held-dpi-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN', 'hashes': {}, 'cases': []}
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
try:
    gate = json.loads(source.read_text(encoding='utf8'))
    assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert len(gate['cases']) == 3 and all(c['status'] == 'PASS' for c in gate['cases'])
    report['hashes'] = {**gate['hashes'], **gate['artifactHashes']}
    for p, h in report['hashes'].items():
        assert digest(p) == h, p
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    original = Path('scripts/engine/check-r16-player-input-latency-evidence.py')
    report['hashes'][str(original)] = digest(original)
    syntax = ast.parse(original.read_text(encoding='utf8'))
    pixel_function = next(n for n in syntax.body if isinstance(n, ast.FunctionDef) and n.name == 'pixels')
    exec(compile(ast.Module(body=[pixel_function], type_ignores=[]), str(original), 'exec'))
    previous_end_ns = None
    identities = set()
    count = 0
    for case in gate['cases']:
        folder = Path(case['destination'])
        measured = json.loads((folder/'result.json').read_text(encoding='utf8'))
        process = json.loads((folder/'process.json').read_text(encoding='utf8'))
        assert process['exit'] == 0 and measured['status'] == 'PASS' and measured['failures'] == []
        assert (measured['pid'], measured['birthFileTime100ns']) == (case['pid'], case['birth'])
        birth_ns = (int(case['birth']) - 116444736000000000)*100
        if previous_end_ns is not None:
            assert birth_ns > previous_end_ns
        raw = []
        for line in (folder/'stderr.jsonl').read_text(encoding='utf8').splitlines():
            try:
                value = json.loads(line)
            except ValueError:
                continue
            if value.get('kind') == 'native-window-input-trace/1':
                raw.append(value)
        assert raw == measured['trace']
        assert [r['sequence'] for r in raw] == list(range(len(raw)))
        assert all(r['stage'] != 'trace-truncated' and not (r.get('details') or {}).get('failure') for r in raw)
        previous_end_ns = max(int(r['clockBridge']['unixAfterNs']) for r in raw)
        decisions = [r for r in raw if r['stage'] == 'input-decision']
        commits = [r for r in raw if r['stage'] == 'inputs-committed']
        assert [r['tick'] for r in commits] == list(range(1, commits[-1]['tick']+1))
        assert len(decisions) == 7 and decisions[0] == measured['setup'] and decisions[0]['tick'] >= 120
        assert [r['details']['receipt']['sequence'] for r in decisions] == list(range(1, 8))
        for d in decisions:
            assert d['details']['action'] == 'ui:activate' and d['details']['value'] == 1 and d['details']['accepted']
            sequence = d['details']['receipt']['sequence']
            linked = [r for r in commits if sequence in r['details']['sequences']]
            assert len(linked) == 1 and linked[0]['tick'] > d['tick'] and linked[0]['sequence'] > d['sequence']
        assert len(measured['cases']) == 8
        window_ids = set()
        for index, row in enumerate(measured['cases']):
            assert row['id'] == index and row['status'] == 'PASS'
            assert row['kind'] == (['pointer', 'enter', 'space']*2+['pointer', 'pointer'])[index]
            source_dpi, target_dpi = ([96,192] if index%2 == 0 else [192,96])
            assert (row['sourceDpi'], row['targetDpi']) == (source_dpi, target_dpi)
            assert row['expectedActivation'] == (index < 6)
            a, b, c, d = [row[k] for k in ['boundary', 'releaseBoundary', 'duplicateBoundary', 'endBoundary']]
            assert 0 <= a < b < c < d <= len(raw)
            assert not [r for r in raw[a:b] if r['stage'] == 'input-decision']
            assert not [r for r in raw[c:d] if r['stage'] == 'input-decision']
            found = [r for r in raw[b:c] if r['stage'] == 'input-decision']
            if index < 6:
                assert found == [row['decision']] == [decisions[index+1]] and row['releaseX'] == 600
                assert row['commit'] in raw[b:c]
            else:
                assert found == [] and row['releaseX'] == 664
            move = row['move']
            assert (move['pid'], move['birth']) == (case['pid'], case['birth'])
            window_ids.add(move['hwnd'])
            assert move['dpi'] == target_dpi and move['tickAfter'] > move['tickBefore'] >= 120
            assert move['clientPhysical'] == [1280*target_dpi//96,720*target_dpi//96]
            assert move['monitor'] in measured['monitors'] and move['monitor']['effectiveDpi'] == [target_dpi]*2
            scale = target_dpi/96
            x, y = move['clientOriginPhysical']; left, top, right, bottom = move['monitor']['workPhysical']
            assert left <= x+40*scale < x+680*scale <= right and top <= y+40*scale < y+620*scale <= bottom
            for sample in [move['capture'], row['releasedPanel']]:
                assert [sample['width'],sample['height']] == [round(640*scale),round(580*scale)]
                assert sample['areaLogical'] == [40,40,640,580]
                pixels(sample['png'],sample)
            assert move['capture']['sha256'] == move['stableCapture']['sha256']
            count += 1
        assert len(window_ids) == 1
        identities.add((case['pid'],case['birth']))
        outputs = [json.loads(line) for line in (folder/'stdout.jsonl').read_text(encoding='utf8').splitlines()]
        closed = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
        audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
        assert closed == measured['close'] and audio == measured['audio']
        assert closed['ok'] and closed['close']['status'] == 'completed'
        retired = closed['close']['nativeUiRetirement']
        assert retired['status'] == 'completed' and retired['after']['closed']
        assert retired['after']['glyphResidency'] == {'entries':0,'leasedEntries':0,'payloadBytes':0}
        assert retired['after']['paintNodes'] == retired['after']['paintItems'] == 0
        assert retired['before']['activated'] == 7
        assert next(r for r in retired['before']['retained'] if r['id']=='row-000')['text']=='触发7'
        assert len([r for r in retired['before']['retained'] if r['id'].startswith('row-')]) == 20
        assert audio['status']=='complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
        assert [r['sequence'] for r in audio['records']] == list(range(len(audio['records'])))
        starts = [r for r in audio['records'] if r['stage']=='device-start-accepted']
        stops = [r for r in audio['records'] if r['stage']=='device-stop-issued']
        assert len(starts)==len(stops)==32
        assert {r['voice']['id'] for r in starts} == {r['voice']['id'] for r in stops} == {'voice:neutral-'+str(i).zfill(2) for i in range(32)}
        assert len({(r['session'],r['execution'],r['revision']) for r in starts+stops})==1
        assert all(r['tick']<=120 for r in starts) and all(r['tick']>=measured['cases'][5]['commit']['tick'] for r in stops)
    assert len(identities) == 3 and count == 24
    report['cases'] = [
        {'id':'24-held-pairs-raw-boundaries18-single-release-activations6-half-open-cancellations24-duplicate-releases-inert','status':'PASS'},
        {'id':'three-sequential-owned-parents24-actual-DPI-moves48-decoded-panels','status':'PASS'},
        {'id':'three-final-SDK-counters96-audio-start-stop-pairs-zero-glyph-and-paint-retirement','status':'PASS'}]
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'cases':len(report['cases']),'path':str(out/'result.json')}))
raise SystemExit(report['status'] != 'PASS')
