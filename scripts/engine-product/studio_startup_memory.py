"""Native-root binding and strict boundary-only helper proofs for N08."""
import importlib.util
import inspect
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'scripts/engine'))
import memory_acceptance_policy as policy
import r16_bounded_trend_admission as binding
import r16_memory_v3_adapter as prior
import r16_process_lifecycle as lifecycle

CONTRACT = ROOT/'docs/development/contracts/N08-STUDIO-STARTUP-MEMORY.md'
require = binding.require
key = lifecycle.key
unix = lifecycle.unix
METRICS = lifecycle.METRICS

def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result

image_reader = module('startup_process_image', Path(__file__).with_name('native-control-identity.py'))
native = module('startup_native_snapshot', ROOT/'scripts/engine/owned-process-native-snapshot-v2.py')

def same_image(a, b):
    return os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))

def capture_root(pid, birth, executable):
    image = image_reader.process_image(pid, birth)
    require(same_image(image['image'], executable), 'STARTUP_ROOT_IMAGE')
    return image

def capture_runtime(launch, executable, startup_path):
    startup = json.loads(Path(startup_path).read_text(encoding='utf8'))
    observed = native.NativeSnapshotReader(launch['pid'], launch['birth']).read()
    require(observed['status'] == 'MEASURED', 'STARTUP_BINDING_SNAPSHOT')
    tree = observed['observation']
    lifecycle.coherent(tree, (launch['pid'], launch['birth']))
    children = [p for p in tree['processes'] if p['parent'] == launch['pid']]
    require(len(children) == 1, 'STARTUP_CHILD_CARDINALITY')
    child = children[0]
    image = image_reader.process_image(child['pid'], child['birthFileTime100ns'])
    require(same_image(image['image'], executable), 'STARTUP_CHILD_IMAGE')
    result = dict(identity='studio-bootstrap-native-child/1', snapshot=tree, image=image, startup=startup)
    validate_binding(launch, result, launch['rootImage']['image'], executable)
    return result

def validate_binding(launch, proof, bootstrap_path, runtime_path):
    root = (launch['pid'], launch['birth'])
    require(proof['identity'] == 'studio-bootstrap-native-child/1', 'STARTUP_BINDING_VERSION')
    root_image = launch['rootImage']
    require((root_image['pid'], root_image['birth']) == root and same_image(root_image['image'], bootstrap_path), 'STARTUP_ROOT_IMAGE')
    image = proof['image']; runtime = (image['pid'], image['birth'])
    require(runtime != root and int(runtime[1]) >= int(root[1]) and same_image(image['image'], runtime_path), 'STARTUP_CHILD_IMAGE')
    startup = proof['startup']
    require(startup['pid'] == runtime[0] and startup['parent'] == root[0] and startup['bootstrapPid'] == str(root[0])
            and same_image(startup['executable'], runtime_path) and startup['flags'] == '--max-semi-space-size=4', 'STARTUP_ACTOR_IDENTITY')
    validate_tree(proof['snapshot'], root, runtime, runtime_path, True)
    return root, runtime

def validate_tree(tree, root, runtime, runtime_path, required):
    lifecycle.coherent(tree, root)
    children = [p for p in tree['processes'] if p['parent'] == root[0]]
    require(len(children) <= 1, 'STARTUP_CHILD_CARDINALITY')
    if not children:
        require(not required, 'STARTUP_CHILD_DISAPPEARED')
        return False
    child = children[0]
    require(key(child) == runtime and child['name'].lower() == Path(runtime_path).name.lower()
            and int(runtime[1]) >= int(root[1]), 'STARTUP_CHILD_REPLACED')
    return True

def specialize(function, edits, namespace):
    original = inspect.getsource(function); source = original
    for before, after in edits:
        require(source.count(before) == 1, 'STARTUP_SPECIALIZATION_SOURCE')
        source = source.replace(before, after)
    reverse = source
    for before, after in reversed(edits):
        require(reverse.count(after) == 1, 'STARTUP_SPECIALIZATION_REVERSAL')
        reverse = reverse.replace(after, before)
    require(reverse == original, 'STARTUP_SPECIALIZATION_REVERSAL')
    exec(compile(source, str(Path(__file__)), 'exec'), namespace)
    return namespace[function.__name__]

