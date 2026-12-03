"""Admission for the actual native launcher -> Electron control VM chain."""
import importlib.util
import inspect
import json
import os
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts/engine'))
import memory_acceptance_policy as policy
import r16_bounded_trend_admission as binding
import r17_memory_v3 as original

CONTRACT=ROOT/'docs/development/contracts/N08-NATIVE-CONTROL-ENTRY-ADAPTER.md'
require=binding.require
def key(p):return p['pid'],p['birthFileTime100ns']
def same_path(a,b):return os.path.normcase(os.path.realpath(a))==os.path.normcase(os.path.realpath(b))

source=inspect.getsource(original.evaluate)
numeric_edits=[
    ('def evaluate(manifest, events, samples, profile):','def evaluate(manifest, events, samples, profile, launcher):'),
    ("require(pid!=root[0] and selected['parent']==root[0],'CONTROL_NOT_DIRECT_ACTOR_CHILD')",
     "require(pid!=root[0] and selected['parent']==launcher['pid'],'CONTROL_NOT_BOUND_NATIVE_CHILD')")]
for before,after in numeric_edits:
    require(source.count(before)==1,'NATIVE_CONTROL_NUMERIC_SOURCE')
    source=source.replace(before,after)
reversed_source=source
for before,after in reversed(numeric_edits):
    require(reversed_source.count(after)==1,'NATIVE_CONTROL_NUMERIC_REVERSAL')
    reversed_source=reversed_source.replace(after,before)
require(reversed_source==inspect.getsource(original.evaluate),'NATIVE_CONTROL_NUMERIC_REVERSAL')
namespace=dict(vars(original));exec(compile(source,str(Path(__file__)),'exec'),namespace)
numeric=namespace['evaluate']

def validate_control(control,launches,samples,config):
    bound=control['binding']
    require(bound['identity']=='native-control-process-binding/1' and bound['source']=='BIRTH_CHECKED_NATIVE_CHILD_AND_IMAGE'
            and bound['syntheticSpawnEvent'] is False,'NATIVE_CONTROL_BINDING_VERSION')
    control_key=(control['pid'],control['birth']);launcher_key=(bound['launcherPid'],bound['launcherBirth'])
    require(control_key==(bound['controlPid'],bound['controlBirth']) and control['parent']==bound['parentPid']==launcher_key[0]
            and int(control_key[1])>=int(launcher_key[1]),'NATIVE_CONTROL_IDENTITY')
    require(bound['controlKey']==f'{control_key[0]}:{control_key[1]}' and bound['launcherKey']==f'{launcher_key[0]}:{launcher_key[1]}','NATIVE_CONTROL_KEY')
    require(same_path(bound['image'],config['runtimeExecutable']) and same_path(bound['expectedRuntime'],config['runtimeExecutable']),'NATIVE_CONTROL_IMAGE')
    matching=[e for e in launches if e['pid']==launcher_key[0]]
    require(len(matching)==1,'NATIVE_CONTROL_LAUNCH_EVENT')
    launch=matching[0];root=Path(launch['cwd'])
    require(root.is_absolute() and root.name=='mcp' and root.parent.name in ('2d','3d','mixed')
            and same_path(str(root),bound['projectRoot']) and root.parent.name==bound['preset'],'NATIVE_CONTROL_PRESET')
    require(launch['args']==['--project','.'] and same_path(launch['executable'],config['launcher']),'NATIVE_CONTROL_LAUNCH_COMMAND')
    born=(int(launcher_key[1])-116444736000000000)*100
    require((launch['beforeUnixMs']-1)*1_000_000<=born<=(launch['afterUnixMs']+1)*1_000_000,'NATIVE_CONTROL_LAUNCH_BIRTH')
    seen=[]
    for row in samples:
        require(row['sample']['status']=='MEASURED','NATIVE_CONTROL_SAMPLE_UNAVAILABLE')
        tree=row['sample']['observation'];processes=tree['processes']
        target=[p for p in processes if key(p)==control_key]
        launchers=[p for p in processes if key(p)==launcher_key]
        children=[p for p in processes if p['parent']==launcher_key[0] and p['name'].lower()==Path(config['runtimeExecutable']).name.lower()]
        require(len(children)<=1 and (not children or key(children[0])==control_key),'NATIVE_CONTROL_REPLACED_OR_AMBIGUOUS')
        if target:
            require(len(target)==len(launchers)==1,'NATIVE_CONTROL_NATIVE_PARENT_MISSING')
            p,parent=target[0],launchers[0]
            require(p['parent']==parent['pid'] and parent['parent']==tree['rootPid']
                    and int(tree['rootBirth'])<=int(launcher_key[1])<=int(control_key[1]),'NATIVE_CONTROL_NATIVE_CHAIN')
            require(p['name'].lower()==Path(config['runtimeExecutable']).name.lower()
                    and parent['name'].lower()==Path(config['launcher']).name.lower(),'NATIVE_CONTROL_NATIVE_NAMES')
            seen.append(row['slot'])
    require(seen and seen==list(range(seen[0],seen[-1]+1)) and seen[0]==bound['firstObservedSlot'],'NATIVE_CONTROL_COHORT')
    return dict(pid=launcher_key[0],birth=launcher_key[1]),bound['preset']

