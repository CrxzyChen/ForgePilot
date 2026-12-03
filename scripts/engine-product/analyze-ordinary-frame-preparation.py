"""Exclusive CPU regions intersected with actual generator-active intervals."""
import copy
import importlib.util
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path.cwd()
BASE = ROOT/'artifacts/engine-product/N08'
spec = importlib.util.spec_from_file_location('chain', ROOT/'scripts/engine-product/analyze-ordinary-frame-chain.py')
chain = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chain)
RAW = BASE/'studio-engine-profile-prepared-R6cKJm/capture-wB7jKB/result.json'


def analyze(raw):
    result = chain.analyze(raw)
    events = defaultdict(list)
    for row in raw['frameChain']['rows']:
        events[row[2]].append(row)
    costs = []
    expected = ['numeric-owner', 'resource-retention', 'camera-actor-setup', 'resource-budget',
                'controller-requests', 'controller-demand', 'cadence-decisions', 'animation-budget',
                'controller-transaction', 'pool-cpu-admission', 'post-controller-shadow-plan']
    for cycle in result['cycles']:
        rows = events[cycle['candidate']]
        starts = [r for r in rows if r[1] == 'step-start'][:-1]
        ends = [r for r in rows if r[1] == 'step-end'][:-1]
        regions = [(starts[0][0], 'initial-validation-context')] + [(r[0], r[1][6:]) for r in rows if r[1].startswith('phase-')]
        names = [name for _, name in regions]
        assert len(names) == len(set(names)) and all(name in names for name in expected)
        assert [name for name in names if name in expected] == expected
        if cycle['animation']:
            assert all(name in names for name in ['pool-gpu-setup', 'pool-skin-submit', 'pool-after-skin-submit'])
        regions.append((ends[-1][0], 'end'))
        assert all(a[0] <= b[0] for a, b in zip(regions, regions[1:]))
        active = {}
        for (a, name), (b, _) in zip(regions, regions[1:]):
            active[name] = sum(max(0, min(b, end[0])-max(a, start[0])) for start, end in zip(starts, ends))
        assert abs(sum(active.values())-cycle['phases']['preparationActive']) < 1e-6
        plan_start = [r for r in rows if r[1] == 'skin-model-plans-start']
        plan_end = [r for r in rows if r[1] == 'skin-model-plans-end']
        assert len(plan_start) == len(plan_end) == 1 and plan_start[0][0] <= plan_end[0][0]
        costs.append(dict(candidate=cycle['candidate'], animation=bool(cycle['animation']), regionsMs=active,
                          modelPlansMs=plan_end[0][0]-plan_start[0][0]))
    groups = {}
    for name, selected in [('all', costs), ('withAnimation', [c for c in costs if c['animation']]),
                            ('withoutAnimation', [c for c in costs if not c['animation']])]:
        keys = sorted(set(k for c in selected for k in c['regionsMs']))
        groups[name] = dict(count=len(selected),
                            regionsMs={key: chain.stats([c['regionsMs'].get(key, 0) for c in selected]) for key in keys},
                            modelPlansMs=chain.stats([c['modelPlansMs'] for c in selected]))
    native = defaultdict(list)
    open_calls = {}
    for r in raw['frameChain']['rows']:
        if r[1] in ['completion-get-error-start', 'completion-delete-sync-start']:
            key = r[1][:-6]
            assert key not in open_calls
            open_calls[key] = r
        if r[1] in ['completion-get-error-end', 'completion-delete-sync-end']:
            key = r[1][:-4]
            start = open_calls.pop(key)
            assert r[2] == start[2] and r[0] >= start[0]
            native[key+('/main' if r[2] == 0 else '/animation')].append(r[0]-start[0])
    assert not open_calls
    assert set(native) == {name+'/'+kind for name in ['completion-get-error', 'completion-delete-sync'] for kind in ['main', 'animation']}
    assert len(native['completion-get-error/main']) == len(native['completion-delete-sync/main']) == 602
    assert len(native['completion-get-error/animation']) == len(native['completion-delete-sync/animation']) == groups['withAnimation']['count']
    return dict(chain=result, regions=groups, nativeCallsMs={k: chain.stats(v) for k, v in native.items()},
                cycles=costs, qualification='NOT_RUN', interpretation='CPU submission/validation; yields excluded. Separate diagnostic instrumentation, not comparable to uninstrumented qualification.')


if __name__ == '__main__':
    raw = chain.read(RAW)
    result = analyze(raw)
    negative = []
    cid = result['cycles'][0]['candidate']
    for name, mutate in [
        ('missing-region', lambda r: r['frameChain']['rows'].pop(next(i for i, e in enumerate(r['frameChain']['rows']) if e[2] == cid and e[1] == 'phase-controller-demand'))),
        ('misordered-region', lambda r: next(e for e in r['frameChain']['rows'] if e[2] == cid and e[1] == 'phase-controller-demand').__setitem__(1, 'phase-resource-retention')),
        ('missing-native-end', lambda r: r['frameChain']['rows'].pop(next(i for i, e in enumerate(r['frameChain']['rows']) if e[1] == 'completion-get-error-end'))),
        ('wrong-native-owner', lambda r: next(e for e in r['frameChain']['rows'] if e[1] == 'completion-get-error-end').__setitem__(2, 999999)),
    ]:
        damaged = copy.deepcopy(raw); mutate(damaged)
        try:
            analyze(damaged)
        except (AssertionError, KeyError):
            negative.append(name)
        else:
            raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    result['identity'] = 'n08-ordinary-frame-preparation-analysis/1'
    result['negativeControls'] = negative
    result['bindings'] = {str(p): chain.sha(p) for p in [RAW, Path(__file__), Path(spec.origin), ROOT/'docs/development/contracts/N08-ORDINARY-FRAME-PREPARATION.json']}
    output = BASE/'ordinary-frame-preparation-analysis.json'
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(output), regions={k:{n:round(v['mean'],4) for n, v in g['regionsMs'].items()} for k,g in result['regions'].items()},
                          nativeCallsMs=result['nativeCallsMs'], negativeControls=negative), indent=2))