work_edits = [
    ('def evaluate(cycles, manifest=None):', 'def evaluate(cycles, manifest=None, *, bootstrap_parent, runtime_parent):'),
    ("tree['rootPid'] == parent['pid']", "tree['rootPid'] == bootstrap_parent[0] and parent['pid'] == runtime_parent[0]")]
work = specialize(prior.work.evaluate, work_edits, dict(vars(prior.work)))

ancestry_edits = [
    ('def scm_ancestry(owner, tree, parent):', 'def scm_ancestry(owner, tree, parent, runtime):'),
    ("require(process['name'].lower() == 'git.exe', 'LIFECYCLE_HELPER_ROLE')",
     "require(process['name'].lower() == 'git.exe' or (key(process) == runtime and process['parent'] == parent[0]), 'LIFECYCLE_HELPER_ROLE')"),
    ('            found_git = True', "            found_git = found_git or process['name'].lower() == 'git.exe'")]
scm_ancestry = specialize(lifecycle.scm_ancestry, ancestry_edits, dict(vars(lifecycle)))
retirement_edits = [
    ("scm_ancestry(owner, events[slot]['sample']['observation'], evidence['parent'])",
     "scm_ancestry(owner, events[slot]['sample']['observation'], evidence['parent'], evidence['runtime'])"),
    ("scm_ancestry(owner, tree, evidence['parent'])", "scm_ancestry(owner, tree, evidence['parent'], evidence['runtime'])")]
sampled_retirement = specialize(lifecycle.retirement, retirement_edits, dict(vars(lifecycle), scm_ancestry=scm_ancestry))

def retirement(evidence, owner):
    if owner in evidence['owners']:
        return sampled_retirement(evidence, owner)
    require(owner != evidence['parent'] and owner != evidence['runtime'] and owner[0] not in evidence['hosted'], 'LIFECYCLE_HOST_COHORT')
    events = evidence['events']
    require(all(all(key(p) != owner for p in e['sample']['observation']['processes']) for e in events), 'BOUNDARY_HELPER_PERIODIC_OWNER')
    boundaries = [(c['cycle'], name, c[name]) for c in evidence['cycles'] for name in ('beforeCloseTree','afterCloseTree')]
    present = [(cycle, name, tree, next(p for p in tree['processes'] if key(p) == owner))
               for cycle, name, tree in boundaries if any(key(p) == owner for p in tree['processes'])]
    require(present and any(name == 'afterCloseTree' for _, name, _, _ in present), 'BOUNDARY_HELPER_MISSING')
    present.sort(key=lambda row: unix(row[2]['beforeUnixNs']))
    first, last = present[0][2], present[-1][2]
    before = [e for e in events if unix(e['sample']['observation']['afterUnixNs']) < unix(first['beforeUnixNs'])]
    after = [e for e in events if unix(e['sample']['observation']['beforeUnixNs']) > unix(last['afterUnixNs'])]
    require(before and after, 'BOUNDARY_HELPER_BRACKET_MISSING')
    before, after = before[-1], after[0]
    birth = (int(owner[1]) - lifecycle.EPOCH_100NS) * 100
    require(unix(before['sample']['observation']['afterUnixNs']) < birth <= unix(first['afterUnixNs']), 'BOUNDARY_HELPER_BIRTH_BRACKET')
    upper = unix(after['sample']['observation']['afterUnixNs'])
    metadata = (present[0][3]['name'], present[0][3]['parent'])
    for _, _, tree, p in present:
        require((p['name'], p['parent']) == metadata, 'BOUNDARY_HELPER_METADATA')
        scm_ancestry(owner, tree, evidence['parent'], evidence['runtime'])
        require(birth <= unix(tree['afterUnixNs']) and unix(tree['beforeUnixNs']) <= upper, 'BOUNDARY_HELPER_LIFETIME')
    for _, _, tree in boundaries:
        if not any(key(p) == owner for p in tree['processes']):
            require(unix(tree['afterUnixNs']) < birth or unix(tree['beforeUnixNs']) > upper, 'BOUNDARY_HELPER_AMBIGUOUS_ABSENCE')
    return dict(status='BOUNDARY_OBSERVED_FINITE_SCM_HELPER_LIFETIME', proof=evidence['proof'], pid=owner[0], birth=owner[1], name=metadata[0],
        beforeAbsentSlot=before['slot'], afterAbsentSlot=after['slot'], absentThroughSlot=len(events)-1, periodicObservations=0,
        creationUnixNs=str(birth), retirementBracketUnixNs=[last['beforeUnixNs'], str(upper)],
        presentBoundaries=[dict(cycle=c,boundary=n,beforeUnixNs=t['beforeUnixNs'],afterUnixNs=t['afterUnixNs']) for c,n,t,p in present],
        boundaryPeakBytes={metric:max(p[metric] for _,_,_,p in present) for metric in METRICS},
        scope='Real boundary observations and periodic absence only; no synthetic samples, exact death time or per-owner trend.')

