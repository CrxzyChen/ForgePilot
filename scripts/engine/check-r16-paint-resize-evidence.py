"""Recompute logical canvas backing charge from actual DOM setter observations."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def inspect(row):
    assert row['status'] == 'PASS' and row['traces'], 'MISSING_TRACE'
    canvases, starts = {}, {}
    total = peak = candidate_events = 0
    for event in row['traces']:
        key, identity = event['key'], event['canvas']
        assert key in ('width', 'height') and type(identity) is int, 'EVENT_IDENTITY'
        old = event['old']
        for value in [old['width'], old['height'], event['width'], event['height']]:
            assert type(value) is int and value >= 0, 'DIMENSION'
        if identity not in canvases:
            assert identity == len(canvases) + 1, 'CANVAS_SEQUENCE'
            assert old == {'width': 300, 'height': 150}, 'DEFAULT_CANVAS_DIMENSIONS'
            canvases[identity] = (event['owner'], old)
            total += old['width'] * old['height']
            peak = max(peak, total)
        owner, previous = canvases[identity]
        assert owner == event['owner'] and previous == old, 'OWNER_OR_DIMENSION_CHAIN'
        other = 'height' if key == 'width' else 'width'
        assert event[other] == old[other], 'UNOBSERVED_AXIS_MUTATION'
        area = event['width'] * event['height']
        assert area == event['pixels'], 'AREA'
        total += area - old['width'] * old['height']
        peak = max(peak, total)
        canvases[identity] = (owner, {'width': event['width'], 'height': event['height']})
        if 'target' in event:
            assert owner == 'candidate' and type(event['batch']) is int, 'RESIZE_OWNER'
            group = (identity, event['batch'])
            start = starts.setdefault(group, old['width'] * old['height'])
            target = event['target']
            limit = max(start, target['width'] * target['height'])
            assert event['limit'] == limit and area <= limit, 'INTERMEDIATE_AREA_BOUND'
            candidate_events += 1
    assert candidate_events > 0, 'NO_CANDIDATE_RESIZES'
    assert len(canvases) == row['canvasCount'], 'CANVAS_COUNT'
    assert peak * 4 == row['peakRequestedRgbaBytes'], 'WHOLE_TRACE_PEAK'
    assert total == 0 and row['closedRequestedBytes'] == 0, 'RETIRED_STORAGE'
    assert all(dim == {'width': 0, 'height': 0} for _, dim in canvases.values()), 'RETIRED_DIMENSIONS'
    if row['kind'].startswith('resize-dpi-'):
        assert row['detail']['comparisons'] == 12 and not row['detail']['violations'], 'PIXEL_COMPARISONS'
    elif row['kind'] == '200-node-staging-bound':
        detail = row['detail']
        assert (detail['nodes'], detail['publications'], detail['created']) == (200, 36, 400), 'FIXTURE_SCALE'
        assert detail['violationCount'] == 0, 'PRESSURE_VIOLATIONS'
    else:
        assert row['kind'] == 'staging-failure-atomicity' and row['detail']['draws'] == 2, 'FAILURE_SCENARIO'
    return {'events': len(row['traces']), 'canvases': len(canvases),
            'resizeGroups': len(starts), 'peakRequestedRgbaBytes': peak * 4}


def main():
    path = Path(sys.argv[1]).resolve()
    report = read(path)
    contract = Path('docs/testing/R16-PAINT-RESIZE-v1.json')
    spec = read(contract)
    assert report['status'] == 'PASS' and not report['failures'] and not report['skips'] and not report['changedInputs']
    assert [c['id'] for c in report['cases']] == spec['cases']
    bindings = {str(path): digest(path), str(contract.resolve()): digest(contract), str(Path(__file__).resolve()): digest(__file__)}
    for group in ['hashes', 'artifactHashes']:
        for source, expected in report[group].items():
            assert digest(source) == expected, source
            bindings[str(Path(source).resolve())] = expected
    rows, summaries = [], []
    for case in report['cases']:
        assert case['status'] == 'PASS'
        row = read(case['details']['receipt'])
        assert row['kind'] == case['id'] and len(row['checks']) == case['details']['checks']
        summaries.append({'case': case['id'], **inspect(row)})
        rows.append(row)
    controls = []
    for name in ['missing-trace', 'changed-peak', 'wrong-owner', 'hidden-axis-change', 'forged-bound', 'missing-retirement']:
        changed = copy.deepcopy(rows[0])
        if name == 'missing-trace': changed['traces'] = []
        elif name == 'changed-peak': changed['peakRequestedRgbaBytes'] = 0
        elif name == 'wrong-owner': changed['traces'][1]['owner'] = 'foreign'
        elif name == 'hidden-axis-change': changed['traces'][0]['width' if changed['traces'][0]['key'] == 'height' else 'height'] += 1
        elif name == 'forged-bound': next(e for e in changed['traces'] if 'target' in e)['limit'] += 1
        else: changed['traces'] = changed['traces'][:-1]
        try:
            inspect(changed)
        except AssertionError as error:
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise AssertionError('Control admitted: ' + name)
    out = Path(tempfile.mkdtemp(prefix='verified-', dir='artifacts/engine-functional/r16-paint-resize'))
    result = {'identity': 'r16-paint-resize-evidence/1', 'status': 'PASS_SCOPED_CANVAS_DIMENSION_BOUND',
              'summaries': summaries, 'controls': controls, 'bindings': bindings, 'failures': [], 'skips': [],
              'scope': 'Simultaneous logical RGBA dimensions, including initial300x150canvas sizes, all observed resize stages and retirement. Pixel equality asserted in actual Electron probe. Not allocator/native/GPU memory or RSS measurement.',
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    target = out / 'record.json'
    target.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(target.resolve()), 'sha256': digest(target), 'summaries': summaries, 'controls': len(controls)}))


if __name__ == '__main__':
    main()
