"""Synthetic integration controls, not measured product qualification."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import memory_acceptance_policy as policy
import r16_bounded_trend_admission as binding
import r16_memory_v3_adapter as target

spec = importlib.util.spec_from_file_location('lifecycle_fixture', Path(__file__).with_name('check-r16-lifecycle-trend.py'))
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)


def main():
    active = policy.load_active_policy()
    adoption = json.loads(Path(active['policy']['adoption']['path']).read_text(encoding='utf-8'))
    checks, helpers = [], []
    base = policy.ROOT/'artifacts/engine-functional/memory-v3-adoption'
    out = Path(tempfile.mkdtemp(prefix='adapter-controls-', dir=base))

    def check(name, condition):
        if not condition:
            raise AssertionError(name)
        checks.append(dict(id=name, status='PASS'))

    def put(path, value):
        path.write_text(json.dumps(value, indent=2)+'\n', encoding='utf-8')
        return policy.reference(path)

    # Reuse the existing native timeline fixture; retain its finite SCM helper.
    def fixture(repeat, alter=None):
        helper = fixtures.LifecycleControls('test_finite_lifetime_preserves_original_points_and_bytes')
        helper.setUp(); helpers.append(helper)
        f = helper.fixture()
        delta = ((adoption['recordedAtUnixNs'] + repeat*100_000_000_000 - f['start'])//100)*100
        f['start'] += delta; f['end'] += delta
        for tree in [e['sample']['observation'] for e in f['events']] + [c['afterCloseTree'] for c in f['cycles']]:
            tree['beforeUnixNs'] = str(int(tree['beforeUnixNs'])+delta)
            tree['afterUnixNs'] = str(int(tree['afterUnixNs'])+delta)
            tree['rootBirth'] = str(int(tree['rootBirth'])+delta//100)
            for p in tree['processes']:
                p['birthFileTime100ns'] = p['snapshotBirth'] = str(int(p['birthFileTime100ns'])+delta//100)
        f['launch']['birth'] = str(int(f['launch']['birth'])+delta//100)
        for i, c in enumerate(f['cycles']):
            c.update(parent=dict(pid=1000), token=f'fixture-{repeat}-{i}', closeMs=1,
                completedFrames=120, committedTicks=120, firstTick=i*120, lastTick=(i+1)*120,
                frames=[dict(frame=j, dpi=c['dpi'] if j<60 else c['liveTransitionDpi'], captureSha256=f'fixture-{i}-{j}') for j in range(120)],
                audioReady=dict(liveCursors=32, contexts=['fixture'], starts=(i+1)*32, decodes=4,
                                resourceRequests=(i+1)*4, wavHashes=(i+1)*8),
                audioClosed=dict(liveCursors=0, contexts=[], stops=(i+1)*32, starts=(i+1)*32),
                retiredObserver=dict(width=0,height=0), closedFonts=[], afterCloseMain=dict(heapUsed=1,heapTotal=2))
            c['beforeCloseTree'] = deepcopy(c['afterCloseTree'])
            for j, name in enumerate(['game-runtime.exe','ui-runtime-v2.exe']):
                p = deepcopy(c['afterCloseTree']['processes'][0]); p.update(pid=2000+j, name=name)
                c['beforeCloseTree']['processes'].append(p)
                for metric in ('rssBytes','privateBytes'):
                    c['beforeCloseTree'][metric] += p[metric]
        if alter:
            alter(f)
        helper.context = context
        helper.context_hash = binding.digest(context)
        run = helper.bind_fixture(f)
        # Resolve every local fixture reference before exposing it to the adapter.
        proof = json.loads((helper.root/run['lifecycle']['path']).read_text(encoding='utf-8'))
        for key in ('cycles','launch','final','samples'):
            proof[key]['path'] = str(helper.root/proof[key]['path'])
        final = json.loads(Path(proof['final']['path']).read_text(encoding='utf-8'))
        final['hashes'] = {context['source']['path']:context['source']['sha256']}
        final['artifactHashes'] = {str(helper.root/p): h for p,h in final['artifactHashes'].items()}
        proof['final'] = put(helper.root/'final.json', final)
        run.update(identity='r16-memory-v3-run/1', role='qualification', repetition=repeat,
                   contextSha256=helper.context_hash, cycles=proof['cycles'], lifecycle=put(helper.root/'lifecycle.json',proof))
        return run, helper, f

    context = {k: put(out/(k+'.json'), dict(controlledFixture=k)) for k in
               ('source','binary','hardware','runtime','fixture','observer','capacity')}
    method = dict(identity='r16-memory-v3-method/1', memoryAcceptancePolicy=active['reference'],
                  adapterContract=policy.reference(target.CONTRACT), frozenAtUnixNs=adoption['recordedAtUnixNs']+1,
                  context=context, originalMethod=put(out/'original-method.json', dict(identity=target.work.IDENTITY,
                      contractSha256=target.work.digest(target.work.CONTRACT), warmupCycles=9, measuredCycles=30)))
    manifest = dict(identity='r16-memory-v3-input/1', memoryAcceptancePolicy=active['reference'],
                    method=put(out/'method.json', method), runs=[])
    try:
        runs = [fixture(i) for i in (1,2,3)]
        manifest['runs'] = [put(out/f'run-{i}.json', r[0]) for i,r in enumerate(runs)]
        checked = target.evaluate(manifest, binding.Reader(), active)
        put(out/'synthetic-evaluation.json', checked)
        if checked['errors']:
            print(json.dumps(dict(controlErrors=checked['errors'])))
        check('three-independent-native-raw-runs', checked['status']=='PASS_SCOPED_MEMORY_CHECKS'
              and checked['independentParents']==3 and not checked['formalAdmission'] and checked['qualification']=='NOT_RUN')
        check('helper-bytes-and-proof-preserved', all(len(w['lifecycleComparisons'])==2
              and w['numeric']['peaksMiB']['privateCommit']==6 for w in checked['windows']))
        manifest_ref=put(out/'synthetic-input.json',manifest)
        command=subprocess.run([sys.executable,'-X','utf8',str(Path(__file__).with_name('evaluate-r16-memory-v3.py')),
                                '--manifest',manifest_ref['path']],capture_output=True,text=True,encoding='utf-8',check=False)
        check('real-cli-adopted-policy-integration',command.returncode==0 and
              json.loads(command.stdout)['status']=='PASS_SCOPED_MEMORY_CHECKS')
        cli=json.loads(command.stdout)
        put(out/'cli-result-reference.json',policy.reference(cli['result']))
        task = dict(task='P86-02',status='FAIL',failures=['old-failure'],skips=['missing-device'],
                    policyCases=[dict(id='P86-02-C2',status='FAIL',profileRefs=[])])
        target.attach(task, dict(path='synthetic-result.json',sha256='a'*64),checked)
        check('attachment-preserves-original-failures', task['status']=='FAIL' and task['failures']==['old-failure']
              and task['skips']==['missing-device'] and task['policyCases'][0]['status']=='FAIL')

        mutations = [
            ('unknown-version',lambda m,x:m.update(identity='unknown')),
            ('pre-adoption-freeze',lambda m,x:x.update(frozenAtUnixNs=adoption['recordedAtUnixNs'])),
            ('unknown-method',lambda m,x:x.update(identity='unknown')),
            ('policy-mismatch',lambda m,x:m.update(memoryAcceptancePolicy=dict(path='other',sha256='0'*64))),
            ('missing-context',lambda m,x:x['context'].pop('observer')),
            ('missing-repetition',lambda m,x:m['runs'].pop()),
            ('duplicate-repetition',lambda m,x:m['runs'].__setitem__(1,m['runs'][0])),
            ('unknown-adapter-contract',lambda m,x:x.update(adapterContract=dict(path='other',sha256='0'*64))),
        ]
        for name,mutate in mutations:
            m,x=deepcopy(manifest),deepcopy(method);mutate(m,x);m['method']=put(out/(name+'.json'),x)
            result=target.evaluate(m,binding.Reader(),active)
            check(name,result['status']=='INCOMPLETE_EVIDENCE' and bool(result['errors']))

        for name,mutate in [
            ('pre-freeze-run',lambda r:r.update(startedAtUnixNs=method['frozenAtUnixNs'])),
            ('historical-reference-role',lambda r:r.update(role='active')),
            ('missing-native-timeline',lambda r:r.pop('lifecycle')),
            ('boolean-repetition',lambda r:r.update(repetition=True)),
            ('wrong-run-context',lambda r:r.update(contextSha256='f'*64)),
        ]:
            m=deepcopy(manifest);r=deepcopy(runs[0][0]);mutate(r);m['runs'][0]=put(out/(name+'.json'),r)
            result=target.evaluate(m,binding.Reader(),active)
            check(name,result['status']=='INCOMPLETE_EVIDENCE' and bool(result['errors']))

        run, helper, raw = runs[0]
        profile=active['policy']['memoryEnvelopesMiB'][2]
        duplicate=deepcopy(run);duplicate['repetition']=2
        m=deepcopy(manifest);m['runs'][1]=put(out/'duplicate-parent.json',duplicate)
        result=target.evaluate(m,binding.Reader(),active)
        check('reused-parent-with-distinct-repetition',result['errors']==['REUSED_PARENT'])

        def growing(f):
            trees=[e['sample']['observation'] for e in f['events']]+[c['afterCloseTree'] for c in f['cycles']]
            for tree in trees:
                slot=(int(tree['beforeUnixNs'])-f['start'])//target.lifecycle.PERIOD
                delta=int(slot*0.5*1048576)
                tree['processes'][0]['privateBytes']+=delta;tree['privateBytes']+=delta
        grow=fixture(4,growing)[0]
        result=target.evaluate_run(grow,method,binding.Reader(),binding.digest(context),profile)
        check('raw-private-growth-exceeds-adopted-budget',result['status']=='FAIL_SCOPED_MEMORY_CHECKS'
              and any(x['code']=='FAIL_PRIVATE_COMMIT_DRIFT' for x in result['numeric']['failures']))

        def margin(f):
            for tree in [f['events'][43]['sample']['observation'],f['cycles'][14]['afterCloseTree']]:
                delta=1300*1048576-tree['privateBytes']
                tree['processes'][-1]['privateBytes']+=delta;tree['privateBytes']+=delta
        high=fixture(5,margin)[0]
        result=target.evaluate_run(high,method,binding.Reader(),binding.digest(context),profile)
        check('transient-helper-reserve-failure',result['status']=='FAIL_SCOPED_MEMORY_CHECKS'
              and any(x['code']=='FAIL_CAPACITY_MARGIN' for x in result['numeric']['failures']))

        broken=fixture(6,lambda f:f['events'][60].update(slot=61))[0]
        m=deepcopy(manifest);m['runs'][0]=put(out/'missing-slot.json',dict(broken,repetition=1))
        result=target.evaluate(m,binding.Reader(),active)
        check('native-missing-slot-rejected',result['status']=='INCOMPLETE_EVIDENCE' and result['errors']==['LIFECYCLE_SLOT'])

        cycles_path=Path(run['cycles']['path']);original_bytes=cycles_path.read_bytes()
        c=deepcopy(raw['cycles']);c[20]['audioClosed']['liveCursors']=1
        changed=deepcopy(run);changed['cycles']=put(cycles_path,c)
        proof=json.loads(Path(run['lifecycle']['path']).read_text(encoding='utf-8'));proof['cycles']=changed['cycles']
        changed['lifecycle']=put(out/'leaked-resource-lifecycle.json',proof)
        result=target.evaluate_run(changed,method,binding.Reader(),binding.digest(context),profile)
        check('tiny-resource-leak-fails-below-budget', result['status']=='FAIL_SCOPED_MEMORY_CHECKS'
              and result['numeric']['status']=='WITHIN_PROPOSED_NUMERIC_ENVELOPE'
              and any('audio retirement' in x for x in result['observedResourceAndWork']['failures']))
        # Existing addressed input must reject changed bytes, never accept the old digest.
        result=target.evaluate(manifest,binding.Reader(),active)
        check('changed-raw-hash-rejected',result['status']=='INCOMPLETE_EVIDENCE' and 'HASH_MISMATCH' in result['errors'][0])
        cycles_path.write_bytes(original_bytes)
        receipt=dict(identity='r16-memory-v3-adapter-controls/1',status='PASS_CONTROLS_ONLY',controls=checks,
            failures=[],skips=[],qualification='NOT_RUN',formalAdmission=False,memoryAcceptancePolicy=active['reference'],
            fixtureScope='Synthetic native/functional inputs, not real product measurements.',hashes=dict(active['hashes']))
        for p in [Path(__file__),Path(target.__file__),target.CONTRACT,Path(target.numeric.__file__),Path(target.lifecycle.__file__),
                  Path(target.work.__file__),Path(binding.__file__),Path(binding.reference.__file__),Path(fixtures.__file__),fixtures.ORIGINAL_TEST,
                  Path(__file__).with_name('evaluate-r16-memory-v3.py')]:
            ref=policy.reference(p);receipt['hashes'][ref['path']]=ref['sha256']
        put(out/'result.json',receipt)
        print(json.dumps(dict(result=str(out/'result.json'),controls=len(checks),failures=0,skips=0)))
    finally:
        for helper in helpers:helper.doCleanups()


if __name__=='__main__':main()
