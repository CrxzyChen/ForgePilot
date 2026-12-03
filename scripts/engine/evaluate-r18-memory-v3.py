"""Source-bound active-policy adapter for R18 native collection and original actor."""
import argparse
import json
from pathlib import Path
import tempfile
import memory_acceptance_policy as policy
from r16_bounded_trend_admission import Reader
import r18_memory_v3 as native


def evaluate(receipt_path, actor_path):
    active = policy.load_active_policy();reader = Reader();require = policy.require
    result = dict(identity='r18-memory-v3-result/1',status='INCOMPLETE_EVIDENCE',errors=[],
                  memoryAcceptancePolicy=active['reference'], originalCases=['P91-01-C3','P91-02-C3'],
                  qualification='NOT_RUN',formalAdmission=False,
                  remaining=['Independent R18 observer equivalence and hardware/runtime applicability',
                             'All original resource capacity, finite-helper lifecycle and performance obligations',
                             'Every required host/preset/repetition, complete lifetime capture and method-case admission'])
    try:
        for p,h in active['hashes'].items():reader.bind(dict(path=p,sha256=h),False)
        for p in [Path(__file__),Path(native.__file__),policy.ROOT/'scripts/engine/memory_long_window_v3.py']:
            reader.bind(policy.reference(p),False)
        result['receipt'] = policy.reference(receipt_path);receipt = reader.bind(result['receipt'])
        contract = reader.bind(receipt['method'])
        require(receipt['method'] == policy.reference('docs/testing/R18-MEMORY-v3-CONTINUOUS-v2.json'),'CURRENT_METHOD')
        adoption = reader.bind(active['policy']['adoption'])
        require(receipt['preparedAtUnixMs']*1_000_000 > contract['frozenAtUnixNs'] > adoption['recordedAtUnixNs'], 'FREEZE_CHRONOLOGY')
        for p,h in receipt['hashes'].items():reader.bind(dict(path=p,sha256=h),False)
        final = reader.bind(receipt['native'])
        for p,h in {**final['hashes'],**final['artifactHashes']}.items():reader.bind(dict(path=p,sha256=h),False)
        require(final['identity']=='r18-owned-memory-timeline/1' and final['status']=='PASS'
                and final['changedInputs']==[] and final['coverage']=='COMPLETE_SAMPLED_WINDOW','NATIVE_COLLECTION_FAILED')
        writer = final['writer']
        require(writer['sealed'] and writer['failure'] is None and writer['pendingRecords']==writer['pendingBytes']==0
                and writer['acceptedRecords']==writer['writtenRecords'] and writer['acceptedBytes']==writer['writtenBytes'],
                'WRITER_NOT_SEALED')
        retired = reader.bind(receipt['retiredOwnerIdentities'])
        expected = [dict(pid=p['pid'],birth=p['birth']) for p in final['processes']]
        require(retired == expected and receipt['retirement']['status']=='OBSERVED_OWNERS_RETIRED'
                and receipt['retirement']['checked']==len(expected) and receipt['retirement']['alive']==[]
                and receipt['retirement']['elapsedMs']<=15000,'OBSERVED_OWNER_RETIREMENT')
        actor_ref=policy.reference(actor_path);actor=reader.bind(actor_ref);result['actor']=actor_ref
        require(actor['version']=='engine-functional-evidence/1' and actor['round']=='R18'
                and actor['status']=='PASS' and actor['failures']==actor['skips']==actor['changedInputs']==[], 'ORIGINAL_ACTOR_FAILED')
        require(actor['cases'] and all(c['status']=='PASS' for c in actor['cases']), 'ORIGINAL_ACTOR_CASE_COVERAGE')
        task = ('P91-01-long-run-action-preflight' if receipt['preflight'] else 'P91-01-workbench-long-run') if receipt['host']=='Studio' else (
            'P91-01-player-long-run-action-preflight' if receipt['preflight'] else 'P91-01-player-long-run')
        require(actor['task']==task, 'ORIGINAL_ACTOR_TASK')
        selected=[c for c in actor['cases'] if c['id']==receipt['preset']]
        require(len(selected)==1, 'ORIGINAL_PRESET_COVERAGE')
        details=selected[0]['details']
        require(details['preflightOnly']==receipt['preflight'] and details['normalExit'] is True
                and details['events']==[dict(kind=e['kind'],status=e['status']) for e in receipt['events']], 'ACTOR_WINDOW_BINDING')
        if not receipt['preflight']:
            require(details['requiredElapsedMs' if receipt['host']=='Studio' else 'requiredMs']==3600000,
                    'ORIGINAL_REQUIRED_DURATION')
        require(actor['artifactHashes'].get(str(Path(receipt_path).resolve()))==result['receipt']['sha256'], 'UNBOUND_ACTOR_RECEIPT')
        for p,h in actor['hashes'].items():reader.bind(dict(path=p,sha256=h),False)
        samples_path=Path(receipt['native']['path']).parent/'samples.jsonl'
        require(str(samples_path) in final['artifactHashes'],'UNSEALED_RAW_SAMPLES')
        samples=[json.loads(line) for line in samples_path.read_text(encoding='utf8').splitlines()]
        require(len(samples)==writer['writtenRecords'],'WRITER_RECORD_COUNT')
        profile=next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope']==native.SCOPES[receipt['host']])
        result['numeric']=native.evaluate(receipt,samples,contract,profile)
        result['status']=result['numeric']['status'];result['errors'].extend(result['numeric']['errors'])
        require(reader.stable(),'INPUT_CHANGED')
    except (ValueError,KeyError,TypeError,OSError,OverflowError) as error:
        result['status']='INCOMPLETE_EVIDENCE';result['errors'].append(str(error))
    result['hashes']=reader.hashes
    return result


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--receipt',required=True,type=Path)
    parser.add_argument('--actor',required=True,type=Path);args=parser.parse_args()
    result=evaluate(args.receipt,args.actor)
    out=Path(tempfile.mkdtemp(prefix='r18-evaluation-',dir=policy.ROOT/'artifacts/engine-functional/memory-v3-adoption'))/'result.json'
    out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(result=str(out),status=result['status'],errors=result['errors'])))
    raise SystemExit(int(result['status']!='WITHIN_NATIVE_NUMERIC_ENVELOPE'))