def evaluate(receipt_path):
    active=policy.load_active_policy();reader=binding.Reader()
    result=dict(identity='engine-native-control-memory-result/1',status='INCOMPLETE_EVIDENCE',cells=[],errors=[],qualification='NOT_RUN',formalAdmission=False,
        entry='NATIVE_MCP_WITH_ACTUAL_ELECTRON',memoryAcceptancePolicy=active['reference'])
    try:
        for path,sha in active['hashes'].items():reader.bind(dict(path=path,sha256=sha),parse=False)
        for p in [Path(__file__),Path(original.__file__),CONTRACT]:reader.bind(policy.reference(p),parse=False)
        ref=policy.reference(Path(receipt_path).resolve());report=reader.bind(ref);result['receipt']=ref
        require(report['identity']=='engine-native-control-memory/1' and report['mode']=='bundled','NATIVE_CONTROL_COLLECTOR_VERSION')
        require(report['status']=='RECORDED' and report['changedInputs']==[],'FAILED_COLLECTION')
        require(report['coverage']['status']=='COMPLETE_SAMPLED_WINDOW' and not any(report['coverage'][k] for k in ['unavailable','late','overlong','skips']),'NATIVE_CONTROL_COVERAGE')
        require(report['retirement']['status']=='OBSERVED_OWNERS_RETIRED','NATIVE_CONTROL_RETIREMENT')
        prepared=reader.bind(report['memoryWindowPreparation']);context=report['nativeControlContext'];config=reader.bind(context['config'])
        require(config['identity']=='engine-native-control-candidate/1' and config['installed'] is False and config['published'] is False,'NATIVE_CONTROL_CANDIDATE')
        candidate=reader.bind(context['binding'])
        require(candidate['status']=='PASS' and candidate['scope']=='ORDINARY_BUNDLE_PROVENANCE_NOT_NEW_WORKLOAD_ACCEPTANCE'
                and len(candidate['cases'])==1 and candidate['cases'][0]['status']=='PASS','NATIVE_CONTROL_CANDIDATE_PROOF')
        for field in ['failures','skips','changedInputs']:require(candidate[field]==[],'NATIVE_CONTROL_CANDIDATE_FAILURE')
        require(candidate['artifactHashes'].get(context['config']['path'])==context['config']['sha256'],'NATIVE_CONTROL_CANDIDATE_CONFIG')
        reader.bind(context['identityModule'],parse=False)
        require(prepared['identity']=='r17-memory-v3-preparation/1' and prepared['mode']=='bundled','PREPARATION_VERSION')
        require(prepared['memoryAcceptancePolicy']==active['reference'] and prepared['windowMethod']==policy.reference(ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json'),'ACTIVE_METHOD_BINDING')
        adoption=reader.bind(active['policy']['adoption'])
        require(type(prepared['preparedAtUnixNs']) is int and prepared['preparedAtUnixNs']>adoption['recordedAtUnixNs'],'PRE_ADOPTION_PREPARATION')
        require(prepared['sourceHashes']==report['hashes'],'COLLECTION_SOURCE_BINDING')
        for path,sha in report['hashes'].items():reader.bind(dict(path=path,sha256=sha),parse=False)
        gate=reader.bind(report['actorReceipt'])
        require(gate['status']=='PASS' and len(gate['cases'])==4 and all(c['status']=='PASS' for c in gate['cases']),'NATIVE_CONTROL_WORK_COVERAGE')
        for name in ['failures','skips','changedInputs']:require(gate[name]==[],'NATIVE_CONTROL_WORK_FAILURE')
        for path,sha in {**gate['hashes'],**gate['artifactHashes']}.items():reader.bind(dict(path=path,sha256=sha),parse=False)
        base=Path(ref['path']).parent
        def lines(name):
            path=base/name;reader.bind(dict(path=str(path),sha256=report['artifactHashes'][str(path)]),parse=False)
            return [json.loads(line) for line in path.read_text(encoding='utf-8-sig').splitlines()]
        events=lines('memory-window-events.jsonl');samples=lines('samples.jsonl');process_events=lines('process-events.jsonl')
        launches=[e for e in process_events if e['kind']=='mcp-spawn'];closes=[e for e in process_events if e['kind']=='mcp-close']
        require(events and events[0]['beforeUnixMs']*1_000_000>prepared['preparedAtUnixNs'],'PRE_FREEZE_MEASUREMENT')
        require(len(launches)==len(closes)==len(report['controls'])==len(report['launchers'])==3,'NATIVE_CONTROL_LAUNCH_COVERAGE')
        require(all(e['code']==0 and e['signal'] is None for e in closes) and {e['pid'] for e in closes}=={e['pid'] for e in launches},'NATIVE_CONTROL_NORMAL_CLOSE')
        # Reconstruct product ownership from the raw native trees rather than
        # trusting a retirement label or a declared list with omitted helpers.
        roots={(p['pid'],p['birth']) for p in report['launchers']};owned=set(roots)
        for row in samples:
            require(row['sample']['status']=='MEASURED','NATIVE_CONTROL_SAMPLE_UNAVAILABLE')
            live={key(p):p for p in row['sample']['observation']['processes']}
            for _ in range(128):
                added={k for k,p in live.items() if k not in owned and any(parent in owned and parent_row['pid']==p['parent']
                    and int(parent[1])<=int(k[1]) for parent,parent_row in live.items())}
                if not added:break
                owned.update(added)
            else:raise ValueError('NATIVE_CONTROL_ANCESTRY_DEPTH')
        require({f'{p}:{b}' for p,b in owned}==set(report['observedProductOwnerKeys']),'NATIVE_CONTROL_OWNER_COVERAGE')
        final=samples[-1]
        require(final['slot']==report['retirement']['lastSlot'] and not any(key(p) in owned for p in final['sample']['observation']['processes']),'NATIVE_CONTROL_RAW_RETIREMENT')
        profile=next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope']=='R17 control process only')
        presets=set()
        for control in report['controls']:
            launcher,preset=validate_control(control,launches,samples,config)
            require(preset not in presets,'NATIVE_CONTROL_PRESET_REUSED');presets.add(preset)
            declared=[p for p in report['launchers'] if (p['pid'],p['birth'])==(launcher['pid'],launcher['birth'])]
            require(len(declared)==1,'NATIVE_CONTROL_LAUNCHER_OWNER')
            manifest=dict(identity='r17-memory-v3-numeric-input/1',mode='bundled',preset=preset,control=dict(pid=control['pid'],birth=control['birth']))
            result['cells'].append(numeric(manifest,events,samples,profile,launcher))
        require(presets=={'2d','3d','mixed'} and reader.stable(),'NATIVE_CONTROL_SOURCE_OR_PRESET')
        states=[c['status'] for c in result['cells']]
        result['status']='FAIL_CONTROL_NUMERIC_ENVELOPE' if 'FAIL_CONTROL_NUMERIC_ENVELOPE' in states else 'INCOMPLETE_EVIDENCE' if 'INCOMPLETE_EVIDENCE' in states else 'WITHIN_CONTROL_NUMERIC_ENVELOPE'
        result['launchers']=report['launchers'];result['sampledProductTreePeak']=report['sampledProductTreePeak']
    except (ValueError,KeyError,TypeError,OSError,OverflowError,IndexError) as error:
        result['errors'].append(str(error))
    result['hashes']=reader.hashes
    return result
