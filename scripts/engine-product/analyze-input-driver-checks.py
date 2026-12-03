"""Attribute exact existing getError intervals, without treating them as GPU time."""
import copy
import hashlib
import json
import math
import pathlib
import sys

read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw_path = pathlib.Path(sys.argv[1]).resolve()
raw = read(raw_path)
blocks_path = raw_path.parent / 'input-renderer-blocks-analysis.json'
blocks = read(blocks_path)
stats = lambda a: dict(samples=len(a), totalMs=sum(a), p50=sorted(a)[math.ceil(len(a)*.5)-1], p95=sorted(a)[math.ceil(len(a)*.95)-1], maximum=max(a)) if a else None


def validate(trace):
    assert trace['identity'] == 'n08-input-driver-checks/1' and trace['overflow'] == 0
    rows = trace['rows']
    assert 0 < len(rows) <= 8192 and trace['sequence'] == len(rows)
    assert all(len(e) == 6 and all(isinstance(v, (float, int)) and math.isfinite(v) for v in e) for e in rows)
    assert {e[0] for e in rows} == {1, 2, 3, 4}
    assert all(e[1] <= e[2] and e[3] == e[4] == 0 and e[5] == index+1 for index, e in enumerate(rows))
    assert all(a[2] <= b[1] for a, b in zip(rows, rows[1:]))
    return rows


rows = validate(raw['driverChecks'])
negative = []
for name, corrupt in [
    ('missing-role', lambda x: x.__setitem__('rows', [r for r in x['rows'] if r[0] != 1])),
    ('duplicate-sequence', lambda x: x['rows'][1].__setitem__(5, 1)),
    ('reversed-interval', lambda x: x['rows'][0].__setitem__(2, x['rows'][0][1]-1)),
    ('overlap', lambda x: x['rows'][1].__setitem__(1, x['rows'][0][1]-1)),
    ('unknown-role', lambda x: x['rows'][0].__setitem__(0, 5)),
    ('nonfinite', lambda x: x['rows'][0].__setitem__(1, float('nan'))),
    ('overflow', lambda x: x.__setitem__('overflow', 1)),
    ('gl-error', lambda x: x['rows'][0].__setitem__(3, 1280)),
    ('thrown-call', lambda x: x['rows'][0].__setitem__(4, 1)),
]:
    broken = copy.deepcopy(raw['driverChecks'])
    corrupt(broken)
    try:
        validate(broken)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
spans, active = [], None
for e in raw['presentationInputTrace']['rows']:
    if e[0] in [5, 7, 22]:
        assert active is None
        active = e
    elif e[0] in [6, 8, 23]:
        assert active is not None and e[0] == active[0]+1
        spans.append(dict(kind={5:'draw', 7:'preparation', 22:'receiver'}[active[0]], start=active[1], end=e[1]))
        active = None
assert active is None
attributed = []
for e in rows:
    enclosing = [s for s in spans if s['start'] <= e[1] and e[2] <= s['end']]
    assert len(enclosing) <= 1
    attributed.append(dict(role=e[0], start=e[1], end=e[2], durationMs=e[2]-e[1], callback=enclosing[0]['kind'] if enclosing else 'unattributed'))


def overlap(start, end):
    return sum(max(0, min(end, e[2])-max(start, e[1])) for e in rows)


cohort = []
for c, t in zip(blocks['cohort'], raw['inputRendererTimes']):
    commit = next(e[1] for e in raw['presentationInputTrace']['rows'] if e[0] == 9 and e[4] == c['inputSequence'])
    pub = next(e[1] for e in raw['presentationInputTrace']['rows'] if e[0] == 14 and e[1] >= commit and e[3] >= c['commitTick'])
    cohort.append(dict(index=c['index'], upperBoundMs=c['upperBoundMs'], beforeCommitDriverMs=overlap(t['started'], commit), afterCommitDriverMs=overlap(commit, pub), commitToPublicationMs=pub-commit))
summary = dict(byRole={str(role): stats([e['durationMs'] for e in attributed if e['role'] == role]) for role in [1,2,3,4]}, byCallback={kind:stats([e['durationMs'] for e in attributed if e['callback'] == kind]) for kind in ['draw','preparation','receiver','unattributed']}, inputPhases={key:stats([e[key] for e in cohort]) for key in ['beforeCommitDriverMs','afterCommitDriverMs','commitToPublicationMs']})
assert blocks['status'] == 'FULL120_OBSERVED_WORK_PARTITIONED' and len(cohort) == 120
hashes = {str(p):sha(p) for p in [raw_path,blocks_path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-INPUT-DRIVER-CHECKS.json').resolve()]}
report = dict(identity='n08-input-driver-checks-analysis/1',status='ALL_EXISTING_CHECK_ROLES_MEASURED',qualification='NOT_RUN',summary=summary,calls=attributed,cohort=cohort,negativeControls=negative,hashes=hashes,limitations=['Native call wall intervals include execution,driver service and possible thread scheduling; they are not measured GPU execution time.','Separate quantiles cannot be added. Instrumented120-input budget remains FAIL; no performance qualification.'])
out = raw_path.parent / 'input-driver-checks-analysis.json'
assert not out.exists()
out.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(out),summary=summary,negativeControls=negative)))
