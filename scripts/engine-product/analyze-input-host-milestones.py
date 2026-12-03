"""Bind input admission, six host stages and renderer commits without mixing clocks."""
import copy
import hashlib
import json
import math
import pathlib
import sys


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])


def validate(host, raw, pid):
    assert host['identity'] == 'n08-input-host-stages/1'
    assert host['pid'] == pid and host['threadId'] == 0
    assert host['overflow'] == 0 and len(host['rows']) == 720
    assert len(raw['inputs']) == 120
    stages = ['queued', 'request', 'reply', 'committed', 'publishing', 'published']
    grouped = {}
    last = -1
    for stage, time, audit, sequence, tick in host['rows']:
        assert isinstance(time, (float, int)) and math.isfinite(time) and time >= last
        last = time
        grouped.setdefault((audit, sequence), []).append((stage, time, tick))
    assert host['flushedAt'] >= last and len(grouped) == 120
    commits = [[9, e[1], 0, e[2], e[4]] for e in raw['publicationMilestones']['rows'] if e[0] == 1]
    assert len(commits) == 120
    result = []
    for index, row in enumerate(raw['inputs']):
        ack = row['ack']
        rows = grouped[(ack['auditId'], ack['inputSequence'])]
        assert [r[0] for r in rows] == stages
        assert all(r[2] == ack['tick'] for r in rows)
        assert commits[index][3:] == [ack['tick']+1, ack['inputSequence']]
        times = dict((r[0], r[1]) for r in rows)
        result.append(dict(index=index, audit=ack['auditId'], sequence=ack['inputSequence'],
                           tick=ack['tick'], times=times))
    return result


if __name__ == '__main__':
    path = pathlib.Path(sys.argv[1])
    raw = read(path)
    host_path = path.parent/'input-host-stages.json'
    host = read(host_path)
    pid = read(path.parent/'startup.json')['pid']
    assert host == raw['hostInputStages']
    cohort = validate(host, raw, pid)
    negative = []
    mutations = [
        ('missing-stage', lambda h: h['rows'].pop()),
        ('duplicate-stage', lambda h: h['rows'][1].__setitem__(0, 'queued')),
        ('wrong-audit', lambda h: h['rows'][0].__setitem__(2, 'wrong')),
        ('wrong-sequence', lambda h: h['rows'][0].__setitem__(3, 999)),
        ('wrong-tick', lambda h: h['rows'][0].__setitem__(4, 999)),
        ('backwards-clock', lambda h: h['rows'][1].__setitem__(1, 0)),
        ('nonfinite-clock', lambda h: h['rows'][1].__setitem__(1, float('nan'))),
        ('wrong-owner', lambda h: h.__setitem__('pid', -1)),
        ('worker-clock', lambda h: h.__setitem__('threadId', 1)),
        ('overflow', lambda h: h.__setitem__('overflow', 1)),
    ]
    for name, mutation in mutations:
        broken = copy.deepcopy(host)
        mutation(broken)
        try:
            validate(broken, raw, pid)
        except (AssertionError, KeyError):
            negative.append(name)
        else:
            raise AssertionError(name)
    pairs = [('queued', 'request'), ('request', 'reply'), ('reply', 'committed'),
             ('committed', 'publishing'), ('publishing', 'published'), ('queued', 'publishing')]
    summary = {a+'To'+b.title()+'Ms': stats([r['times'][b]-r['times'][a] for r in cohort]) for a,b in pairs}
    files = [pathlib.Path('scripts/engine-product/analyze-input-host-stages.py'), pathlib.Path('docs/development/contracts/N08-INPUT-HOST-MILESTONES.json'), path, host_path, path.parent/'startup.json', pathlib.Path(__file__)]
    record = dict(identity='n08-input-host-stages-analysis/1', status='FULL120_IDENTITY_ORDER_VALIDATED',
                  qualification='NOT_RUN', summary=summary, cohort=cohort, negativeControls=negative,
                  limits='Host durations only. Renderer commit correlation uses audit sequence and Tick, never clock subtraction. Diagnostic capture is not ordinary performance qualification.',
                  hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
    out = path.parent/'input-host-stages-analysis.json'
    assert not out.exists()
    out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(result=str(out), summary=summary, negativeControls=negative)))
