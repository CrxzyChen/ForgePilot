"""Selected-policy raw R16 adapter. Scoped success never grants qualification."""
import importlib.util
import json
from pathlib import Path

import memory_acceptance_policy as policy
import memory_profile_v3 as numeric
import r16_bounded_trend_admission as binding
import r16_process_lifecycle as lifecycle

CONTRACT = policy.ROOT/'docs/testing/R16-MEMORY-v3-ADAPTER.json'
spec = importlib.util.spec_from_file_location('original_memory_work', Path(__file__).with_name('evaluate-r16-memory-lifecycle.py'))
work = importlib.util.module_from_spec(spec)
spec.loader.exec_module(work)
require = binding.require


def check_header(manifest, method, active, adoption):
    require(manifest.get('identity') == 'r16-memory-v3-input/1', 'INPUT_VERSION')
    require(method['identity'] == 'r16-memory-v3-method/1', 'METHOD_VERSION')
    require(manifest['memoryAcceptancePolicy'] == method['memoryAcceptancePolicy'] == active['reference'], 'ACTIVE_POLICY_BINDING')
    require(method['adapterContract'] == policy.reference(CONTRACT), 'ADAPTER_CONTRACT_BINDING')
    frozen = method['frozenAtUnixNs']
    require(type(frozen) is int and frozen > adoption['recordedAtUnixNs'], 'METHOD_BEFORE_ADOPTION')
    require(set(method['context']) == {'source', 'binary', 'hardware', 'runtime', 'fixture', 'observer', 'capacity'}, 'CONTEXT_COVERAGE')
    require(isinstance(manifest['runs'], list) and len(manifest['runs']) == 3, 'RUN_COVERAGE')


def check_run(run, method, context_hash, repetitions):
    require(run['identity'] == 'r16-memory-v3-run/1' and run['role'] == 'qualification', 'RUN_VERSION_OR_ROLE')
    require(run['contextSha256'] == context_hash, 'RUN_CONTEXT')
    repeat = run['repetition']
    require(type(repeat) is int and repeat in (1, 2, 3) and repeat not in repetitions, 'RUN_REPETITION')
    start, end = run['startedAtUnixNs'], run['endedAtUnixNs']
    require(type(start) is int and type(end) is int and method['frozenAtUnixNs'] < start < end, 'RUN_BEFORE_FREEZE')
    require(run.get('lifecycle') is not None, 'MISSING_NATIVE_TIMELINE')
    repetitions.add(repeat)


def evaluate_run(run, method, reader, context_hash, profile):
    cycles = reader.bind(run['cycles'])
    original_method = reader.bind(method['originalMethod'])
    require(original_method['identity'] == work.IDENTITY, 'ORIGINAL_METHOD_REQUIRED')
    original = work.evaluate(cycles, original_method)
    reviewed = binding.reference.review_cycles(cycles)
    lifetime = lifecycle.load(run, cycles, reader, context_hash)
    first = int(lifetime['events'][0]['sample']['observation']['beforeUnixNs'])
    birth = (int(lifetime['parent'][1])-lifecycle.EPOCH_100NS)*100
    require(method['frozenAtUnixNs'] < birth <= first and run['startedAtUnixNs'] <= first,
            'NATIVE_RUN_BEFORE_FREEZE')
    proofs = []
    for group in reviewed['groups']:
        for owner in group['processes']:
            if not owner['completeTenPoints']:
                proofs.append(dict(dpi=group['dpi'], metric=group['metric'], samples=owner['samples'],
                    missingCycles=owner['missingCycles'], retirement=lifecycle.retirement(lifetime, (owner['pid'], owner['birth']))))
    peaks = lifetime['sampledTreePeaks']
    result = numeric.evaluate_r16(reviewed['groups'], proofs, peaks['rssBytes'], peaks['privateBytes'], profile)
    # The unmodified historical numerical kernel is reused, while this wrapper
    # supplies the adopted policy. Retain its original output as an algorithm receipt.
    status = ('INCOMPLETE_EVIDENCE' if result['errors'] else
              'FAIL_SCOPED_MEMORY_CHECKS' if original['failures'] or result['failures'] else 'PASS_SCOPED_MEMORY_CHECKS')
    return dict(repetition=run['repetition'], parent=reviewed['parent'], status=status,
                observedResourceAndWork=original, numeric=result, lifecycleComparisons=proofs)


