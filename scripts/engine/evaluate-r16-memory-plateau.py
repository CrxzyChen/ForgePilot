"""Describe fixed extended blocks without changing the original9+30 evaluator."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-PLATEAU-DIAGNOSTIC.json'
ORIGINAL = ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py'
spec = importlib.util.spec_from_file_location('memory_amendment', ORIGINAL)
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)


def evaluate(cycles, manifest):
    contract = json.loads(CONTRACT.read_text(encoding='utf8'))
    assert contract['workload']['totalCycles'] == 99 and len(cycles) == 99
    assert manifest['plateauIdentity'] == contract['identity']
    assert manifest['plateauContractSha256'] == original.digest(CONTRACT)
    # No cycles are removed from the full workload assertion pass. The separate
    # first39 assessment preserves the approved warmup and observation horizon.
    full = original.evaluate(cycles)
    prefix_method = dict(identity=original.IDENTITY, contractSha256=original.digest(original.CONTRACT),
                         warmupCycles=9, measuredCycles=30)
    prefix = original.evaluate(cycles[:39], prefix_method)
    blocks = []
    for first, last in contract['workload']['diagnosticBlocks']:
        rows = cycles[first:last + 1]
        series = {}
        for dpi in original.DPIS:
            selected = [c for c in rows if c['liveTransitionDpi'] == dpi]
            assert len(selected) == 10
            metrics = {
                'treeRssMiB': lambda c: c['afterCloseTree']['rssBytes'],
                'treePrivateCommitMiB': lambda c: c['afterCloseTree']['privateBytes'],
                'mainHeapUsedMiB': lambda c: c['afterCloseMain']['heapUsed'],
                'mainHeapCapacityMiB': lambda c: c['afterCloseMain']['heapTotal'],
            }
            owners = {(p['pid'], p['birthFileTime100ns']) for c in selected
                      for p in c['afterCloseTree']['processes']}
            for pid, birth in sorted(owners):
                for field, label in [('rssBytes', 'rss'), ('privateBytes', 'privateCommit')]:
                    metrics[f'process:{pid}:{birth}:{label}MiB'] = lambda c, pid=pid, birth=birth, field=field: next(
                        (p[field] for p in c['afterCloseTree']['processes']
                         if (p['pid'], p['birthFileTime100ns']) == (pid, birth)), None)
            for label, value in metrics.items():
                points = [{'cycle': c['cycle'], 'value': value(c) / original.MIB}
                          for c in selected if original.number(value(c))]
                missing = [c['cycle'] for c in selected if not original.number(value(c))]
                series[f'dpi:{dpi}:{label}'] = dict(original.trend(points), missingCycles=missing) if points else {
                    'count': 0, 'missingCycles': missing, 'verdict': 'NOT_RUN'}
        blocks.append(dict(firstCycle=first, lastCycle=last, series=series))
    failures = full['failures'] + ['original39: ' + f for f in prefix['failures']]
    return dict(identity=contract['identity'], status='FAIL' if failures else 'REVIEW_REQUIRED',
                observedResourceAndWorkChecks='FAIL' if failures else 'PASS', qualification='NOT_RUN',
                failures=failures, cycles=99, warmupCycles=9, measuredCycles=90,
                fullWorkload=full, original39Prefix=prefix, fixedBlocks=blocks,
                limits=contract['decision'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cycles', type=Path)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    result = evaluate(json.loads(args.cycles.read_text(encoding='utf8')),
                      json.loads(args.manifest.read_text(encoding='utf8')))
    result['hashes'] = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                        for p in [Path(__file__), ORIGINAL, CONTRACT, args.cycles, args.manifest]}
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], output=str(args.output))))
    raise SystemExit(1 if result['status'] == 'FAIL' else 0)
