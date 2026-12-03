"""Review the already collected native lifetimes, without numeric calibration."""
import hashlib
import json
from pathlib import Path
import tempfile
import time

import r16_bounded_trend_admission as v1
import r16_bounded_trend_admission_v2 as v2
import r16_process_lifecycle as lifecycle

ROOT=Path(__file__).resolve().parents[2]
MATRIX=ROOT/'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-v4-rcgbq4k6/result.json'
BASELINE=ROOT/'artifacts/engine-functional/r16-lifecycle-trend/baseline-oeoa8zoe/result.json'


def ref(path):
    path=Path(path).resolve()
    return dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def main():
    reader=v1.Reader();matrix=reader.bind(ref(MATRIX));baseline=reader.bind(ref(BASELINE))
    v1.require(matrix['status']=='COLLECTED_PENDING_INDEPENDENT_REVIEW' and not matrix['failure']
               and not matrix['changedInputs'] and not matrix['notRunArms'],'REFERENCE_MATRIX')
    for path,sha in {**matrix['hashes'],**matrix['artifactHashes']}.items():reader.bind(dict(path=path,sha256=sha),parse=False)
    for path,sha in baseline['hashes'].items():reader.bind(dict(path=path,sha256=sha),parse=False)
    for p in [Path(__file__),Path(v2.__file__),Path(lifecycle.__file__),v2.CONTRACT]:reader.bind(ref(p),parse=False)
    target=Path(tempfile.mkdtemp(prefix='review-',dir=ROOT/'artifacts/engine-functional/r16-lifecycle-trend'))
    context=v1.digest(dict(referenceMatrix=ref(MATRIX),purpose='OFFLINE_LIFECYCLE_REVIEW_ONLY'))
    reviewed=[]
    for row in matrix['windows']:
        directory=Path(row['directory']);cycles_ref=ref(directory/'cycles.json');cycles=reader.bind(cycles_ref)
        original=v1.reference.review_cycles(cycles);cycle_digest=v1.digest(cycles)
        incomplete=[(g,p) for g in original['groups'] for p in g['processes'] if not p['completeTenPoints']]
        proofs=[]
        if incomplete:
            profile=dict(identity='r16-process-lifecycle-evidence/1',contextSha256=context,cycles=cycles_ref,
                         launch=ref(directory/'launch.json'),final=ref(directory/'timeline/final.json'),samples=ref(directory/'timeline/samples.jsonl'))
            path=target/f"lifecycle-{row['repetition']}-{row['arm']}.json";path.write_text(json.dumps(profile,indent=2)+'\n',encoding='utf-8')
            # A review-only context, not a calibration or qualification run.
            run=dict(cycles=cycles_ref,lifecycle=ref(path),startedAtUnixNs=min(int(c['afterCloseTree']['beforeUnixNs']) for c in cycles),
                     endedAtUnixNs=max(int(c['afterCloseTree']['afterUnixNs']) for c in cycles))
            loaded=lifecycle.load(run,cycles,reader,context)
            for group,p in incomplete:
                proof=lifecycle.retirement(loaded,(p['pid'],p['birth']))
                proofs.append(dict(dpi=group['dpi'],metric=group['metric'],samples=p['samples'],missingCycles=p['missingCycles'],
                                   slopeMiBPerReopen=None,medianGrowthMiB=None,retirement=proof))
        v1.require(v1.digest(cycles)==cycle_digest and v1.reference.review_cycles(cycles)==original,'ORIGINAL_TRENDS_CHANGED')
        reviewed.append(dict(repetition=row['repetition'],arm=row['arm'],parent=original['parent'],
                             unchangedAggregateAndCompleteSeriesSha256=v1.digest(original),lifecycleComparisons=proofs))
    v1.require(sum(len(w['lifecycleComparisons']) for w in reviewed)==6,'REAL_BASELINE_COVERAGE')
    v1.require(reader.stable(),'INPUT_CHANGED_DURING_REVIEW')
    result=dict(identity='r16-lifecycle-trend-review/1',status='PASS_LIFECYCLE_METHOD_ONLY',recordedAtUnixNs=time.time_ns(),
                baseline=ref(BASELINE),matrix=ref(MATRIX),reviewOnlyContextSha256=context,windows=reviewed,
                hashes=reader.hashes,numericTolerance=None,qualification='NOT_RUN',formalAdmission=False,
                next='Independent numeric basis remains unresolved; preserve positive drift, device deferrals and full-frame/input qualification gaps.')
    path=target/'result.json';path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8');print(path)


if __name__=='__main__':main()
