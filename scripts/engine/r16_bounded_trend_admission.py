"""Declared calibration comparison; never grants whole memory qualification."""
import hashlib
import importlib.util
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-BOUNDED-TREND-ADMISSION-v1.json'
spec = importlib.util.spec_from_file_location('memory_reference', Path(__file__).with_name('review-r16-memory-reference.py'))
reference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def require(value, code):
    if not value:
        raise ValueError(code)


def number(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


class Reader:
    def __init__(self, root=ROOT):
        self.root, self.hashes = Path(root), {}

    def bind(self, ref, parse=True):
        require(isinstance(ref, dict) and set(ref) == {'path', 'sha256'}, 'INVALID_REFERENCE')
        p = (self.root / ref['path']).resolve()
        raw = p.read_bytes()
        actual = hashlib.sha256(raw).hexdigest()
        require(actual == ref['sha256'], 'HASH_MISMATCH:' + str(p))
        self.hashes[str(p)] = actual
        return json.loads(raw) if parse else None

    def stable(self):
        return all(hashlib.sha256(Path(p).read_bytes()).hexdigest() == h for p, h in self.hashes.items())


def limits_table(rows):
    require(isinstance(rows, list) and len(rows) == 6, 'LIMIT_COVERAGE')
    table = {}
    for row in rows:
        require(set(row) == {'dpi', 'metric', 'slopeMiBPerReopen', 'medianGrowthMiB'}, 'LIMIT_FIELDS')
        require(type(row['dpi']) in (int, float) and row['dpi'] in (1, 1.5, 2), 'LIMIT_DPI')
        key = (row['dpi'], row['metric'])
        require(row['metric'] in ('rssBytes', 'privateBytes') and key not in table, 'LIMIT_IDENTITY')
        require(all(number(row[k]) for k in ('slopeMiBPerReopen', 'medianGrowthMiB')), 'LIMIT_VALUE')
        table[key] = row
    return table


def evaluate(manifest, reader):
    result = dict(identity='r16-bounded-trend-result/1', status='INVALID_INPUT', comparisons=[],
                  errors=[], qualification='NOT_RUN', formalAdmission=False,
                  scope='DECLARED_CALIBRATION_AND_RAW_TREND_COMPARISON_ONLY',
                  limits='Engineering rationale, actual provenance, resource retirement, sampled peaks and observer equivalence require their own evidence review. Parsing a JUSTIFIED receipt does not independently prove its rationale.')
    try:
        require(manifest.get('identity') == 'r16-bounded-trend-input/1', 'INPUT_VERSION')
        if manifest.get('calibration') is None:
            result['status'] = 'MISSING_CALIBRATION'
            result['errors'].append('INDEPENDENT_NUMERIC_CALIBRATION_UNRESOLVED')
            return result
        calibration = reader.bind(manifest['calibration'])
        require(calibration['identity'] == 'r16-trend-calibration/1', 'CALIBRATION_VERSION')
        context = calibration['context']
        require(set(context) == {'source', 'binary', 'hardware', 'runtime', 'fixture', 'observer', 'capacity'}, 'CONTEXT_COVERAGE')
        for ref in context.values():
            reader.bind(ref, parse=False)
        context_hash = digest(context)
        basis = reader.bind(calibration['basis'])
        require(basis['identity'] == 'memory-retention-engineering-basis/1' and basis['status'] == 'JUSTIFIED', 'BASIS_UNRESOLVED')
        require(basis['contextSha256'] == context_hash and basis['usesQualificationResults'] is False, 'BASIS_DEPENDENCE')
        require(basis['kind'] == 'INDEPENDENT_PLATFORM_AND_OWNER_CAPACITY' and isinstance(basis['rationale'], str) and basis['rationale'].strip(), 'BASIS_KIND')
        bounds, ceilings = limits_table(calibration['limits']), limits_table(basis['ceilings'])
        for key, limit in bounds.items():
            require(all(limit[k] <= ceilings[key][k] for k in ('slopeMiBPerReopen', 'medianGrowthMiB')), 'LIMIT_EXCEEDS_ENGINEERING_BASIS')
        frozen = calibration['frozenAtUnixNs']
        require(type(frozen) is int and frozen > 0, 'FREEZE_TIME')
        reviewed = basis['reviewedAtUnixNs']
        require(type(reviewed) is int and 0 < reviewed <= frozen, 'BASIS_REVIEW_TIME')
        references, qualification = calibration['references'], manifest['qualificationRuns']
        require(len(references) == 6 and len(qualification) == 3, 'RUN_COVERAGE')
        parents, coverage = set(), set()
        for phase, refs in [('reference', references), ('qualification', qualification)]:
            for ref in refs:
                run = reader.bind(ref)
                require(run['identity'] == 'r16-trend-run/1' and run['contextSha256'] == context_hash, 'RUN_CONTEXT')
                role, repetition = run['role'], run['repetition']
                require(type(repetition) is int and repetition in (1, 2, 3), 'RUN_REPETITION')
                require(role in (('active', 'control') if phase == 'reference' else ('qualification',)), 'RUN_ROLE')
                require((role, repetition) not in coverage, 'DUPLICATE_RUN')
                coverage.add((role, repetition))
                start, end = run['startedAtUnixNs'], run['endedAtUnixNs']
                require(type(start) is int and type(end) is int and 0 < start < end, 'RUN_TIME')
                require(end < frozen if phase == 'reference' else frozen < start, 'CALIBRATION_CHRONOLOGY')
                if phase == 'reference':
                    require(end < reviewed, 'BASIS_BEFORE_REFERENCES')
                cycles = reader.bind(run['cycles'])
                for cycle in cycles:
                    require(type(cycle['cycle']) is int and type(cycle['dpi']) in (int, float)
                            and type(cycle['liveTransitionDpi']) in (int, float), 'RAW_CYCLE_IDENTITY')
                    tree = cycle['afterCloseTree']
                    for pid, birth in [(tree['rootPid'], tree['rootBirth']),
                                       *[(p['pid'], p['birthFileTime100ns']) for p in tree['processes']]]:
                        require(type(pid) is int and 0 < pid < 2**32 and isinstance(birth, str)
                                and birth.isascii() and birth.isdecimal() and int(birth) > 0, 'RAW_PROCESS_IDENTITY')
                # Original raw39-cycle identities, coherent sums and estimator remain authoritative.
                window = reference.review_cycles(cycles)
                parent = (window['parent']['pid'], window['parent']['birth'])
                require(parent not in parents, 'REUSED_PARENT')
                parents.add(parent)
                for group in window['groups']:
                    limit = bounds[(group['dpi'], group['metric'])]
                    for owner, series in [('tree', group['aggregate']), *[(f"{p['pid']}:{p['birth']}", p) for p in group['processes']]]:
                        require(series['completeTenPoints'], 'INCOMPLETE_PROCESS_COHORT')
                        excess = [k for k in ('slopeMiBPerReopen', 'medianGrowthMiB') if series[k] > limit[k]]
                        result['comparisons'].append(dict(phase=phase, role=role, repetition=repetition,
                            dpi=group['dpi'], metric=group['metric'], owner=owner,
                            slopeMiBPerReopen=series['slopeMiBPerReopen'], medianGrowthMiB=series['medianGrowthMiB'],
                            limits={k: limit[k] for k in ('slopeMiBPerReopen', 'medianGrowthMiB')}, exceeded=excess))
        require(reader.stable(), 'INPUT_CHANGED_DURING_REVIEW')
        failed = [r for r in result['comparisons'] if r['exceeded']]
        result['status'] = ('CALIBRATION_OUTSIDE_LIMITS' if any(r['phase'] == 'reference' for r in failed)
                            else 'TREND_LIMIT_EXCEEDED' if failed else 'WITHIN_DECLARED_TREND_LIMITS')
        result['contextSha256'] = context_hash
        result['independentParents'] = len(parents)
    except (ValueError, KeyError, TypeError, OSError, OverflowError) as error:
        result['status'] = 'INVALID_INPUT'
        result['errors'].append(str(error))
    finally:
        result['hashes'] = dict(reader.hashes)
    return result


def load_manifest(path):
    path = Path(path).resolve()
    reader = Reader()
    ref = {'path': str(path), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    manifest = reader.bind(ref)
    for p in [Path(__file__), CONTRACT, Path(reference.__file__)]:
        reader.bind({'path': str(p), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}, parse=False)
    return evaluate(manifest, reader)


def attach(result, ref, trend):
    require(trend['identity'] == 'r16-bounded-trend-result/1' and trend['qualification'] == 'NOT_RUN' and trend['formalAdmission'] is False, 'TREND_SCOPE')
    target = {'P85-02': 'P85-02-C4', 'P86-01': 'P86-01-C4', 'P86-02': 'P86-02-C2'}[result['task']]
    matches = [c for c in result['policyCases'] if c['id'] == target]
    require(len(matches) == 1, 'TREND_CASE_TARGET')
    matches[0]['profileRefs'].append(dict(**ref, identity=trend['identity'], scope=trend['scope'], status=trend['status'], qualification='NOT_RUN'))
    result['boundedTrendStatus'] = trend['status']
    # Never erase historical failures/skips or promote original case/whole-task status.
