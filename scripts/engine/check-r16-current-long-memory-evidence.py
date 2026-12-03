"""Verify current native-memory attribution without qualifying diagnostic RSS."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-current-long-memory-attribution'))
bindings = {}
cases = []


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


gate = read(sys.argv[1])
root = Path(gate['cases'][0]['details']['output'])
analysis = read(root / 'current-long-memory-attribution-analysis.json')
baseline_path = 'artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-2SQOPR/result.json'
baseline = read(baseline_path)
prior = Path(baseline['cases'][0]['details']['receipt']).parent


def closure():
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 1
    assert baseline['cases'][0]['status'] == 'PASS' and baseline['cases'][1]['status'] == 'FAIL'
    for receipt in [gate, baseline]:
        for source, expected in (receipt['hashes'] | receipt['artifactHashes']).items():
            bind(source, expected)
    for source, expected in analysis['hashes'].items():
        bind(source, expected)
    assert analysis['status'] == 'ANALYZED' and analysis['qualification'] == 'NOT_RUN'
    original = bind(prior / 'probe.mjs').read_bytes().decode('utf-8')
    candidate = bind(root / 'probe.mjs').read_bytes().decode('utf-8')
    restored = candidate
    for old, new in [(str(root), str(prior)), (str(root / 'project'), str(prior / 'project')), (str(root / 'app'), str(prior / 'app'))]:
        assert restored.count(json.dumps(old)) == 1
        restored = restored.replace(json.dumps(old), json.dumps(new))
    restored = restored.replace("import {appendFileSync} from 'node:fs';import {getHeapSpaceStatistics,getHeapStatistics} from 'node:v8';", '')
    start = restored.index("const traceCommand=(method,params={})=>")
    end = restored.index('for(let cycle=0;cycle<30;cycle++){', start)
    trace_code = restored[start:end]
    assert "deterministic:false,levelOfDetail:'detailed'" in trace_code
    assert "categories:'-*,disabled-by-default-memory-infra'" in trace_code
    assert "forcedGc:false" in trace_code
    # Added block replaces the original loop header and starts with one newline.
    assert restored[start - 1] == '\n'
    restored = restored[:start - 1] + restored[end:]
    pattern = r"preciseClosed\.push\(\{cycle,heap:await traceCommand\('Runtime.getHeapUsage'\).*?if\(cycle===29\)await finishTrace\(\);"
    matched = re.findall(pattern, restored)
    assert len(matched) == 1
    assert "mainSpaces:getHeapSpaceStatistics(),mainHeap:getHeapStatistics()" in matched[0]
    assert "if([0,6,17,25,29].includes(cycle))await dump('closed-'+cycle)" in matched[0]
    restored = re.sub(pattern, '', restored)
    restored = restored.replace("phase:'ui-audio-native-memory-diagnostic'", "phase:'ui2-workbench-lifecycle'")
    restored = restored.replace('diagnostic-30-cycles-five-Chromium-memory-dumps-no-performance-qualification', 'same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement')
    prefix = 'DIAGNOSTIC ONLY: 30 cycles and five detailed Chromium native memory dumps. Explicit deterministic:false; no forced GC, but tracing can perturb allocation/timing. Not RSS qualification. Inherited workload description below describes the full original runner; only 30 cycles executed here. '
    assert restored.count(prefix) == 1
    restored = restored.replace(prefix, '')
    assert restored == original, 'Diagnostic changed original workload outside declared observation additions'
    assert not re.search(r'collectGarbage|takeHeapSnapshot|clearCache|setFlagsFromString', candidate)
    return {'baseline': baseline_path, 'baselineStatus': 'FAIL', 'exactProbeRestoration': True,
            'sameCurrentSourcesAndBundles': True, 'fixedDumpCycles': [1, 7, 18, 26, 30]}


def workload():
    cycles = read(root / 'cycles.json')
    raw = read(root / 'workbench-result.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == len(cycles) == 30 and raw['errors'] == []
    observations = read(root / 'process-observations.json')
    assert len(observations) == 66
    identity = {(c['afterCloseTree']['rootPid'], c['afterCloseTree']['rootBirth']) for c in cycles}
    assert len(identity) == 1
    for observation in observations:
        attempts = observation['attempts']
        assert all(a['error'] for a in attempts[:-1])
        last = attempts[-1]; tree = json.loads(last['stdout'])
        assert last['exit'] == 0 and last['error'] is None and not last['killed']
        assert tree['status'] == 'MEASURED' and (tree['rootPid'], tree['rootBirth']) in identity
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
    for i, cycle in enumerate(cycles):
        assert cycle['cycle'] == i and cycle['completedFrames'] == len(cycle['frames']) == 120
        assert len({f['captureSha256'] for f in cycle['frames']}) == 120
        assert cycle['committedTicks'] == cycle['lastTick'] - cycle['firstTick'] >= 120
        assert cycle['audioReady']['liveCursors'] == 32 and cycle['audioReady']['decodes'] == 4 * (i + 1)
        assert cycle['audioClosed']['starts'] == cycle['audioClosed']['stops'] == 32 * (i + 1)
        assert cycle['audioClosed']['contexts'] == [] and cycle['audioClosed']['liveCursors'] == 0
    for dpi in [1, 1.5, 2]:
        pixels = []
        for folder in [root, prior]:
            for mode in ['cdp', 'electron']:
                with Image.open(bind(folder / f'capture-pair-{dpi}-{mode}.png')) as image:
                    assert image.size == (200 * dpi, 24 * dpi)
                    pixels.append(image.convert('RGBA').tobytes())
        assert all(p == pixels[0] for p in pixels)
    return {'cycles': 30, 'distinctFrames': 3600, 'ticks': sum(c['committedTicks'] for c in cycles),
            'audioPairs': 960, 'processBoundaries': 66, 'staticPixels': 'BYTE_EXACT_AT_ALL_THREE_DPR'}


def attribution():
    precise = read(root / 'precise-closed.json')
    dumps = read(root / 'memory-dumps.json')
    trace = read(root / 'native-memory-trace.json')
    assert len(precise) == len(analysis['rows']) == 30 and len(dumps) == len(analysis['stages']) == 5
    for i, (p, row) in enumerate(zip(precise, analysis['rows'])):
        assert p['cycle'] == row['cycle'] == i
        for key in ['heap', 'dom', 'mainSpaces', 'mainHeap']:
            assert row[key] == p[key]
        assert len({s['space_name'] for s in p['mainSpaces']}) == len(p['mainSpaces'])
        assert all(0 <= s['space_used_size'] <= s['space_size'] for s in p['mainSpaces'])
    events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
    for stage, dump in zip(analysis['stages'], dumps):
        assert stage['label'] == dump['label'] and stage['heap'] == dump['stageHeap'] and stage['dom'] == dump['stageDom']
        for role, pid in stage['pids'].items():
            actual = {}
            for event in events:
                if event['id'] == stage['exportedId'] and event['pid'] == pid:
                    for name, node in event['args']['dumps']['allocators'].items():
                        values = {k: int(v['value'], 16) for k, v in node.get('attrs', {}).items() if v.get('type') == 'scalar' and v.get('units') == 'bytes'}
                        assert name not in actual
                        actual[name] = values
            assert actual == stage['allocations'][role]
    for result, stage in zip(analysis['stageAllocatorDeltas'], analysis['stages'][1:]):
        assert result['label'] == stage['label']
        for role in ['Browser', 'Tab', 'GPU']:
            before = analysis['stages'][0]['allocations'][role]; after = stage['allocations'][role]
            expected = {name: {key: after.get(name, {}).get(key, 0) - before.get(name, {}).get(key, 0)
                               for key in before.get(name, {}).keys() | after.get(name, {}).keys()}
                        for name in before.keys() | after.keys() if before.get(name) != after.get(name)}
            assert result['allocations'][role] == expected
    return {'preciseHeapAndMainSpaceSamples': 30, 'nativeStages': 5, 'deltasIndependentlyRecomputed': True,
            'scope': 'Overlapping allocator capacities and used bytes, not reachability or additive physical RSS. No qualification.'}


for name, action in [('exact-current-build-probe-and-preserved-baseline', closure),
                     ('original-thirty-cycle-workload-and-static-pixels', workload),
                     ('independent-native-allocators-and-main-spaces', attribution)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-current-long-memory-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
path = OUT / 'result.json'; path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False)); print(path)
sys.exit(0 if result['status'] == 'PASS' else 1)
