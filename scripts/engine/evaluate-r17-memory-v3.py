"""Addressed control windows from the original collector, without workload reruns."""
import argparse
import json
from pathlib import Path
import tempfile

import memory_acceptance_policy as policy
import r16_bounded_trend_admission as binding
import r17_memory_v3 as numeric


def evaluate(receipt_path):
    active=policy.load_active_policy();reader=binding.Reader()
    for path,sha in active['hashes'].items():reader.bind(dict(path=path,sha256=sha),parse=False)
    for path in [Path(__file__),Path(numeric.__file__),policy.ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json']:
        reader.bind(policy.reference(path),parse=False)
    result=dict(identity='r17-memory-v3-result/1',originalCase='P89-02-C2',status='INCOMPLETE_EVIDENCE',memoryAcceptancePolicy=active['reference'],
                cells=[],errors=[],qualification='NOT_RUN',formalAdmission=False,
                remaining=['Full current source/binary/hardware closure and observer equivalence',
                           'Original functional/resource/work/capacity acceptance and other host scopes',
                           'Other entry,preset,operation-class and performance obligations'])
    require=binding.require
    try:
        ref=policy.reference(receipt_path);report=reader.bind(ref);result['receipt']=ref
        require(report['identity']=='r17-control-memory-baseline/1' and report['mode'] in ('source','bundled'), 'COLLECTOR_VERSION')
        require(report['status']=='RECORDED' and report['changedInputs']==[], 'FAILED_COLLECTION')
        require(report.get('memoryWindowPreparation') is not None,'MISSING_PRECOLLECTION_METHOD')
        prepared=reader.bind(report['memoryWindowPreparation'])
        require(prepared['identity']=='r17-memory-v3-preparation/1' and prepared['mode']==report['mode'],'PREPARATION_VERSION')
        require(prepared['memoryAcceptancePolicy']==active['reference'] and
                prepared['windowMethod']==policy.reference(policy.ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json'),'ACTIVE_METHOD_BINDING')
        adoption=reader.bind(active['policy']['adoption'])
        require(type(prepared['preparedAtUnixNs']) is int and prepared['preparedAtUnixNs']>adoption['recordedAtUnixNs'],'PRE_ADOPTION_PREPARATION')
        require(prepared['sourceHashes']==report['hashes'],'COLLECTION_SOURCE_BINDING')
        for path,sha in prepared['sourceHashes'].items():reader.bind(dict(path=path,sha256=sha),parse=False)
        base=Path(ref['path']).parent
        def lines(name):
            path=base/name
            reader.bind(dict(path=str(path),sha256=report['artifactHashes'][str(path)]),parse=False)
            return [json.loads(line) for line in path.read_text(encoding='utf-8-sig').splitlines()]
        events=lines('memory-window-events.jsonl');samples=lines('samples.jsonl')
        launches=[e for e in lines('process-events.jsonl') if e['kind']=='mcp-spawn']
        require(events and events[0]['beforeUnixMs']*1_000_000>prepared['preparedAtUnixNs'],'PRE_FREEZE_MEASUREMENT')
        require(len(launches)==len(report['controls'])==3,'CONTROL_LAUNCH_COVERAGE')
        profile=next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope']=='R17 control process only')
        presets=set()
        for control in report['controls']:
            event=control['launch'];args=event['args']
            require(len(args)>=2 and args[-2]=='--project' and event['pid']==control['pid'],'CONTROL_LAUNCH_IDENTITY')
            root=Path(args[-1]);preset=root.parent.name
            require(root.name=='mcp' and preset in ('2d','3d','mixed') and preset not in presets,'CONTROL_PRESET')
            presets.add(preset)
            matches=[e for e in launches if e['pid']==control['pid']]
            require(len(matches)==1 and all(matches[0][k]==event[k] for k in matches[0]),'CONTROL_LAUNCH_BINDING')
            born_ns=(int(control['birth'])-116444736000000000)*100
            require((event['beforeUnixMs']-1)*1_000_000<=born_ns<=(event['afterUnixMs']+1)*1_000_000,'CONTROL_BIRTH_BINDING')
            manifest=dict(identity='r17-memory-v3-numeric-input/1',mode=report['mode'],preset=preset,
                          control=dict(pid=control['pid'],birth=control['birth']))
            result['cells'].append(numeric.evaluate(manifest,events,samples,profile))
        require(reader.stable(),'INPUT_CHANGED')
        states=[c['status'] for c in result['cells']]
        result['status']=('FAIL_CONTROL_NUMERIC_ENVELOPE' if 'FAIL_CONTROL_NUMERIC_ENVELOPE' in states else
                          'INCOMPLETE_EVIDENCE' if 'INCOMPLETE_EVIDENCE' in states else 'WITHIN_CONTROL_NUMERIC_ENVELOPE')
    except (ValueError,KeyError,TypeError,OSError,OverflowError,IndexError) as error:
        result['errors'].append(str(error))
    result['hashes']=reader.hashes
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--receipt',type=Path,required=True);args=parser.parse_args()
    result=evaluate(args.receipt)
    out=Path(tempfile.mkdtemp(prefix='r17-evaluation-',dir=policy.ROOT/'artifacts/engine-functional/memory-v3-adoption'))/'result.json'
    out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(result=str(out),status=result['status'],errors=result['errors'],cells=[dict(preset=c.get('preset'),status=c['status'],errors=c['errors']) for c in result['cells']])))
    return 0 if result['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE' else 1


if __name__=='__main__':raise SystemExit(main())
