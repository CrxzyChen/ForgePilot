"""Offline, source-era memory ownership review; never a qualification gate."""
import hashlib
import importlib.util
import json
import math
from pathlib import Path
from statistics import median
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-OWNER-REVIEW-v1.json'
MIB = 1048576
FILETIME_EPOCH = 116444736000000000


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def counter(value):
    return type(value) is int and value >= 0


def owner(process):
    pid, birth = process['pid'], process['birthFileTime100ns']
    require(type(pid) is int and pid > 0 and isinstance(birth, str) and
            birth.isascii() and birth.isdigit() and str(int(birth)) == birth and
            int(birth) >= FILETIME_EPOCH, 'Invalid native identity')
    require(process['snapshotBirth'] == birth and process['status'] == 'MEASURED',
            'Unverified native identity')
    return pid, birth


def role(process, metrics):
    pid, birth = owner(process)
    projected = ((int(birth) - FILETIME_EPOCH) // 10) / 1000
    matches = [m for m in metrics if type(m.get('pid')) is int and m['pid'] == pid and
               type(m.get('creationTime')) in (int, float) and
               math.isfinite(m['creationTime']) and m['creationTime'] == projected]
    if len(matches) != 1:
        return {'status': 'UNMATCHED' if not matches else 'AMBIGUOUS', 'label': None}
    m = matches[0]
    if not isinstance(m.get('type'), str) or not m['type'] or (
            'serviceName' in m and not isinstance(m['serviceName'], str)):
        return {'status': 'INVALID_LABEL', 'label': None}
    return {'status': 'COMPATIBLE_CREATION_PROJECTION',
            'label': {'type': m['type'], 'serviceName': m.get('serviceName')}}


def series(rows, values):
    require(len(rows) == len(values), 'Series shape mismatch')
    require(all(v is None or counter(v) for v in values), 'Invalid memory counter')
    points = [{'cycle': r['cycle'], 'bytes': v} for r, v in zip(rows, values) if v is not None]
    missing = [r['cycle'] for r, v in zip(rows, values) if v is None]
    slopes = [(b['bytes'] - a['bytes']) / MIB / (b['cycle'] - a['cycle'])
              for i, a in enumerate(points) for b in points[i + 1:]]
    first = median(p['bytes'] / MIB for p in points[:3]) if points else None
    last = median(p['bytes'] / MIB for p in points[-3:]) if points else None
    slope = median(slopes) if slopes else None
    complete = len(points) == 10 and not missing
    return {'samples': points, 'missingCycles': missing, 'completeTenPoints': complete,
            'slopeMiBPerReopen': slope, 'firstThreeMedianMiB': first,
            'lastThreeMedianMiB': last, 'medianGrowthMiB': last - first if len(points) >= 6 else None,
            'positiveSlopeAndMedianGrowth': bool(complete and slope > 0 and last > first)}


def review_cycles(cycles):
    require(len(cycles) == 39 and [c['cycle'] for c in cycles] == list(range(39)),
            'All original 39 cycles required in order')
    root = (cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth'])
    for i, c in enumerate(cycles):
        require(c['dpi'] == (1, 1.5, 2)[i % 3] and
                c['liveTransitionDpi'] == (1, 1.5, 2)[(i + 1) % 3], 'Changed DPI schedule')
        t = c['afterCloseTree']
        require(t['status'] == 'MEASURED' and not t['rejectedAncestry'] and
                not t['uncertainAncestry'], 'Uncertain native process tree')
        require((t['rootPid'], t['rootBirth']) == root, 'Changed parent identity')
        ids = [owner(p) for p in t['processes']]
        require(len(ids) == len(set(ids)) and len({p[0] for p in ids}) == len(ids) and root in ids,
                'Duplicate or missing owner')
        for field in ('rssBytes', 'privateBytes'):
            require(counter(t[field]) and all(counter(p[field]) for p in t['processes']),
                    'Invalid native byte counter')
            require(t[field] == sum(p[field] for p in t['processes']), 'Incoherent process sum')
        for field in ('heapUsed', 'heapTotal', 'external', 'arrayBuffers'):
            require(counter(c['afterCloseMain'][field]), 'Invalid main heap counter')
        for field in ('used', 'total'):
            require(counter(c['rendererHeap'][field]), 'Invalid renderer heap counter')
        require(c['afterCloseMain']['heapUsed'] <= c['afterCloseMain']['heapTotal'] and
                c['rendererHeap']['used'] <= c['rendererHeap']['total'], 'Heap usage exceeds capacity')
    groups = []
    for dpi in (1, 1.5, 2):
        rows = [c for c in cycles[9:] if c['liveTransitionDpi'] == dpi]
        require(len(rows) == 10, 'Ten measured points per final DPI required')
        snapshots = [{owner(p): p for p in c['afterCloseTree']['processes']} for c in rows]
        owners = sorted(set().union(*(set(s) for s in snapshots)))
        cohorts = []
        for key in owners:
            roles = [{'cycle': c['cycle'], **role(s[key], c['afterClose'])} if key in s else
                     {'cycle': c['cycle'], 'status': 'ABSENT', 'label': None}
                     for c, s in zip(rows, snapshots)]
            labels = {json.dumps(r['label'], sort_keys=True) for r in roles if r['label'] is not None}
            label_status = ('CONFLICTING_LABELS' if len(labels) > 1 else
                            'COMPLETE_COMPATIBLE_LABEL' if len(labels) == 1 and
                            all(r['status'] == 'COMPATIBLE_CREATION_PROJECTION' for r in roles)
                            else 'INCOMPLETE_LABEL')
            cohorts.append({'pid': key[0], 'birth': key[1], 'labelStatus': label_status,
                            'label': json.loads(next(iter(labels))) if label_status == 'COMPLETE_COMPATIBLE_LABEL' else None,
                            'roleObservations': roles,
                            'metrics': {f: series(rows, [s[key][f] if key in s else None for s in snapshots])
                                        for f in ('rssBytes', 'privateBytes')}})
        stable = all(set(s) == set(snapshots[0]) for s in snapshots)
        decompositions = {}
        for field in ('rssBytes', 'privateBytes'):
            if stable:
                deltas = [{'pid': key[0], 'birth': key[1],
                           'deltaBytes': snapshots[-1][key][field] - snapshots[0][key][field]}
                          for key in owners]
                delta = rows[-1]['afterCloseTree'][field] - rows[0]['afterCloseTree'][field]
                require(delta == sum(d['deltaBytes'] for d in deltas), 'Endpoint decomposition mismatch')
                decompositions[field] = {'status': 'EXACT_OBSERVED_ENDPOINT_DECOMPOSITION',
                    'firstCycle': rows[0]['cycle'], 'lastCycle': rows[-1]['cycle'],
                    'aggregateDeltaBytes': delta, 'cohorts': deltas}
            else:
                decompositions[field] = {'status': 'UNAVAILABLE_CHANGED_COHORT_SET',
                                         'aggregateDeltaBytes': None, 'cohorts': []}
        groups.append({'dpi': dpi, 'nativeAggregate': {
            f: series(rows, [c['afterCloseTree'][f] for c in rows]) for f in ('rssBytes', 'privateBytes')},
            'cohorts': cohorts, 'endpointDecomposition': decompositions,
            'mainHeap': {f: series(rows, [c['afterCloseMain'][f] for c in rows])
                         for f in ('heapUsed', 'heapTotal', 'external', 'arrayBuffers')},
            'rendererHeapApproximate': {f: series(rows, [c['rendererHeap'][f] for c in rows])
                                       for f in ('used', 'total')}})
    return {'parent': {'pid': root[0], 'birth': root[1]}, 'warmupCyclesRetained': 9,
            'measuredCycles': 30, 'groups': groups}


def verify_original(evaluator, cycles, method, prior, reviewed):
    checked = evaluator.evaluate(cycles, method)
    require(not checked['failures'] and checked['observedResourceAndWorkChecks'] == 'PASS',
            'Original resource/work assertions failed')
    require(checked['trends'] == prior['trends'], 'Original raw trends disagree')
    for g in reviewed['groups']:
        for field, label in [('rssBytes', 'treeRssMiB'), ('privateBytes', 'treePrivateCommitMiB')]:
            old = prior['trends'][f"dpi:{g['dpi']}:{label}"]
            for key in ('slopeMiBPerReopen', 'firstThreeMedianMiB', 'lastThreeMedianMiB', 'medianGrowthMiB'):
                require(g['nativeAggregate'][field][key] == old[key], 'Independent aggregate trend disagreement')


def summarize(windows):
    groups = [g for w in windows for g in w['groups']]
    cohorts = [c for g in groups for c in g['cohorts']]
    labels = sorted({json.dumps(c['label'], sort_keys=True) for c in cohorts if c['label'] is not None})
    roles = []
    for label in labels:
        matched = [c for c in cohorts if json.dumps(c['label'], sort_keys=True) == label]
        ranges = {}
        for field in ('rssBytes', 'privateBytes'):
            values = [c['metrics'][field]['medianGrowthMiB'] for c in matched]
            ranges[field] = {'medianGrowthRangeMiB': [min(values), max(values)],
                             'positiveSlopeAndGrowthGroups': sum(c['metrics'][field]['positiveSlopeAndMedianGrowth'] for c in matched)}
        roles.append({'label': json.loads(label), 'groups': len(matched), 'metrics': ranges})
    return {'parents': len(windows), 'originalCycles': sum(w['warmupCyclesRetained'] + w['measuredCycles'] for w in windows),
            'finalDpiGroups': len(groups), 'nativeCohortGroups': len(cohorts),
            'completeRoleLabels': sum(c['labelStatus'] == 'COMPLETE_COMPATIBLE_LABEL' for c in cohorts),
            'exactEndpointDecompositions': sum(d['status'] == 'EXACT_OBSERVED_ENDPOINT_DECOMPOSITION'
                                              for g in groups for d in g['endpointDecomposition'].values()),
            'mainHeapCapacityPositiveMedianGrowthGroups': sum(g['mainHeap']['heapTotal']['medianGrowthMiB'] > 0 for g in groups),
            'mainHeapUsedPositiveMedianGrowthGroups': sum(g['mainHeap']['heapUsed']['medianGrowthMiB'] > 0 for g in groups),
            'rendererApproximateAllTenPointsConstantGroups': sum(all(len({p['bytes'] for p in s['samples']}) == 1
                 and s['completeTenPoints'] for s in g['rendererHeapApproximate'].values()) for g in groups),
            'descriptiveRoleRanges': roles,
            'interpretation': 'Ranges describe these eighteen groups, not independent trials or bounds. '
            'Heap capacity growth is not retained-object growth; constant approximate renderer counters '
            'cannot exclude native or heap growth. Reuse existing precise renderer and main-space '
            'diagnostics before new collection. No allocation provenance or calibrated allowance follows.'}


def main():
    contract = read(CONTRACT)
    hashes = {str(CONTRACT): sha(CONTRACT), str(Path(__file__).resolve()): sha(__file__)}
    def bind(path, expected):
        p = (ROOT / path).resolve()
        actual = sha(p)
        require(actual == expected, 'Changed immutable evidence: ' + str(p))
        hashes[str(p)] = actual
        return p
    matrix = read(bind(contract['matrix'], contract['matrixSha256']))
    audit = read(bind(contract['audit'], contract['auditSha256']))
    require(matrix['status'] == 'PASS_SIX_PAIRED_ARMS' and
            audit['status'] == 'SCOPED_CONTINUOUS_SAMPLER_PAIR_MEASURED', 'Selected evidence failed')
    expected = [(1, 'on'), (1, 'off'), (2, 'off'), (2, 'on'), (3, 'on'), (3, 'off')]
    require([(w['repetition'], w['mode']) for w in matrix['windows']] == expected, 'Changed arm schedule')
    def evidence(path):
        p = (ROOT / path).resolve()
        require(str(p) in matrix['artifactHashes'], 'Unbound raw input: ' + str(p))
        return bind(p, matrix['artifactHashes'][str(p)])
    evaluator_path = ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py'
    bind(evaluator_path, matrix['hashes'][str(evaluator_path)])
    spec = importlib.util.spec_from_file_location('original_memory_evaluator', evaluator_path)
    evaluator = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(evaluator)
    windows = []
    for w in matrix['windows']:
        base = Path(w['directory'])
        cycles, method, prior = [read(evidence(base / f)) for f in ('cycles.json', 'method.json', 'resource-audit.json')]
        for p, h in prior['hashes'].items():
            bind(p, h)
        reviewed = review_cycles(cycles)
        require(reviewed['parent'] == {'pid': w['launch']['pid'], 'birth': w['launch']['birth']},
                'Launch parent mismatch')
        verify_original(evaluator, cycles, method, prior, reviewed)
        windows.append({'repetition': w['repetition'], 'mode': w['mode'], **reviewed})
    require(len({(w['parent']['pid'], w['parent']['birth']) for w in windows}) == 6,
            'Repeated independent parent')
    compared, changes = 0, []
    for raw, recorded in matrix['hashes'].items():
        p = Path(raw)
        if not p.is_relative_to(ROOT) or p.is_relative_to(ROOT / 'artifacts'):
            continue
        compared += 1
        actual = sha(p) if p.is_file() else None
        if actual != recorded:
            changes.append({'path': str(p), 'recordedSha256': recorded, 'currentSha256': actual})
    result = {'identity': contract['identity'], 'status': 'SCOPED_HISTORICAL_OWNER_REVIEW',
              'evidenceIntegrity': 'PASS_SELECTED_RAW_INPUTS', 'originalWorkChecks': 'PASS_SIX_ARMS',
              'sourceApplicability': 'HISTORICAL_SOURCE_DRIFT' if changes else 'RECORDED_SOURCES_MATCH',
              'sourceInputsCompared': compared, 'sourceChanges': changes,
              'windows': windows, 'summary': summarize(windows), 'hashes': hashes, 'numericTolerance': None,
              'qualification': 'NOT_RUN', 'formalAdmission': False,
              'limits': contract['limits'], 'roleRule': contract['roleRule'],
              'scope': 'Selected close-boundary raw inputs rechecked. Does not re-audit captures, continuous timeline or all original artifact bindings.'}
    base = ROOT / 'artifacts/engine-functional/r16-memory-owner-review'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='review-', dir=base)) / 'result.json'
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(out), 'sha256': sha(out), 'status': result['status'],
                      'sourceInputsCompared': compared, 'sourceChanges': len(changes),
                      'verifiedBindings': len(hashes), 'parents': len(windows)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
