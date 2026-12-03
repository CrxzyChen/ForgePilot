"""Run the inactive numeric proposal, or identify gaps in existing R18 durations.

--manifest accepts a hash-bound `samples` JSONL reference plus the fields in
memory-long-window-numeric-input/1. It never activates the proposed policy.
--legacy-matrix preserves original functional acceptance and names only the
missing inputs; it does not upsample, invent precise births or rerun actors.
"""
import argparse
import hashlib
import json
from pathlib import Path
from statistics import median
import tempfile

import memory_long_window_v3 as evaluator
import memory_profile_v3
import r16_bounded_trend_admission as binding

ROOT = Path(__file__).resolve().parents[2]
PROPOSAL = ROOT/'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3-PROPOSAL.json'
CONTRACT = ROOT/'docs/testing/MEMORY-v3-LONG-WINDOW-SUBCHECK.json'


def ref(path):
    path = Path(path).resolve()
    return dict(path=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def jsonl(reader, reference):
    reader.bind(reference, parse=False)
    return [json.loads(line) for line in (reader.root/reference['path']).read_text(encoding='utf-8-sig').splitlines()]


def legacy(reader, matrix_path):
    matrix_ref = ref(matrix_path); matrix = reader.bind(matrix_ref)
    binding.require(matrix['identity'] == 'r18-six-host-preset-functional-durations/1', 'LEGACY_MATRIX_IDENTITY')
    binding.require(len(matrix['cells']) == 6 and {(c['host'], c['preset']) for c in matrix['cells']} ==
                    {(h, p) for h in ('Studio', 'Player') for p in ('mixed', '3d', '2d')}, 'LEGACY_CELL_COVERAGE')
    cells = []
    for cell in matrix['cells']:
        raw = reader.bind(cell['raw'])
        if cell['host'] == 'Studio':
            binding.require(len(raw['rows']) == 1 and raw['rows'][0]['preset'] == cell['preset'], 'LEGACY_RAW_SCOPE')
            raw = raw['rows'][0]
        path = Path(cell['raw']['path']).parent
        path = path/cell['preset']/'samples.jsonl' if cell['host'] == 'Studio' else path/'samples.jsonl'
        rows = jsonl(reader, dict(path=str(path), sha256=matrix['bindings'][str(path)]))
        binding.require(len(rows) == cell['samples'] == raw['samples'], 'LEGACY_SAMPLE_COUNT')
        intervals = [r for r in rows if r['label'] == 'interval']
        binding.require(len(intervals) == cell['scheduledIntervals'], 'LEGACY_INTERVAL_COUNT')
        times = [r['elapsedMs'] for r in intervals]
        binding.require(all(type(t) in (int, float) for t in times) and all(a < b for a, b in zip(times, times[1:])),
                        'LEGACY_INTERVAL_ORDER')
        precise = all(isinstance(p.get('birth'), str) and p['birth'].isascii() and p['birth'].isdecimal()
                      for r in rows for p in r['processes']['processes'] if p['status'] == 'MEASURED')
        cells.append(dict(host=cell['host'], preset=cell['preset'], raw=cell['raw'],
            samples=dict(path=str(path), sha256=matrix['bindings'][str(path)]), recordedSnapshots=len(rows),
            scheduledIntervals=len(intervals), medianIntervalMs=median(b-a for a, b in zip(times, times[1:])),
            nativeFiletimeBirthsPresent=precise, numericStatus='INCOMPLETE_EVIDENCE',
            missing=[dict(code='CONTINUOUS_NATIVE_TIMELINE', action='Use a separately validated100ms observer when the next source-changing candidate is qualified; old30second snapshots cannot fill missing slots.'),
                     dict(code='EXACT_NATIVE_OWNER_IDENTITIES', action='Record native PID/FILETIME100ns births; do not reconstruct low timestamp bits from legacy floating-point Unix seconds.'),
                     dict(code='FROZEN_COMPARABLE_STRATA_AND_WARMUP', action='Freeze original600frame warmup binding and comparable minute schedule with all original lifecycle events before collection; demonstrate30minute stratum span first.')],
            originalFunctionalStatus=matrix['status'], functionalEvidenceReclassified=False))
    return dict(identity='memory-v3-r18-legacy-compatibility/1', status='INCOMPLETE_FOR_PROPOSED_NUMERIC_PROFILE',
                matrix=matrix_ref, cells=cells, qualification='NOT_RUN', formalAdmission=False,
                policyActivated=False, newWorkloadRuns=0,
                next='Do not rerun six historical durations now. Finish method/source repair and observer validation first. Preserve existing functional case evidence; collect only the missing numerical obligations for an adopted profile and current candidate.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    choice = parser.add_mutually_exclusive_group(required=True)
    choice.add_argument('--manifest', type=Path)
    choice.add_argument('--legacy-matrix', type=Path)
    args = parser.parse_args(); reader = binding.Reader()
    proposal = reader.bind(ref(PROPOSAL))
    binding.require(proposal['status'] == 'PROPOSED_NOT_ACTIVE', 'PROPOSAL_STATUS')
    for path in [CONTRACT, Path(__file__), Path(evaluator.__file__), Path(memory_profile_v3.__file__), Path(binding.__file__)]:
        reader.bind(ref(path), parse=False)
    if args.legacy_matrix:
        result = legacy(reader, args.legacy_matrix)
    else:
        manifest_ref = ref(args.manifest); manifest = reader.bind(manifest_ref)
        profile = next(p for p in proposal['memoryEnvelopesMiB'] if p['scope'] == evaluator.SCOPES[manifest['host']])
        result = evaluator.evaluate(manifest, jsonl(reader, manifest['samples']), profile)
        result.update(manifest=manifest_ref, newWorkloadRuns=0)
    binding.require(reader.stable(), 'INPUT_CHANGED_DURING_EVALUATION')
    result.update(proposal=ref(PROPOSAL), contract=ref(CONTRACT), hashes=reader.hashes)
    base = ROOT/'artifacts/engine-functional/memory-v3-proposal'; base.mkdir(parents=True, exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix='long-evaluation-', dir=base))/'result.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(dict(result=str(target), status=result['status'], newWorkloadRuns=0, formalAdmission=False)))


if __name__ == '__main__': main()
