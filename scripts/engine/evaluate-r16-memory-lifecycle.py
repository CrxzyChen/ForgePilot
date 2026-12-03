"""Versioned R16 memory observations. No uncalibrated memory PASS is emitted."""
import argparse
import hashlib
import json
import math
from pathlib import Path
from statistics import median

IDENTITY = 'r16-memory-acceptance-amendment/1'
CONTRACT = Path('docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json')
MIB = 1048576
DPIS = (1, 1.5, 2)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def trend(points):
    """Slope uses actual reopen indices, not index within a three-cycle DPI group."""
    slopes = [(b['value'] - a['value']) / (b['cycle'] - a['cycle'])
              for i, a in enumerate(points) for b in points[i + 1:]]
    first = median([p['value'] for p in points[:3]])
    last = median([p['value'] for p in points[-3:]])
    return {'samples': points, 'count': len(points), 'slopeMiBPerReopen': median(slopes) if slopes else None,
            'firstThreeMedianMiB': first, 'lastThreeMedianMiB': last,
            'medianGrowthMiB': last - first, 'verdict': 'REVIEW_REQUIRED'}


def evaluate(cycles, manifest=None):
    failures = []
    def require(ok, message):
        if not ok:
            failures.append(message)

    amended = bool(manifest and manifest.get('identity') == IDENTITY)
    require(manifest is None or amended, 'unknown measurement method')
    if amended:
        require(manifest.get('contractSha256') == digest(CONTRACT), 'amendment hash mismatch')
        require(manifest.get('warmupCycles') == 9 and manifest.get('measuredCycles') == 30,
                'fixed 9 warmup plus 30 measured cycles required')
        require(len(cycles) == 39, 'incomplete 39-cycle collection')
    else:
        require(bool(cycles), 'no cycles')
    if not cycles:
        return {'identity': IDENTITY, 'status': 'FAIL', 'qualification': 'NOT_RUN', 'failures': failures}

    parent = cycles[0]['parent']
    root = (cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth'])
    tokens = set()
    observed = []
    for index, c in enumerate(cycles):
        prefix = f'cycle {index}: '
        require(c['cycle'] == index, prefix + 'missing, duplicated or reordered cycle')
        require(c['parent'] == parent, prefix + 'parent changed')
        require(c['token'] not in tokens, prefix + 'session token reused')
        tokens.add(c['token'])
        require(c['dpi'] == DPIS[index % 3] and c['liveTransitionDpi'] == DPIS[(index + 1) % 3],
                prefix + 'DPI workload changed')
        require(number(c['closeMs']) and 0 <= c['closeMs'] <= 2000, prefix + 'close deadline')
        require(c['completedFrames'] == 120 and len(c['frames']) == 120, prefix + 'frame count')
        require(c['committedTicks'] == c['lastTick'] - c['firstTick'] and c['committedTicks'] >= 120,
                prefix + 'committed tick coverage')
        previous = None
        for frame_index, f in enumerate(c['frames']):
            require(f['frame'] == frame_index, prefix + 'frame sequence')
            require(f['dpi'] == (c['dpi'] if frame_index < 60 else c['liveTransitionDpi']),
                    prefix + 'in-session DPI transition')
            require(bool(f['captureSha256']) and f['captureSha256'] != previous, prefix + 'repeated composed frame')
            previous = f['captureSha256']
        ready, closed = c['audioReady'], c['audioClosed']
        require(ready['liveCursors'] == 32 and len(ready['contexts']) == 1, prefix + 'live audio workload')
        require(ready['starts'] == (index + 1) * 32 and ready['decodes'] == 4 and
                ready['resourceRequests'] == (index + 1) * 4 and ready['wavHashes'] == (index + 1) * 8,
                prefix + 'audio work counters')
        require(closed['liveCursors'] == 0 and closed['contexts'] == [] and
                closed['stops'] == closed['starts'] == (index + 1) * 32, prefix + 'audio retirement')
        require(c['retiredObserver'] == {'width': 0, 'height': 0}, prefix + 'observer canvas retirement')
        require(not any(f['family'].startswith('NativeUiPinned') for f in c['closedFonts']),
                prefix + 'session font retirement')
        for boundary in ('beforeCloseTree', 'afterCloseTree'):
            tree = c[boundary]
            require(tree['status'] == 'MEASURED' and tree.get('uncertainAncestry') == [],
                    prefix + boundary + ' unavailable ownership')
            require((tree['rootPid'], tree['rootBirth']) == root and tree['rootPid'] == parent['pid'],
                    prefix + boundary + ' root identity changed')
            owners = set()
            for p in tree['processes']:
                key = (p['pid'], p['birthFileTime100ns'])
                require(key not in owners and p['status'] == 'MEASURED', prefix + 'duplicate/unavailable process')
                owners.add(key)
                require(p['snapshotBirth'] == p['birthFileTime100ns'], prefix + 'process birth mismatch')
                for metric in ('rssBytes', 'privateBytes'):
                    require(number(p[metric]) and p[metric] >= 0, prefix + 'invalid process ' + metric)
            require(root in owners, prefix + 'missing root owner')
            for metric in ('rssBytes', 'privateBytes'):
                require(number(tree[metric]) and tree[metric] == sum(p[metric] for p in tree['processes']),
                        prefix + 'invalid aggregate ' + metric)
            observed.append(tree['rssBytes'] / MIB)
        native = [p for p in c['beforeCloseTree']['processes']
                  if p['name'].lower() in ('game-runtime.exe', 'ui-runtime-v2.exe')]
        require(len(native) >= 2, prefix + 'native workload missing')
        require(not any(p['name'].lower() in ('game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe')
                        for p in c['afterCloseTree']['processes']), prefix + 'native child retirement')
        require(not any(p['name'].lower() == 'studio-host-clock.exe'
                        for p in c['beforeCloseTree']['processes']), prefix + 'paused clock retirement')
    measured = cycles[9:] if amended else cycles
    series = {}
    for dpi in DPIS:
        rows = [c for c in measured if c['liveTransitionDpi'] == dpi]
        if amended:
            require(len(rows) == 10, f'DPI {dpi}: ten measured points required')
        if not rows:
            continue
        metrics = {
            'treeRssMiB': lambda c: c['afterCloseTree']['rssBytes'],
            'treePrivateCommitMiB': lambda c: c['afterCloseTree']['privateBytes'],
            'mainHeapUsedMiB': lambda c: c['afterCloseMain']['heapUsed'],
            'mainHeapCapacityMiB': lambda c: c['afterCloseMain']['heapTotal'],
        }
        owners = {(p['pid'], p['birthFileTime100ns']) for c in rows for p in c['afterCloseTree']['processes']}
        for pid, birth in sorted(owners):
            for field, label in [('rssBytes', 'rss'), ('privateBytes', 'privateCommit')]:
                metrics[f'process:{pid}:{birth}:{label}MiB'] = lambda c, pid=pid, birth=birth, field=field: next(
                    (p[field] for p in c['afterCloseTree']['processes']
                     if p['pid'] == pid and p['birthFileTime100ns'] == birth), None)
        for label, value in metrics.items():
            points = [{'cycle': c['cycle'], 'value': value(c) / MIB} for c in rows if number(value(c))]
            missing = [c['cycle'] for c in rows if not number(value(c))]
            series[f'dpi:{dpi}:{label}'] = {**trend(points), 'missingCycles': missing} if points else {
                'count': 0, 'missingCycles': missing, 'verdict': 'NOT_RUN'}
    original_growth = [(c['afterCloseTree']['rssBytes'] - cycles[0]['afterCloseTree']['rssBytes']) / MIB for c in cycles]
    warm = {c['liveTransitionDpi']: c for c in cycles[:9]} if amended else {}
    matched = [{'cycle': c['cycle'], 'dpi': c['liveTransitionDpi'],
                'growthMiB': (c['afterCloseTree']['rssBytes'] - warm[c['liveTransitionDpi']]['afterCloseTree']['rssBytes']) / MIB}
               for c in measured] if amended else []
    peak = max(observed)
    require(peak <= 1536, 'sampled Studio process-tree RSS exceeds 1536 MiB')
    return {
        'identity': IDENTITY, 'status': 'FAIL' if failures else 'REVIEW_REQUIRED', 'qualification': 'NOT_RUN',
        'scope': 'NEW_METHOD_COLLECTION' if amended else 'LEGACY_DIAGNOSTIC_ONLY',
        'failures': failures, 'observedResourceAndWorkChecks': 'FAIL' if failures else 'PASS',
        'cycles': len(cycles), 'warmupCycles': 9 if amended else 0, 'measuredCycles': len(measured),
        'completedFrames': sum(c['completedFrames'] for c in cycles),
        'committedTicks': sum(c['committedTicks'] for c in cycles), 'closeMaxMs': max(c['closeMs'] for c in cycles),
        'rssAlert': {'thresholdMiB': 32, 'status': 'ALERT' if any(g > 32 for g in original_growth) or any(
            row['growthMiB'] > 32 for row in matched) else 'CLEAR', 'originalFirstCloseGrowthMiB': original_growth,
            'matchedWarmupGrowth': matched, 'hardFailure': False},
        'peak': {'sampledRssMiB': peak, 'budgetMiB': 1536, 'verdict': 'FAIL' if peak > 1536 else 'NOT_RUN',
                 'coverage': 'boundary samples only; full-run peak is unmeasured'},
        'trends': series, 'trendCalibration': 'NOT_RUN', 'trendVerdict': 'REVIEW_REQUIRED',
        'unmeasured': ['full-run peak', 'all three repetitions', 'live native allocation owners',
                       'all queued loads/operations and retired callback counters', 'other hosts and R16 gates'],
        'limitations': 'RSS includes shared-page double counting. Private bytes are committed, not resident. '
                        'Positive/zero slope neither proves nor disproves a leak. Historical failures remain unchanged.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cycles', type=Path)
    parser.add_argument('--manifest', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    try:
        manifest = json.loads(args.manifest.read_text(encoding='utf8')) if args.manifest else None
        result = evaluate(json.loads(args.cycles.read_text(encoding='utf8')), manifest)
    except (KeyError, TypeError, ValueError, OSError) as error:
        result = {'identity': IDENTITY, 'status': 'FAIL', 'qualification': 'NOT_RUN',
                  'failures': ['Unavailable or malformed observations: ' + str(error)]}
    result['hashes'] = {str(p): digest(p) for p in [Path(__file__), CONTRACT, args.cycles, args.manifest] if p and p.exists()}
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'output': str(args.output), 'status': result['status'], 'qualification': 'NOT_RUN'}))
    return 1 if result['status'] == 'FAIL' else 0


if __name__ == '__main__':
    raise SystemExit(main())
