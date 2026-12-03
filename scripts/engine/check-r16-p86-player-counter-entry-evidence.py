"""Independent raw/source audit of the new complete controlled input pairs."""
import copy
import hashlib
import json
from pathlib import Path
import runpy
import sys
import tempfile
import traceback
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r16-p86-player-counter-entry'


def sha(path):
    with (ROOT/path).resolve().open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads((ROOT/path).read_text(encoding='utf8'))


def main():
    collection = (ROOT/sys.argv[1]).resolve()
    report = read(collection)
    method = read(report['method'])
    contract = read(method['contract'])
    assert report['identity'] == 'r16-p86-player-counter-entry/2'
    assert report['status'] == 'PASS' and report['notExecutedPairs'] == 0
    assert not report['failures'] and not report['skips'] and not report['changedInputs']
    assert report['formalCaseAdmission'] is False and report['qualification'] == 'NOT_RUN'
    bindings = {**report['hashes'], **report['artifactHashes'], str(collection):sha(collection),
                str(Path(__file__).resolve()):sha(__file__)}
    for path,h in bindings.items():
        assert sha(path) == h, path
    generated = Path(method['generatedCollector']).read_text(encoding='utf8')
    restored = generated
    for p in reversed(method['collectorPatches']):
        assert restored.count(p['replacement']) == 1
        restored = restored.replace(p['replacement'],p['original'])
    assert restored == Path(method['originalCollector']).read_text(encoding='utf8')
    helper = Path(method['generated']).read_text(encoding='utf8')
    assert helper.count(method['replacement']) == 1
    assert helper.replace(method['replacement'],method['anchor']) == Path(method['original']).read_text(encoding='utf8')
    previous = read(method['previousResult'])
    assert previous['status'] == 'FAIL' and [c['status'] for c in previous['cases']] == ['PASS','PASS','FAIL']
    assert previous['notExecutedPairs'] == 2 and 'OBSERVATION_ENTRY_DIFFERS:decisions' in previous['cases'][2]['error']
    module = runpy.run_path(method['generatedCollector'])
    assess = module['assess']
    out = Path(tempfile.mkdtemp(prefix='audit-',dir=BASE))
    cases = []
    def case(name,fn):
        try:
            item = dict(id=name,status='PASS',details=fn())
        except Exception:
            item = dict(id=name,status='FAIL',error=traceback.format_exc())
        cases.append(item)
    def raw_pairs():
        identities = set()
        pairs, rows = [], []
        for repetition in range(3):
            arms = []
            for observed in [False,True]:
                name = 'rep-'+str(repetition)+'-'+('on' if observed else 'off')
                group = next(g for g in report['groups'] if g['name'] == name)
                folder = Path(group['result']).parent
                process = read(folder/'process.json')
                assert process['exit'] == 0
                assert process['uiObservation'] == ('1' if observed else None)
                assert process['command'][3:] == [method['generated'],method['binary'],method['package'],str(folder)]
                detail = assess(folder,observed,contract)
                identity = tuple(detail['identity'])
                assert identity not in identities
                identities.add(identity)
                assert detail['originalCases'] == 30 and detail['acceptedInputs'] == 30
                assert len(detail['posted']) == 64 and len(detail['decisions']) == 23
                assert detail['exactlyOnceCommittedInputSequences'] == 23
                assert detail['knownResizeEvents'] == [dict(logical=[1200,680],physical=[1800,1020],dpi=1.5),dict(logical=[1280,720],physical=[1920,1080],dpi=1.5)]
                assert group.get('reused',False) == (repetition == 0)
                arms.append(detail)
                rows.append(dict(name=name,identity=identity,originalCases=30,acceptedUiInputs=30,
                                 decisionsCommittedExactlyOnce=23,queuePendingMax=max(detail['queuePendingSamples']),hooksRetired=5))
            for field in ['ui','cases','decisions','posted','captures','audio','knownResizeEvents']:
                assert arms[0][field] == arms[1][field], field
            pairs.append(dict(repetition=repetition,uiFields=len(arms[0]['ui']),rgbImages=3,
                              semanticDecisionMatches=23,samePostedEvents=64,pendingOccupancySeparate=True))
        assert len(identities) == 6
        return dict(parents=6,originalAssertions=180,committedDecisionEvents=138,uiAcceptedInputs=180,
                    pairedRgbImages=9,audioCursorPairs=192,hooksRetired=30,physicalParentsReused=2,
                    physicalParentsNew=4,pairs=pairs,rows=rows,physicalEndpointSignal='NOT_RUN')
    case('exact-collector-helper-source-and-immutable-first-failure',lambda:dict(exactReverse=True,originalThirtyCasesRetained=True,
        oldFullPendingEqualityStatus='FAIL',oldUninterruptedFocusGeometryFailureStatus='UNEXPLAINED',productBinaryChanged=False))
    case('all-six-ordinary-windows-original-input-SDK-images-and-retirement',raw_pairs)
    def controls():
        group = next(g for g in report['groups'] if g['name'] == 'rep-0-on')
        folder = Path(group['result']).parent
        original_read = assess.__globals__['read']
        raw, events = read(folder/'result.json'),read(folder/'os-events.json')
        rejected = []
        def reject(name,mutate):
            r,e = copy.deepcopy(raw),copy.deepcopy(events)
            mutate(r,e)
            def detached(path):
                if Path(path) == folder/'result.json':
                    return r
                if Path(path) == folder/'os-events.json':
                    return e
                return original_read(path)
            with patch.dict(assess.__globals__,dict(read=detached)):
                try:
                    assess(folder,True,contract)
                except (AssertionError,KeyError):
                    rejected.append(dict(id=name,status='PASS'))
                    return
            raise AssertionError('Invalid raw observation admitted: '+name)
        def decision(r):
            return next(v for v in r['trace'] if v['stage'] == 'input-decision')['details']
        def commit(r):
            sequence = decision(r)['receipt']['sequence']
            return next(v for v in r['trace'] if v['stage'] == 'inputs-committed' and sequence in v['details']['sequences'])['details']['sequences']
        reject('missing-original-focus-loss-case',lambda r,e:r['cases'].pop(16))
        reject('original-case-substitution',lambda r,e:r['cases'][0].update(id='substitute'))
        reject('mandatory-skip',lambda r,e:r['cases'][1].update(status='SKIP'))
        reject('counter-on-without-layout-work',lambda r,e:r['close']['close']['nativeUiRetirement']['before'].update(work=None))
        reject('counter-on-without-glyph-work',lambda r,e:r['close']['close']['nativeUiRetirement']['before'].update(glyphWork=None))
        reject('nonzero-closed-glyph-cache',lambda r,e:r['close']['close']['nativeUiRetirement']['after']['glyphResidency'].update(entries=1))
        reject('false-source-identity',lambda r,e:r['close']['close']['nativeUiRetirement']['before'].update(sourceSha256='0'*64))
        reject('pending-over-original-256limit',lambda r,e:decision(r).update(pending=257))
        reject('zero-pending-for-accepted-input',lambda r,e:decision(r).update(pending=0))
        reject('negative-pending',lambda r,e:decision(r).update(pending=-1))
        reject('missing-authoritative-commit',lambda r,e:commit(r).remove(decision(r)['receipt']['sequence']))
        reject('duplicated-authoritative-commit',lambda r,e:commit(r).append(decision(r)['receipt']['sequence']))
        reject('missing-real-source-retirement',lambda r,e:r['audioCheck'].update(terminalStops=31))
        reject('observer-hook-not-retired',lambda r,e:e.update(hooksRemoved=4))
        reject('observer-truncation',lambda r,e:e.update(truncated=True))
        reject('false-monitor-scale',lambda r,e:r.update(dpi=1))
        positive = copy.deepcopy(raw)
        for row in positive['trace']:
            if row['stage'] == 'input-decision':
                row['details']['pending'] = 2
        with patch.dict(assess.__globals__,dict(read=lambda path:positive if Path(path) == folder/'result.json' else original_read(path))):
            p = assess(folder,True,contract)
        assert p['decisions'] == assess(folder,True,contract)['decisions']
        return dict(rejected=len(rejected),cases=rejected,positiveChangedOnlyPendingStillSameAuthoritativeDecisions=True,
                    rawRecordingsChanged=False)
    case('raw-input-counter-source-close-and-observer-rejection-controls',controls)
    changed = [p for p,h in bindings.items() if sha(p) != h]
    result = dict(identity='r16-p86-player-counter-entry-evidence/1',status='PASS' if not changed and all(c['status'] == 'PASS' for c in cases) else 'FAIL',
                  collection=str(collection),cases=cases,failures=[c['id'] for c in cases if c['status'] != 'PASS'],
                  hashes=bindings,changedInputs=changed,skips=[],historicalCause='UNEXPLAINED',
                  fullPerformanceQualification='NOT_RUN',formalCaseAdmission=False,qualification='NOT_RUN')
    path = out/'result.json'
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=result['status'],path=str(path),cases=[c['status'] for c in cases],bindings=len(bindings))),flush=True)
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
