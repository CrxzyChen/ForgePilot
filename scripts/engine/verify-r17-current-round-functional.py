"""Execute the original twenty functional criteria against selected current evidence.

No historical product-source mismatch is waived. Frozen failure-baseline documents
remain historical; their original assertions use a separately current twenty-check
headless receipt. Whole performance and formal dependency admission stay separate.
"""
import ast
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r17-current-authoring-closeout'
bindings, gates, gate_refs, controls, provenance = {}, {}, {}, [], []
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def bind(p, expected=None):
    p = str((ROOT/p).resolve())
    if p not in bindings: bindings[p] = sha(p)
    assert expected is None or bindings[p] == expected, p
    return p
def ref(p): return dict(path=bind(p), sha256=bindings[bind(p)])
def bound(r): return read(bind(r['path'], r['sha256']))
def save(p, v): Path(p).write_text(json.dumps(v, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
def module(name, p):
    spec = importlib.util.spec_from_file_location(name, bind(p))
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result
def maps(value):
    for field in ['hashes', 'artifactHashes', 'bindings']:
        for p, h in value.get(field, {}).items(): bind(p, h)
def gate(name, p, count):
    value = read(bind(p))
    assert value['status'] == 'PASS' and value['qualification'] == 'NOT_RUN'
    assert len(value['cases']) == len({c['id'] for c in value['cases']}) == count
    assert all(c['status'] == 'PASS' for c in value['cases'])
    assert value['failures'] == value['skips'] == value['changedInputs'] == []
    maps(value); gates[name] = value; gate_refs[name] = ref(p)
    return value
def manifest(p):
    m = read(bind(p)); provenance.append(ref(p)); maps(m)
    for row in m['derived']:
        source = Path(bind(row['original'], row['originalSha256'])).read_text(encoding='utf8')
        for change in row['edits']:
            assert source.count(change['before']) == change['count']
            source = source.replace(change['before'], change['after'])
        for change in row['imports']:
            assert source.count(change['before']) == 1
            source = source.replace(change['before'], change['after'])
        assert source == Path(bind(row['path'], row['sha256'])).read_text(encoding='utf8')
    for actor in m['actors']:
        receipt = read(bind(Path(p).parent/(actor['name']+'-execution.json')))
        assert receipt['code'] == 0 and receipt['signal'] is None
        assert all(receipt[k] == actor[k] for k in ['args', 'computeDirectory'])
        assert receipt['actor'] == actor['path']; bind(receipt['actor'], receipt['actorSha256'])
        log = Path(bind(receipt['log'], receipt['logSha256'])).read_text(encoding='utf8')
        matches = re.findall(r'^PASS [^\n]+; (D:\\game-creator\\artifacts\\engine-functional\\R17\\[^\r\n]+)', log, re.M)
        assert len(matches) == 1, actor['name']
        gate(actor['name'], Path(matches[0])/'result.json', actor['expectedCases'])
    return m
def rejected(name, check):
    try: check()
    except AssertionError: controls.append(dict(id=name, corruptEvidenceRejected=True))
    else: raise AssertionError('Accepted corrupt evidence: '+name)
def lift(mod, names, environment):
    tree = ast.parse(Path(mod.__file__).read_text(encoding='utf8'))
    main = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'main')
    nodes = [n for n in main.body if isinstance(n, ast.FunctionDef) and n.name in names]
    assert len(nodes) == len(names)
    env = dict(vars(mod), **environment)
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(mod.__file__), 'exec'), env)
    return env

