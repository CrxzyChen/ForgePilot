"""Same-clock observational bounds; never subtract clocks across processes."""
from pathlib import Path
import hashlib, json, math, statistics, sys

path = Path(sys.argv[1]).resolve()
raw = json.loads(path.read_text(encoding='utf-8-sig'))
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
rows = []
for r in raw['inputs']:
    assert r['accepted']['visible'] and r['accepted'] == r['attempts'][-1]
    polls = r['publicationGate']['polls']
    committed = next(p for p in polls if p['result'].get('sequence', 0) >= r['ack']['inputSequence'])
    ready = r['publicationGate']['readyAt']
    first = committed['observedAt']
    assert r['startedAt'] <= r['ackedAt'] <= first <= ready <= r['accepted']['completedAt']
    row = dict(index=r['index'], inputToAck=r['ackedAt']-r['startedAt'],
        ackToObservedCommit=first-r['ackedAt'], observedCommitToRenderReady=ready-first,
        renderReadyToPixelReceipt=r['accepted']['completedAt']-ready,
        total=r['accepted']['completedAt']-r['startedAt'])
    assert abs(sum(row[k] for k in ['inputToAck','ackToObservedCommit','observedCommitToRenderReady','renderReadyToPixelReceipt'])-row['total']) < 1e-6
    assert abs(row['total']-r['upperBoundMs']) < 1e-6
    rows.append(row)
def stats(values):
    values = sorted(values)
    return dict(mean=statistics.mean(values), p95=values[math.ceil(len(values)*.95)-1], maximum=max(values))
result = dict(identity='n08-runtime-owner-input-boundaries/1', status='OBSERVATIONAL_BOUNDS',
    capture=str(path), captureSha256=hashlib.sha256(path.read_bytes()).hexdigest(),
    analysisSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), samples=len(rows),
    clock='Single capture-process performance.now; no cross-process timestamp subtraction',
    limitation='Commit and render availability are polling observations, not exact publication/GPU completion times. Final span includes capturePage, composed PNG transfer and decode. Marginal p95s are not additive. These are not physical input-to-photon measurements.',
    summary={k:stats([r[k] for r in rows]) for k in rows[0] if k!='index'}, rows=rows)
target=path.parent/'runtime-owner-input-boundaries.json'
target.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(target),summary=result['summary'])))