def evaluate_run(run, method, reader, context_hash, profile):
    cycles = reader.bind(run['cycles']); original_method = reader.bind(method['originalMethod'])
    require(original_method['identity'] == prior.work.IDENTITY, 'ORIGINAL_METHOD_REQUIRED')
    proof = reader.bind(run['lifecycle']); launch = reader.bind(proof['launch'])
    capacity = reader.bind(method['context']['capacity'])
    root, runtime = validate_binding(launch, launch['runtimeBinding'], capacity['bootstrap']['path'], capacity['runtime']['path'])
    reader.bind(capacity['bootstrap'], parse=False); reader.bind(capacity['runtime'], parse=False)
    lifetime = lifecycle.load(run, cycles, reader, context_hash)
    require(lifetime['parent'] == root, 'STARTUP_LIFECYCLE_ROOT')
    lifetime['runtime'] = runtime
    seen = False
    for e in lifetime['events']:
        seen = validate_tree(e['sample']['observation'], root, runtime, capacity['runtime']['path'], seen) or seen
    require(seen, 'STARTUP_RUNTIME_NOT_SAMPLED')
    for c in cycles:
        require(c['parent']['pid'] == runtime[0], 'STARTUP_MAIN_METRICS_PARENT')
        for name in ('beforeCloseTree','afterCloseTree'):
            validate_tree(c[name], root, runtime, capacity['runtime']['path'], True)
    original = work(cycles, original_method, bootstrap_parent=root, runtime_parent=runtime)
    reviewed = binding.reference.review_cycles(cycles)
    first = int(lifetime['events'][0]['sample']['observation']['beforeUnixNs'])
    birth = (int(root[1])-lifecycle.EPOCH_100NS)*100
    require(method['frozenAtUnixNs'] < birth <= first and run['startedAtUnixNs'] <= first, 'NATIVE_RUN_BEFORE_FREEZE')
    comparisons = []
    for group in reviewed['groups']:
        for owner in group['processes']:
            if not owner['completeTenPoints']:
                comparisons.append(dict(dpi=group['dpi'], metric=group['metric'], samples=owner['samples'], missingCycles=owner['missingCycles'],
                    retirement=retirement(lifetime, (owner['pid'],owner['birth']))))
    boundary_peaks = {metric:max(c[name][metric] for c in cycles for name in ('beforeCloseTree','afterCloseTree')) for metric in METRICS}
    peaks = {metric:max(lifetime['sampledTreePeaks'][metric], boundary_peaks[metric]) for metric in METRICS}
    result = prior.numeric.evaluate_r16(reviewed['groups'], comparisons, peaks['rssBytes'], peaks['privateBytes'], profile)
    status = 'INCOMPLETE_EVIDENCE' if result['errors'] else 'FAIL_SCOPED_MEMORY_CHECKS' if original['failures'] or result['failures'] else 'PASS_SCOPED_MEMORY_CHECKS'
    return dict(repetition=run['repetition'],parent=reviewed['parent'],runtime=dict(pid=runtime[0],birth=runtime[1]),status=status,
        observedResourceAndWork=original,numeric=result,lifecycleComparisons=comparisons,
        peaks=dict(periodic=lifetime['sampledTreePeaks'],boundaries=boundary_peaks,combined=peaks),startup=launch['runtimeBinding'])

