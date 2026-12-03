"""Independent raw receipt/cmap/counter audit; no promotion to full R16 acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image, ImageChops
import fontTools
from fontTools.ttLib import TTFont

source = Path(sys.argv[1])
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate = read(source)
results = [read(c['details']['receipt']) for c in gate['cases'] if c['status'] == 'PASS']
cases = []
hashes = {str(source): digest(source), str(Path(__file__)): digest(__file__)}

def case(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})

def closure():
    assert gate['status'] == 'PASS' and len(gate['cases']) == len(results) == 2
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    for p, h in (gate['hashes'] | gate['artifactHashes']).items():
        assert digest(p) == h, p
        hashes[p] = h
    for c, r in zip(gate['cases'], results):
        assert r['status'] == 'PASS' and not r['failures'] and not r['skips']
        process = read(Path(c['details']['receipt']).parent / 'process.json')
        assert process['exit'] == 0 and not process.get('error')
        assert process['command'][4].replace('\\', '/').endswith('/target/release/ai-game-player.exe')
        assert process['command'][4] == r['command'][0]
    font_root = Path(fontTools.__file__).parent
    for p in font_root.rglob('*'):
        if p.is_file() and p.suffix in ['.py', '.pyd']:
            hashes[str(p)] = digest(p)
    return {'windows': 2, 'sourceBuildClosure': 'CURRENT', 'fontTools': fontTools.__version__}

case('current-Release-package-and-observer-source-closure', closure)

def pressure():
    cold, final = [r['close']['close']['nativeUiRetirement']['before'] for r in results]
    face = TTFont('third-party/noto-sans-sc/NotoSansSC.ttf')
    cmap = face.getBestCmap()
    keys = set()
    for node in cold['retained']:
        if node['text_style'] is not None:
            for ch in node['text']:
                assert ord(ch) in cmap
                keys.add((face.getGlyphID(cmap[ord(ch)]), node['text_style']['size']))
    pressure_keys = {(face.getGlyphID(cmap[cp]), 16) for cp in range(0x4e00, 0x5a00)}
    assert all(k[0] != 0 for k in pressure_keys)
    assert len(pressure_keys) == 3071  # Actual bundled cmap aliases U+58AB/U+58FF.
    empty = {k for k in keys | pressure_keys if face['glyf'][face.getGlyphName(k[0])].numberOfContours == 0}
    assert empty == {(face.getGlyphID(cmap[32]), 16)}
    assert cold['glyphResidency']['entries'] == len(keys)
    assert cold['glyphWork']['rasterizations'] == len(keys - empty)
    assert cold['glyphWork']['evictions'] == 0
    expected_entries = len(keys | pressure_keys)
    expected = len((keys | pressure_keys) - empty)
    assert final['glyphWork']['rasterizations'] == expected, (final['glyphWork'], expected)
    assert final['glyphWork']['acceptedRequests'] - cold['glyphWork']['acceptedRequests'] == 3072
    assert final['glyphWork']['acceptedRequests'] - final['glyphWork']['hits'] == expected_entries
    assert final['glyphResidency']['entries'] == 2048
    assert final['glyphWork']['evictions'] == expected_entries - 2048
    assert final['glyphResidency']['payloadBytes'] <= 33554432
    assert final['paintNodesBuilt'] - cold['paintNodesBuilt'] == 3072, (cold['paintNodesBuilt'], final['paintNodesBuilt'])
    assert cold['paintNodes'] == final['paintNodes'] == 24
    a = {n['id']: n for n in cold['retained']}
    b = {n['id']: n for n in final['retained']}
    assert b['row-000']['text'] == chr(0x59ff)
    normalized = dict(b['row-000'], text=a['row-000']['text'])
    assert normalized == a['row-000']
    assert {k:v for k,v in a.items() if k != 'row-000'} == {k:v for k,v in b.items() if k != 'row-000'}
    for r in results:
        after = r['close']['close']['nativeUiRetirement']['after']
        assert after['closed'] and after['glyphResidency'] == {'entries':0,'leasedEntries':0,'payloadBytes':0}
    return {'pressureScalars':3072,'uniquePressureGlyphIDs':len(pressure_keys),'coldGlyphKeys':len(keys),
            'totalRasterizations':expected,'incrementalEvictions':expected_entries-2048,'uniqueCacheKeys':expected_entries,'emptyOutlineKeys':len(empty),
            'additionalPaintNodesBuilt':3072,'finalPayloadBytes':final['glyphResidency']['payloadBytes'],
            'warmWrites':120,'extraRasterOrPaintWork':0,'perFrameResidency':'NOT_OBSERVED'}

case('exact-cmap-union-and-3072-leaf-paints-with-no-extra-warm-work', pressure)

def timeline():
    count = 0
    for c, r in zip(gate['cases'], results):
        root = Path(c['details']['receipt']).parent
        raw = []
        for line in (root / 'stderr.txt').read_text(encoding='utf8').splitlines():
            try: value = json.loads(line)
            except ValueError: continue
            if value.get('kind') == 'native-window-input-trace/1': raw.append(value)
        assert raw == r['trace']
        assert [x['sequence'] for x in raw] == list(range(len(raw)))
        assert all(x['stage'] != 'trace-truncated' for x in raw)
        commits = [x['tick'] for x in raw if x['stage'] == 'inputs-committed']
        assert commits == list(range(1, max(commits)+1))
        presented = {x['tick'] for x in raw if x['stage'] == 'present-submitted'}
        assert r['terminalTick'] in presented
        if r['mode'] == 'pressure':
            assert max(commits) >= 6505
            assert all(t in presented or t+1 in presented for t in range(241,6384,2)), 'SCHEDULED_GLYPH_WITHOUT_SUBMITTED_FRAME'
        else: assert max(commits) < 240
        assert all(int(x['clockBridge']['unixBeforeNs']) <= int(x['clockBridge']['unixAfterNs']) for x in raw)
        assert r['birthFiletime100ns'] and r['pid'] and r['hwnd']
        for capture in r['captures']:
            im = Image.open(root / capture['file']).convert('RGB')
            assert im.size == (round(640*r['dpi']),round(580*r['dpi']))
            assert capture['beforeTick'] >= capture['targetTick']
            # The unchanged four-quadrant source image must reach composed pixels.
            for x,y,color in [(62,594,(255,0,0)),(74,594,(0,255,0)),(62,606,(0,0,255)),(74,606,(255,255,255))]:
                assert im.getpixel((round((x-40)*r['dpi']),round((y-40)*r['dpi']))) == color
            count += 1
        if r['mode'] == 'pressure':
            # Both captures occur after final scalar. Exact PNG pixels prove stable sampled warm display.
            left = Image.open(root/'tick-6384.png').convert('RGB')
            right = Image.open(root/'tick-6505.png').convert('RGB')
            assert ImageChops.difference(left,right).getbbox() is None
    return {'composedPNGs':count,'actualDPI':sorted({r['dpi'] for r in results}),
            'pressureCommittedTicks':max(x['tick'] for x in results[1]['trace'] if x['stage']=='inputs-committed'),
            'warmPixels':'BYTE_EQUIVALENT_DECODED_RGB','qualification':'NOT_RUN'}

case('complete-tick-traces-milestone-composition-and-warm-pixels', timeline)

def audio():
    total = 0
    for c,r in zip(gate['cases'],results):
        root = Path(c['details']['receipt']).parent
        outputs = [json.loads(s) for s in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
        recorded = next(x for x in outputs if x.get('kind') == 'native-audio-cursor-trace/1')
        assert recorded == r['audio']
        assert recorded['status']=='complete' and recorded['retired'] and not recorded['clockFailed'] and not recorded['truncated'] and recorded['failure'] is None
        active = {}; starts = 0; stops = 0
        for event in recorded['records']:
            if event['stage'] not in ['device-start-accepted','device-stop-issued']: continue
            key = (event['session'],event['execution'],event['revision'],event['voice']['id'])
            if event['stage']=='device-start-accepted':
                assert key not in active and event['tick'] <= 120
                active[key]=event; starts+=1
            else:
                assert key in active and event['tick']>=r['terminalTick']
                assert int(event['unixBeforeNs'])>=int(active.pop(key)['unixAfterNs'])
                stops+=1
        assert not active and starts==stops==32
        for field in ['hostSession','selected','generation']:
            assert r['initialInventory'][field]==r['terminalInventory'][field]
        for label in ['initialInventory','terminalInventory']:
            assert r[label] in outputs and r[label]['generation']==1 and r[label]['error'] is None
        total+=starts
    return {'pairedCursors':total,'hotRestarts':0,'deviceGeneration':1,'endpointSignal':'NOT_MEASURED'}

case('raw-live-audio-cursors-device-inventory-and-all-terminal-stops', audio)

def preserved_failure():
    old_gate_path = Path('artifacts/engine-functional/R16/mixed-player-glyph-pressure/run-ELh8mL/result.json')
    old_audit_path = Path('artifacts/engine-functional/r16-mixed-player-glyph-evidence/run-dsbkdpot/result.json')
    contract_path = 'docs/testing/R16-MIXED-PLAYER-GLYPH-PRESSURE.json'
    contract_snapshot = Path('artifacts/engine-functional/r16-mixed-player-glyph-pressure/run-lWBjna/contract-before-empty-glyph-accounting.json')
    audit_snapshot = old_audit_path.parent / 'audit-before-empty-glyph-and-native-clock-accounting.py'
    old_gate, old_audit = read(old_gate_path), read(old_audit_path)
    assert old_gate['status'] == 'PASS' and old_audit['status'] == 'FAIL'
    assert len(old_audit['failures']) == 2
    assert 'atMicros' in old_audit['failures'][1]['error']
    assert digest(contract_snapshot) == old_gate['hashes'][contract_path]
    old_audit_source = next(p for p in old_audit['hashes'] if p.replace('\\','/').endswith('/check-r16-mixed-player-glyph-evidence.py'))
    assert digest(audit_snapshot) == old_audit['hashes'][old_audit_source]
    for p,h in (old_gate['hashes'] | old_gate['artifactHashes']).items():
        if p == contract_path: continue
        assert digest(p) == h, p
        hashes[p] = h
    for p in [old_gate_path, old_audit_path, contract_snapshot, audit_snapshot]:
        hashes[str(p)] = digest(p)
    assert read(contract_path)['identity'] == 'r16-mixed-player-glyph-pressure/2'
    assert source != old_gate_path
    return {'firstCapture':'2/2 PASS aggregate windows','firstAudit':'2/4 FAIL preserved',
            'correction':'One empty-outline space cache entry is excluded only from raster count; use actual native UTC nanosecond brackets',
            'currentCapture':'Fresh independent windows under corrected frozen contract'}

case('first-failed-audit-and-original-contract-source-preserved', preserved_failure)
base=Path('artifacts/engine-functional/r16-mixed-player-glyph-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,
        'failures':[c for c in cases if c['status']=='FAIL'],'skips':[],'hashes':hashes,'qualification':'NOT_RUN',
        'scope':'Current ordinary Release mixed bound-text pressure aggregate only; no per-frame cache/otherDPI/RSS/endpoint/full-round claim'}
(out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':report['status'],'passed':sum(c['status']=='PASS' for c in cases),'failed':len(report['failures']),'receipt':str(out/'result.json'),'failures':report['failures']}))
sys.exit(0 if report['status']=='PASS' else 1)