def main():
    assert len(sys.argv) == 3, 'Pass authoring boundary manifest and current contract record'
    out = Path(tempfile.mkdtemp(prefix='round-verified-', dir=BASE))
    bind(__file__)
    recent = manifest(BASE/'prepared-qUXDfN/manifest.json')
    boundaries = manifest(Path(sys.argv[1]).resolve())
    original_profile = read(bind(boundaries['originalProfile']))
    current_profile = read(bind(boundaries['profilePath']))
    assert current_profile == dict(original_profile, preparedDelivery=boundaries['mcpPath'])
    assert read(recent['fixturePath']) == dict(read(recent['originalFixture']), appRoot=read(recent['desktopPath'])['applicationRoot'])
    assert read(recent['discoveryProfile']) == dict(read(recent['originalDiscovery']), preparedDelivery=recent['mcpPath'])
    manifest(ROOT/'artifacts/engine-functional/r17-current-diagnostic-delivery/prepared-P66hw0/manifest.json')
    manifest(ROOT/'artifacts/engine-functional/r17-current-diagnostic-delivery/tail-kO6xUD/manifest.json')
    diagnostic_receipt = read(bind(ROOT/'artifacts/engine-functional/r17-current-diagnostic-delivery/verified-he4ulv48/record.json'))
    assert diagnostic_receipt['summary']['gateCases'] == 51 and len(diagnostic_receipt['corruptionControls']) == 4
    maps(diagnostic_receipt)
    candidate_path = ROOT/'artifacts/engine-functional/r17-current-candidate-functional/verified-smkgsmuq/record.json'
    candidate = read(bind(candidate_path)); maps(candidate)
    assert candidate['status'] == 'PASS_AFFECTED_HOST_AND_REVISION_FUNCTIONAL_SCOPE'
    assert len(candidate['corruptionControls']) == 12 and all(c['rejected'] for c in candidate['corruptionControls'])
    gate('hosts', candidate['host']['path'], 3); gate('runtime', candidate['revision']['path'], 6)
    discovery_path = ROOT/'artifacts/engine-functional/r17-discovery-revision/record-8h28_d29/record.json'
    discovery = read(bind(discovery_path)); maps(discovery)
    assert discovery['status'] == 'SCOPED_DISCOVERY_AND_EXECUTION_REVISION_VERIFIED'
    assert (discovery['discoveryCases'], discovery['completeDescriptorResults'], discovery['completeWireReplies']) == (9, 36, 24)
    selection = read(bind(BASE/'discovery-review-3fkq13bv/selection.json'))
    method = bound(selection['method']); execution = bound(selection['execution'])
    assert execution['exitCode'] == 0
    maps(method)
    source = Path(bind(method['original']['path'], method['original']['sha256'])).read_text(encoding='utf8')
    for before, after in method['replacements'].items():
        assert source.count(before) == 1; source = source.replace(before, after)
    assert source == Path(bind(method['actor']['path'], method['actor']['sha256'])).read_text(encoding='utf8')
    for key in ['stdout', 'stderr']: bind(execution[key]['path'], execution[key]['sha256'])
    contract_path = Path(sys.argv[2]).resolve(); contract_record = read(bind(contract_path))
    assert contract_record['status'] == 'CURRENT_CONTRACT_AND_TEMPLATE_SCOPE_VERIFIED'
    assert contract_record['exitCode'] == 0 and contract_record['signal'] is None and contract_record['error'] is None
    assert len(contract_record['negativeControls']) == 8 and all(c['status'] == 'PASS' and c['expectedRejection'] for c in contract_record['negativeControls'])
    contract_gate = bound(contract_record['raw']); maps(contract_gate)
    assert [(c['id'], c['status']) for c in contract_gate['cases']] == [(f'P87-01-C{i}', 'PASS') for i in range(1,5)]
    assert contract_gate['failures'] == contract_gate['skips'] == contract_gate['changedInputs'] == []
    aliases = dict(desktop='gui', sourceAdmission='admission', selectedAdmission='admission', buildPhases='builds', mcpBuildPhases='mcpBuilds')
    def get_gate(name): return gates[aliases.get(name, name)]
    def artifact(name, suffix='observations.json'):
        selected = [p for p in get_gate(name)['artifactHashes'] if p.endswith(suffix)]
        assert len(selected) == 1, (name, suffix)
        return read(selected[0])
    authoring = module('r17_original_authoring', 'scripts/engine/check-r17-authoring-functional-assembly.py')
    diagnostics = module('r17_original_diagnostic', 'scripts/engine/check-r17-diagnostic-functional-assembly.py')
    integration = module('r17_original_integration', 'scripts/engine/check-r17-integration-functional-assembly.py')
    baseline = module('r17_original_baseline', 'scripts/engine/check-r17-baseline-assembly.py')
    host = module('r17_original_host', 'scripts/engine/check-r17-current-host-evidence.py')
    for preset, count in zip(['2d','3d','mixed'], [13,17,19], strict=True): host.verify_row(artifact('hosts',preset+'-observations.json'),count)
    integration.revisions([read(p) for p in gates['runtime']['artifactHashes'] if p.endswith('-observations.json')])
    # A typed view of already executed current audits; no status is inferred from a source mapping.
    host_audit = dict(status='PASS_CURRENT_FOUR_HOST_COMPONENT_PARITY', source=ref(candidate_path), gate=gate_refs['hosts'], rawValidator=ref(host.__file__))
    runtime_audit = dict(scopedChecks=6, negativeControls=candidate['corruptionControls'][:9], source=ref(candidate_path), gate=gate_refs['runtime'])
    receipts = {}
    for name, current, old in [
        ('selectedSourceAdmission','admission','selected-source-admission/run-DMYb3O'),
        ('controlTickSeparation','ticks','P88-01-control-tick-separation/run-Yq5Eck'),
        ('nativeInputLog','logs','P88-02-native-input-log/run-pWygDP'),
        ('nativeReplay','replay','P88-02-native-source-replay/run-NRajbm')]:
        old = read(bind(ROOT/'artifacts/engine-functional/R17'/old/'result.json'))
        assert [c['id'] for c in old['cases']] == [c['id'] for c in gates[current]['cases']]
        receipts[name] = dict(receipt=gate_refs[current]['path'], receiptSha256=gate_refs[current]['sha256'], unchangedOriginalCases=len(gates[current]['cases']))
    baseline.validate_ticks(artifact('ticks','raw-samples.json'))
    diagnostics.logs(artifact('logs')); diagnostics.replay(artifact('replay'))
    for row in artifact('admission'): assert row['before'] == row['after'] and row['humanError']['code'] and row['aiError']['code']
    headless = dict(unchangedOriginalChecks=sum(r['unchangedOriginalCases'] for r in receipts.values()), receipts=receipts, failures=[], skips=[], bindings={p:h for n in ['admission','ticks','logs','replay'] for p,h in (gates[n]['hashes']|gates[n]['artifactHashes']).items()})
    assert headless['unchangedOriginalChecks'] == 20
    save(out/'current-headless.json',headless); bind(out/'current-headless.json')
    profile = read(bind('docs/testing/R17-BASELINE-ASSEMBLY-v1.json')); refs = profile['references']
    documents = {name:bound(value) for name,value in refs.items() if name not in ['currentContract','currentHeadless']}
    documents.update(currentContract=contract_record,currentHeadless=headless)
    plan = documents['plan']; round_plan = next(r for r in plan['rounds'] if r['code']=='R17')
    original = [c for t in round_plan['tasks'] for c in t['cases']]
    parity = documents['authoringParity']
    for p,h in parity['artifactHashes'].items(): bind(p,h)
    def old_artifact(suffix):
        paths=[p for p in parity['artifactHashes'] if p.endswith(suffix)]; assert len(paths)==1
        return read(paths[0]), paths[0]
    casebook,casebook_path=old_artifact('casebook-before-finalization.json')
    preactor,preactor_path=old_artifact('preactor.json')
    raw_costs,raw_costs_path=old_artifact('raw-samples.json')
    baseline_env=lift(baseline,['c1','c2','c3','c4'],dict(documents=documents,refs=refs,round_plan=round_plan,original=original,
        contract=documents['originalContract'],casebook=casebook,casebook_path=casebook_path,preactor=preactor,preactor_path=preactor_path,
        raw_costs=raw_costs,raw_costs_path=raw_costs_path,out=out,bind=bind,bound=bound,reject=rejected))
    results={}; all_cases=[]
    def run(task,env):
        profile_path='docs/testing/R17-'+{'P87-02':'BASELINE','P88-01':'AUTHORING-FUNCTIONAL','P88-02':'DIAGNOSTIC-FUNCTIONAL','P89-01':'INTEGRATION-FUNCTIONAL'}[task]+'-ASSEMBLY-v1.json'
        p=read(bind(profile_path)); expected=next(t for t in round_plan['tasks'] if t['id']==task)['cases']
        assert p['caseIds']==[c['id'] for c in expected]
        for c in expected:
            frozen=next(x for x in documents['originalContract']['caseParameters'] if x['id']==c['id'])
            assert all(c[k]==frozen[k] for k in ['scenario','expected'])
        cases=[]
        for i in range(1,5):
            try: row=dict(id=f'{task}-C{i}',status='PASS',details=env[f'c{i}']())
            except Exception: row=dict(id=f'{task}-C{i}',status='FAIL',error=traceback.format_exc())
            cases.append(row); print(json.dumps(dict(case=row['id'],status=row['status'])),flush=True)
        value=dict(task=task,status='PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',cases=cases,failures=[c for c in cases if c['status']!='PASS'],skips=[],changedInputs=[],qualification='NOT_RUN',formalAdmission=False)
        save(out/(task+'.json'),value); results[task]=value; all_cases.extend(cases)
    all_cases.extend(contract_gate['cases']); run('P87-02',baseline_env)
    authoring_env=lift(authoring,['c1','c2','c3','c4'],dict(gate=get_gate,artifact=artifact,discovery=lambda:discovery,bind=bind,reject=rejected))
    run('P88-01',authoring_env)
    budget=read(ROOT/'artifacts/engine-functional/r17-current-diagnostic-delivery/prepared-P66hw0/manifest.json')
    def document(name):
        special=dict(authoring=results['P88-01'],hostAudit=host_audit,runtimeAudit=runtime_audit,headlessAudit=headless,budgetProfile=read(bind(budget['budgetPath'])))
        if 'P88-02' in results: special['diagnostics']=results['P88-02']
        return special[name] if name in special else get_gate(name)
    env=dict(artifact=artifact,document=document,helper=module,bind=bind)
    diagnostic_env=lift(diagnostics,['host_parity','c1','c2','c3','c4'],env); run('P88-02',diagnostic_env)
    integration_env=lift(integration,['proof','c1','c2','c3','c4'],env); run('P89-01',integration_env)
    assert [c['id'] for c in all_cases]==[c['id'] for t in round_plan['tasks'][:5] for c in t['cases']]
    for name,rows,checker,damage in [
        ('missing-cost-preset',artifact('costs'),diagnostics.costs,lambda r:r.pop()),
        ('wrong-resource-field',artifact('errors'),diagnostics.build_errors,lambda r:r[0]['calls'][2]['error']['details'].update(field='wrong')),
        ('missing-evidence-fake-pass',artifact('replay'),diagnostics.replay,lambda r:r[0]['first'].update(passed=True)),
        ('overflow-stops-simulation',artifact('logs'),diagnostics.logs,lambda r:r[-1].update(afterOverflowSimulationContinues=3601)),
        ('failed-owner-retained',[read(p) for p in gates['runtime']['artifactHashes'] if p.endswith('-observations.json')],integration.revisions,lambda r:r[0]['failedOwner'].update(sessionId='old')),
        ('old-revision-reused',[read(p) for p in gates['runtime']['artifactHashes'] if p.endswith('-observations.json')],integration.revisions,lambda r:r[0]['revised'].update(sessionId=r[0]['first']['sessionId']))]:
        damaged=copy.deepcopy(rows);damage(damaged);rejected(name,lambda:checker(damaged))
    # Preserve the actual failed preparation rather than hiding it behind a later PASS.
    failed=BASE/'prepared-BQTUn0/gui-execution.json'; failure=read(bind(failed))
    assert failure['code']==1;bind(failure['log'],failure['logSha256'])
    bind(BASE/'prepared-BQTUn0/preparer-before-fix.mjs')
    changed=[p for p,h in bindings.items() if sha(p)!=h]
    failures=[c for c in all_cases if c['status']!='PASS']
    record=dict(identity='r17-current-whole-functional/1',case='P89-02-C1',status='PASS' if not failures and not changed else 'FAIL',
        scope='ORIGINAL_FIRST_FIVE_TASKS_CURRENT_FUNCTIONAL_CRITERIA',cases=all_cases,failures=failures,skips=[],changedInputs=changed,
        gates=gate_refs,manifests=provenance,contractRecord=ref(contract_path),discoveryRecord=ref(discovery_path),hostAudit=host_audit,runtimeAudit=runtime_audit,
        corruptionControls=controls,preservedPreparationFailure=ref(failed),
        failureResolution='The first GUI preparation joined an absolute executable path onto appRoot. Corrected only the private actor path substitution, preserving original assertions. Current GUI then passed18checks; no product fix or fabricated pass.',
        sourceApplicability='Current source hashes required for every selected functional gate. Previously changed approval/lifetime/recovery dependencies were reexecuted. Frozen fixture/failure/sampling baselines remain historical and are checked by their exact original assertions, with current headless receipts for current behavior.',
        summary=dict(originalCriteria=20,passed=sum(c['status']=='PASS' for c in all_cases),gateCases=sum(len(g['cases']) for g in gates.values()),guiAssertions=18,authoringBoundaryCases=56),
        bindings=bindings,qualification='NOT_RUN',formalAdmission=False,
        limitations=['P89-02-C2 numerical workload/performance qualification remains open.','R16 formal dependency remains; no task or release admission.','Source rollback establishes neither solver nor external-I/O rollback.','Actual UI review and headless/portable execution do not qualify physical input latency, native192DPI, second audio output or GPU memory.'])
    target=out/'record.json';save(target,record)
    print(json.dumps(dict(record=ref(target),status=record['status'],summary=record['summary'],controls=len(controls),bindings=len(bindings))),flush=True)
    if failures or changed: raise SystemExit(1)

if __name__=='__main__': main()
