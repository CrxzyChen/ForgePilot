"""Fail-closed admission boundary controls against an addressed collector receipt."""
import argparse
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import tempfile

import memory_acceptance_policy as policy

spec=importlib.util.spec_from_file_location('r17_active_memory',Path(__file__).with_name('evaluate-r17-memory-v3.py'))
target=importlib.util.module_from_spec(spec);spec.loader.exec_module(target)


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--receipt',type=Path,required=True);args=parser.parse_args()
    original=json.loads(args.receipt.read_text(encoding='utf-8-sig'))
    prepared=json.loads(Path(original['memoryWindowPreparation']['path']).read_text(encoding='utf-8-sig'))
    base=policy.ROOT/'artifacts/engine-functional/memory-v3-adoption'
    out=Path(tempfile.mkdtemp(prefix='r17-adapter-controls-',dir=base))
    def put(name,value):
        p=out/name;p.write_text(json.dumps(value,indent=2)+'\n',encoding='utf-8');return policy.reference(p)
    cases=[
        ('unknown-collector',lambda r,p:r.update(identity='unknown'),'COLLECTOR_VERSION'),
        ('failed-collection',lambda r,p:r.update(status='FAIL'),'FAILED_COLLECTION'),
        ('changed-source-during-collection',lambda r,p:r.update(changedInputs=['changed.py']),'FAILED_COLLECTION'),
        ('missing-method-freeze',lambda r,p:r.pop('memoryWindowPreparation'),'MISSING_PRECOLLECTION_METHOD'),
        ('unknown-method',lambda r,p:p.update(identity='unknown'),'PREPARATION_VERSION'),
        ('other-entry-preparation',lambda r,p:p.update(mode='bundled' if r['mode']=='source' else 'source'),'PREPARATION_VERSION'),
        ('old-policy-binding',lambda r,p:p.update(memoryAcceptancePolicy=dict(path='old.json',sha256='0'*64)),'ACTIVE_METHOD_BINDING'),
        ('old-window-binding',lambda r,p:p.update(windowMethod=dict(path='old.json',sha256='0'*64)),'ACTIVE_METHOD_BINDING'),
        ('pre-adoption-freeze',lambda r,p:p.update(preparedAtUnixNs=1),'PRE_ADOPTION_PREPARATION'),
        ('boolean-freeze',lambda r,p:p.update(preparedAtUnixNs=True),'PRE_ADOPTION_PREPARATION'),
        ('prepared-source-mismatch',lambda r,p:p.update(sourceHashes={}), 'COLLECTION_SOURCE_BINDING'),
    ]
    checks=[]
    for name,mutate,expected in cases:
        report,preparation=deepcopy(original),deepcopy(prepared);mutate(report,preparation)
        if 'memoryWindowPreparation' in report:report['memoryWindowPreparation']=put(name+'-preparation.json',preparation)
        ref=put(name+'-receipt.json',report);actual=target.evaluate(ref['path'])
        assert actual['status']=='INCOMPLETE_EVIDENCE' and actual['errors']==[expected],(name,actual['errors'])
        assert actual['formalAdmission'] is False and actual['qualification']=='NOT_RUN'
        checks.append(dict(id=name,status='PASS',rejection=expected))
    active=policy.load_active_policy()
    result=dict(identity='r17-memory-v3-adapter-controls/1',status='PASS_CONTROLS_ONLY',controls=checks,failures=[],skips=[],
                sourceReceipt=policy.reference(args.receipt),hashes=dict(active['hashes']),qualification='NOT_RUN',formalAdmission=False)
    for p in [Path(__file__),Path(target.__file__),Path(target.numeric.__file__)]:
        ref=policy.reference(p);result['hashes'][ref['path']]=ref['sha256']
    put('result.json',result)
    print(json.dumps(dict(result=str(out/'result.json'),controls=len(checks),failures=0,skips=0)))


if __name__=='__main__':main()
