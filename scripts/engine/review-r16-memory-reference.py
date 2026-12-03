"""Review historical memory references without turning drift into a tolerance."""
import hashlib
import importlib.util
import json
from pathlib import Path
from statistics import median
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-REFERENCE-REVIEW-v1.json'
MIB = 1048576


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def series(rows, values):
    points = [{'cycle': r['cycle'], 'valueMiB': v / MIB}
              for r, v in zip(rows, values) if v is not None]
    missing = [r['cycle'] for r, v in zip(rows, values) if v is None]
    slopes = [(b['valueMiB'] - a['valueMiB']) / (b['cycle'] - a['cycle'])
              for i, a in enumerate(points) for b in points[i + 1:]]
    first = median(p['valueMiB'] for p in points[:3]) if points else None
    last = median(p['valueMiB'] for p in points[-3:]) if points else None
    slope = median(slopes) if slopes else None
    # Endpoint blocks need three observations each and must not overlap.
    complete = len(points) == 10 and not missing
    return {'samples': points, 'missingCycles': missing, 'completeTenPoints': complete,
            'slopeMiBPerReopen': slope, 'firstThreeMedianMiB': first,
            'lastThreeMedianMiB': last,
            'medianGrowthMiB': last - first if len(points) >= 6 else None,
            'positiveSlopeAndMedianGrowth': bool(complete and slope > 0 and last > first)}