def load_input(manifest_path):
    active = policy.load_active_policy(); reader = binding.Reader()
    result = dict(identity='engine-studio-startup-memory-result/1',status='INCOMPLETE_EVIDENCE',windows=[],errors=[],qualification='NOT_RUN',formalAdmission=False)
    try:
        for path, sha in active['hashes'].items(): reader.bind(dict(path=path,sha256=sha),parse=False)
        manifest = reader.bind(policy.reference(Path(manifest_path).resolve())); method = reader.bind(manifest['method'])
        adoption = reader.bind(active['policy']['adoption'])
        require(manifest['identity'] == 'engine-studio-startup-memory-input/1' and method['identity'] == 'engine-studio-startup-memory-method/1', 'STARTUP_METHOD_VERSION')
        require(manifest['memoryAcceptancePolicy'] == method['memoryAcceptancePolicy'] == active['reference'], 'ACTIVE_POLICY_BINDING')
        require(method['adapterContract'] == policy.reference(CONTRACT), 'ADAPTER_CONTRACT_BINDING')
        require(type(method['frozenAtUnixNs']) is int and method['frozenAtUnixNs'] > adoption['recordedAtUnixNs'], 'METHOD_BEFORE_ADOPTION')
        require(set(method['context']) == {'source','binary','hardware','runtime','fixture','observer','capacity'}, 'CONTEXT_COVERAGE')
        require(len(manifest['runs']) == 3, 'RUN_COVERAGE')
        for name, ref in method['context'].items():
            captured = reader.bind(ref)
            if name in ('source','binary','observer'):
                for path, sha in captured.get('hashes',{}).items():
                    reader.bind(dict(path=path,sha256=sha),parse=False)
        for p in [Path(__file__),CONTRACT,Path(image_reader.__file__),Path(lifecycle.__file__),Path(prior.__file__),Path(prior.work.__file__),Path(prior.numeric.__file__),Path(binding.reference.__file__)]:
            reader.bind(policy.reference(p),parse=False)
        context_hash = binding.digest(method['context']); repetitions, parents = set(),set()
        profile = next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope']=='Studio owned viewport process tree')
        for ref in manifest['runs']:
            run = reader.bind(ref); prior.check_run(run, method, context_hash, repetitions)
            checked = evaluate_run(run,method,reader,context_hash,profile)
            parent = (checked['parent']['pid'],checked['parent']['birth'])
            require(parent not in parents,'REUSED_PARENT');parents.add(parent);result['windows'].append(checked)
        require(reader.stable(), 'INPUT_CHANGED_DURING_REVIEW')
        states = [w['status'] for w in result['windows']]
        result['status'] = 'FAIL_SCOPED_MEMORY_CHECKS' if 'FAIL_SCOPED_MEMORY_CHECKS' in states else 'INCOMPLETE_EVIDENCE' if 'INCOMPLETE_EVIDENCE' in states else 'PASS_SCOPED_MEMORY_CHECKS'
    except (ValueError, KeyError, TypeError, OSError, OverflowError, IndexError) as error:
        result['errors'].append(str(error))
    result['hashes'] = reader.hashes
    return result

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('cycles',type=Path);parser.add_argument('--manifest',type=Path,required=True);parser.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    cycles = json.loads(args.cycles.read_text(encoding='utf8'))
    launch = json.loads((args.cycles.parent/'launch.json').read_text(encoding='utf8'))
    root, runtime = validate_binding(launch, launch['runtimeBinding'], launch['rootImage']['image'], launch['runtimeBinding']['image']['image'])
    for c in cycles:
        for name in ('beforeCloseTree','afterCloseTree'):
            validate_tree(c[name],root,runtime,launch['runtimeBinding']['image']['image'],True)
    result = work(cycles,json.loads(args.manifest.read_text(encoding='utf8')),bootstrap_parent=root,runtime_parent=runtime)
    args.output.write_text(json.dumps(result,indent=2),encoding='utf8')
    print(json.dumps(dict(status=result['status'],output=str(args.output))))
    raise SystemExit(1 if result['failures'] else 0)