def evaluate(manifest, reader, active):
    result = dict(identity='r16-memory-v3-result/1', status='INCOMPLETE_EVIDENCE',
        scope='ACTIVE_POLICY_R16_RAW_NUMERIC_AND_OBSERVED_RESOURCE_SUBCHECK',
        memoryAcceptancePolicy=active['reference'], policyActivated=True, windows=[], errors=[],
        qualification='NOT_RUN', formalAdmission=False,
        remaining=json.loads(CONTRACT.read_text(encoding='utf-8'))['remainingWholeProfileObligations'])
    try:
        require(manifest.get('identity') == 'r16-memory-v3-input/1', 'INPUT_VERSION')
        adoption = reader.bind(active['policy']['adoption'])
        method = reader.bind(manifest['method'])
        check_header(manifest, method, active, adoption)
        for ref in method['context'].values():
            reader.bind(ref, parse=False)
        context_hash = binding.digest(method['context'])
        repetitions, parents = set(), set()
        profile = next(p for p in active['policy']['memoryEnvelopesMiB'] if p['scope'] == 'Studio owned viewport process tree')
        for ref in manifest['runs']:
            run = reader.bind(ref)
            check_run(run, method, context_hash, repetitions)
            checked = evaluate_run(run, method, reader, context_hash, profile)
            parent = (checked['parent']['pid'], checked['parent']['birth'])
            require(parent not in parents, 'REUSED_PARENT')
            parents.add(parent)
            result['windows'].append(checked)
        require(reader.stable(), 'INPUT_CHANGED_DURING_REVIEW')
        states = [w['status'] for w in result['windows']]
        result['status'] = ('FAIL_SCOPED_MEMORY_CHECKS' if 'FAIL_SCOPED_MEMORY_CHECKS' in states else
                            'INCOMPLETE_EVIDENCE' if 'INCOMPLETE_EVIDENCE' in states else 'PASS_SCOPED_MEMORY_CHECKS')
        result['contextSha256'] = context_hash
        result['independentParents'] = len(parents)
    except (ValueError, KeyError, TypeError, OSError, OverflowError, IndexError) as error:
        result['errors'].append(str(error))
    finally:
        result['hashes'] = dict(reader.hashes)
    return result


def load_input(manifest_path):
    active = policy.load_active_policy()
    reader = binding.Reader()
    for path, sha in active['hashes'].items():
        reader.bind(dict(path=path, sha256=sha), parse=False)
    for path in [Path(__file__), CONTRACT, Path(numeric.__file__), Path(binding.__file__),
                 Path(binding.reference.__file__), Path(lifecycle.__file__), Path(work.__file__), policy.ROOT/work.CONTRACT]:
        reader.bind(policy.reference(path), parse=False)
    manifest = reader.bind(policy.reference(Path(manifest_path).resolve()))
    return evaluate(manifest, reader, active)


def attach(task, reference, result):
    require(task['task'] == 'P86-02' and result['identity'] == 'r16-memory-v3-result/1'
            and result['formalAdmission'] is False and result['qualification'] == 'NOT_RUN', 'ATTACHMENT_SCOPE')
    cases = [c for c in task['policyCases'] if c['id'] == 'P86-02-C2']
    require(len(cases) == 1, 'ORIGINAL_CASE_REQUIRED')
    cases[0].setdefault('profileRefs', []).append(dict(**reference, identity=result['identity'],
        status=result['status'], scope=result['scope'], memoryAcceptancePolicy=result['memoryAcceptancePolicy'],
        qualification='NOT_RUN', formalAdmission=False))
    task['activeMemoryNumericStatus'] = result['status']