def review_cycles(cycles):
    require(len(cycles) == 39 and [c['cycle'] for c in cycles] == list(range(39)),
            'All original 39 cycles required in order')
    root = (cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth'])
    for i, c in enumerate(cycles):
        require(c['dpi'] == (1, 1.5, 2)[i % 3] and
                c['liveTransitionDpi'] == (1, 1.5, 2)[(i + 1) % 3], 'Changed DPI schedule')
        t = c['afterCloseTree']
        require((t['rootPid'], t['rootBirth']) == root, 'Changed parent identity')
        ids = [(p['pid'], p['birthFileTime100ns']) for p in t['processes']]
        require(len(ids) == len(set(ids)) and root in ids, 'Duplicate or missing owner')
        for field in ('rssBytes', 'privateBytes'):
            require(all(type(p[field]) is int and p[field] >= 0 for p in t['processes']),
                    'Invalid process bytes')
            require(t[field] == sum(p[field] for p in t['processes']), 'Incoherent process sum')
    groups = []
    for dpi in (1, 1.5, 2):
        rows = [c for c in cycles[9:] if c['liveTransitionDpi'] == dpi]
        require(len(rows) == 10, 'Ten same-DPI measured samples required')
        owners = sorted({(p['pid'], p['birthFileTime100ns'])
                         for c in rows for p in c['afterCloseTree']['processes']})
        for field in ('rssBytes', 'privateBytes'):
            aggregate = series(rows, [c['afterCloseTree'][field] for c in rows])
            processes = []
            for pid, birth in owners:
                values = [next((p[field] for p in c['afterCloseTree']['processes']
                                if (p['pid'], p['birthFileTime100ns']) == (pid, birth)), None)
                          for c in rows]
                processes.append({'pid': pid, 'birth': birth, **series(rows, values)})
            groups.append({'dpi': dpi, 'metric': field, 'aggregate': aggregate,
                           'processes': processes})
    return {'parent': {'pid': root[0], 'birth': root[1]}, 'warmupCyclesRetained': 9,
            'measuredCycles': 30, 'groups': groups}


def decision(windows, source_changes):
    require(len(windows) == 3, 'Three independent parents required')
    require(len({(w['parent']['pid'], w['parent']['birth']) for w in windows}) == 3,
            'Repeated parent identity')
    recurrent = []
    for dpi in (1, 1.5, 2):
        for field in ('rssBytes', 'privateBytes'):
            matches = [next(g for g in w['groups'] if g['dpi'] == dpi and g['metric'] == field)
                       for w in windows]
            if all(g['aggregate']['positiveSlopeAndMedianGrowth'] for g in matches):
                recurrent.append({'dpi': dpi, 'metric': field})
    return {'status': 'INSUFFICIENT_BASIS_FOR_NUMERIC_TOLERANCE',
            'recurrentPositiveAggregateGroups': recurrent,
            'sourceApplicability': 'HISTORICAL_SOURCE_DRIFT' if source_changes else 'RECORDED_SOURCES_MATCH',
            'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False,
            'interpretation': 'Signs describe these observations only. Active drift cannot be adopted as '
            'measurement noise or an allowable slope. Absence of recurrent growth would not establish '
            'bounded retention. RSS and private commit remain distinct; no causal subtraction or leak claim.'}


def main():
    contract = read(CONTRACT)
    hashes = {str(CONTRACT): sha(CONTRACT), str(Path(__file__)): sha(__file__)}
    def bind(path, expected):
        path = (ROOT / path).resolve()
        actual = sha(path)
        require(actual == expected, 'Changed immutable evidence: ' + str(path))
        hashes[str(path)] = actual
        return path
    audit_path = bind(contract['audit'], contract['auditSha256'])
    audit = read(audit_path)
    require(audit['status'] == 'PASS_CURRENT_THREE_SAMPLED_WINDOWS', 'Selected audit failed')
    def evidence(path):
        path = (ROOT / path).resolve()
        require(str(path) in audit['hashes'], 'Unbound evidence: ' + str(path))
        return bind(path, audit['hashes'][str(path)])
    matrix = read(evidence(audit['matrix']))
    require([w['repetition'] for w in matrix['windows']] == [1, 2, 3], 'Missing scheduled repetition')
    evaluator_path = evidence(ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py')
    evidence(ROOT / contract['amendment'])
    spec = importlib.util.spec_from_file_location('original_memory_evaluator', evaluator_path)
    evaluator = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(evaluator)
    windows = []
    for w in matrix['windows']:
        root = Path(w['directory'])
        cycles = read(evidence(root / 'cycles.json'))
        method = read(evidence(root / 'method.json'))
        prior = read(evidence(root / 'resource-audit.json'))
        checked = evaluator.evaluate(cycles, method)
        require(not checked['failures'] and checked['observedResourceAndWorkChecks'] == 'PASS',
                'Original resource/work assertions failed')
        require(checked['trends'] == prior['trends'], 'Original raw trends disagree')
        reviewed = review_cycles(cycles)
        # Independent calculation must agree with the original complete aggregate series.
        for g in reviewed['groups']:
            label = 'treeRssMiB' if g['metric'] == 'rssBytes' else 'treePrivateCommitMiB'
            old = prior['trends'][f"dpi:{g['dpi']}:{label}"]
            for key in ('slopeMiBPerReopen', 'firstThreeMedianMiB', 'lastThreeMedianMiB', 'medianGrowthMiB'):
                require(g['aggregate'][key] == old[key], 'Independent trend disagreement: ' + key)
        windows.append({'repetition': w['repetition'], **reviewed})
    source_changes = []
    source_count = 0
    for raw, recorded in audit['hashes'].items():
        p = Path(raw)
        # Only workspace source inputs: never treat generated artifact drift as source currency.
        if not p.is_relative_to(ROOT) or p.is_relative_to(ROOT / 'artifacts'):
            continue
        source_count += 1
        actual = sha(p) if p.is_file() else None
        if actual != recorded:
            source_changes.append({'path': str(p), 'recordedSha256': recorded, 'currentSha256': actual})
    result = {'identity': contract['identity'], 'evidenceIntegrity': 'PASS_SELECTED_RAW_INPUTS',
              **decision(windows, source_changes), 'windows': windows,
              'sourceInputsCompared': source_count, 'sourceChanges': source_changes,
              'hashes': hashes, 'limits': 'Selected raw cycle inputs independently rechecked; this does '
              'not re-audit all timeline samples, GPU measurements, current product behavior or other hosts.'}
    base = ROOT / 'artifacts/engine-functional/r16-memory-reference-review'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='review-', dir=base)) / 'result.json'
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(out), 'sha256': sha(out), 'status': result['status'],
                      'sourceChanges': len(source_changes), 'recurrentGroups': result['recurrentPositiveAggregateGroups'],
                      'windows': len(windows)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
