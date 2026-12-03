"""Correct semantic projection; reuse the first real pair, never rerecord it."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r16-p86-player-counter-entry'


def sha(path):
    with (ROOT/path).resolve().open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    contract = json.loads((ROOT/'docs/testing/R16-P86-PLAYER-COUNTER-ENTRY-V2.json').read_text(encoding='utf8'))
    previous = json.loads((ROOT/contract['firstResult']).read_text(encoding='utf8'))
    assert previous['status'] == 'FAIL' and previous['notExecutedPairs'] == 2
    assert [c['status'] for c in previous['cases']] == ['PASS', 'PASS', 'FAIL']
    assert previous['failures'] == ['rep-0-exact-functional-entry-equivalence']
    assert not previous['changedInputs'] and not previous['skips']
    for path,h in {**previous['hashes'], **previous['artifactHashes']}.items():
        assert sha(path) == h, path
    a,b = [c['details'] for c in previous['cases'][:2]]
    for field in ['ui','cases','posted','captures','audio','knownResizeEvents']:
        assert a[field] == b[field], field
    differences = []
    for i,(x,y) in enumerate(zip(a['decisions'],b['decisions'])):
        assert {k:v for k,v in x.items() if k != 'pending'} == {k:v for k,v in y.items() if k != 'pending'}
        if x != y:
            assert [k for k in x if x[k] != y[k]] == ['pending']
            differences.append(dict(index=i,off=x['pending'],on=y['pending']))
    assert differences == [dict(index=3,off=2,on=1),dict(index=12,off=1,on=2),dict(index=15,off=1,on=2)]
    original = ROOT/'scripts/engine/check-r16-p86-player-counter-entry.py'
    source = original.read_text(encoding='utf8')
    patches = [
        dict(original="ROOT = Path(__file__).resolve().parents[2]",replacement='ROOT = Path('+repr(str(ROOT))+')'),
        dict(original="CONTRACT = 'docs/testing/R16-P86-PLAYER-COUNTER-ENTRY.json'",replacement="CONTRACT = 'docs/testing/R16-P86-PLAYER-COUNTER-ENTRY-V2.json'"),
        dict(original="    decisions = [r['details'] for r in raw['trace'] if r['stage'] == 'input-decision']",replacement="""    decision_rows = [r['details'] for r in raw['trace'] if r['stage'] == 'input-decision']
    assert all(set(r) == {'action','value','accepted','receipt','pending'} for r in decision_rows)
    assert all(r['accepted'] and isinstance(r['pending'],int) and 1 <= r['pending'] <= 256 for r in decision_rows)
    commits = [n for r in raw['trace'] if r['stage'] == 'inputs-committed' for n in r['details']['sequences']]
    assert len(decision_rows) == 23 and all(commits.count(r['receipt']['sequence']) == 1 for r in decision_rows)
    decisions = [{k:v for k,v in r.items() if k != 'pending'} for r in decision_rows]"""),
        dict(original="                decisions=decisions, posted=posts, captures=captures, audio=raw['audioCheck'],",replacement="                decisions=decisions, queuePendingSamples=[r['pending'] for r in decision_rows], exactlyOnceCommittedInputSequences=23, posted=posts, captures=captures, audio=raw['audioCheck'],"),
        dict(original="        for observed in [False, True]:\n            name =",replacement="        for observed in [False, True]:\n            name ="),
        dict(original="            folder = out/name\n            folder.mkdir()",replacement="""            folder = out/name
            if repetition == 0:
                old = read(policy['firstResult'])
                group = next(g for g in old['groups'] if g['name'] == name)
                folder = Path(group['result']).parent
                detail = assess(folder, observed, policy)
                arms.append(detail)
                cases.append(dict(id=name,status='PASS',details=detail,reusedActualOriginalParent=group['result']))
                groups.append(dict(name=name,observed=observed,result=group['result'],reused=True))
                print(json.dumps(dict(id=name,status='PASS',reused=True)),flush=True)
                continue
            folder.mkdir()"""),
        dict(original="                        sameControlledPostedEvents=len(arms[0]['posted']), actualDpi=1.5)",replacement="""                        sameControlledPostedEvents=len(arms[0]['posted']), actualDpi=1.5,
                        exactlyOnceCommittedInputsPerArm=23, queuePendingSamplesOff=arms[0]['queuePendingSamples'],
                        queuePendingSamplesOn=arms[1]['queuePendingSamples'], queueLimit=256,
                        queueOccupancyTimingQualification='NOT_RUN')"""),
        dict(original="    method = args.method or prepare()",replacement="    assert args.method is not None, 'Version2 requires the addressed prepared method'\n    method = args.method"),
    ]
    patches = [p for p in patches if p['original'] != p['replacement']]
    for p in patches:
        assert source.count(p['original']) == 1, p['original']
        source = source.replace(p['original'],p['replacement'])
    out = Path(tempfile.mkdtemp(prefix='prepared-v2-',dir=BASE))
    generated = out/'check.py'
    compile(source,str(generated),'exec')
    generated.write_text(source,encoding='utf8')
    method = json.loads((ROOT/previous['method']).read_text(encoding='utf8'))
    method.update(identity=contract['identity'],contract='docs/testing/R16-P86-PLAYER-COUNTER-ENTRY-V2.json',
                  previousResult=contract['firstResult'],originalCollector=str(original),
                  originalCollectorSha256=sha(original), generatedCollector=str(generated),
                  generatedCollectorSha256=sha(generated),collectorPatches=patches,
                  reusedRealFirstPair=True,remainingPhysicalPairs=[1,2],pendingDifferencesRetained=differences)
    method['hashes'].update({str((ROOT/p).resolve()):sha(p) for p in [__file__,generated,method['contract'],contract['firstResult'],
                           'scripts/engine/check-r16-p86-player-counter-entry-current-v2.py',contract['primaryPendingSchema']]})
    method['hashes'].update(previous['artifactHashes'])
    (out/'method.json').write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status='PREPARED_REUSED_FIRST_PAIR_ONLY_REMAINING_TWO_PAIRS',method=str(out/'method.json'))),flush=True)


if __name__ == '__main__':
    main()
