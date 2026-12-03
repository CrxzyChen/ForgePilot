"""Versioned specialization preserves every v1 comparison and failure rule."""
import hashlib
from pathlib import Path

import r16_bounded_trend_admission as original
import r16_process_lifecycle as lifecycle

ORIGINAL_SHA256 = 'bce1fcf143b1a5c71073159ea6aabfed3d2290eb732c77d9b295c6e02d40109e'
original_path = Path(original.__file__)
original.require(hashlib.sha256(original_path.read_bytes()).hexdigest() == ORIGINAL_SHA256, 'V1_IMPLEMENTATION_CHANGED')
source = original_path.read_text(encoding='utf-8')
for name in ('r16-bounded-trend-result', 'r16-bounded-trend-input', 'r16-trend-calibration', 'r16-trend-run'):
    source = source.replace(name + '/1', name + '/2')
edits = [
    ('R16-BOUNDED-TREND-ADMISSION-v1.json', 'R16-BOUNDED-TREND-ADMISSION-v2.json'),
    ('errors=[], qualification=', 'errors=[], lifecycleComparisons=[], qualification='),
    ("                window = reference.review_cycles(cycles)",
     "                window = reference.review_cycles(cycles)\n                lifetime = lifecycle.load(run, cycles, reader, context_hash)"),
    ("                        require(series['completeTenPoints'], 'INCOMPLETE_PROCESS_COHORT')",
     """                        if not series['completeTenPoints']:
                            require(owner != 'tree', 'INCOMPLETE_PROCESS_COHORT')
                            proof = lifecycle.retirement(lifetime, (series['pid'], series['birth']))
                            result['lifecycleComparisons'].append(dict(phase=phase, role=role, repetition=repetition,
                                dpi=group['dpi'], metric=group['metric'], owner=owner,
                                samples=series['samples'], missingCycles=series['missingCycles'],
                                slopeMiBPerReopen=None, medianGrowthMiB=None, retirement=proof))
                            continue"""),
    ('for p in [Path(__file__), CONTRACT, Path(reference.__file__)]:',
     'for p in [Path(__file__), CONTRACT, Path(reference.__file__), original_path, original.CONTRACT, Path(lifecycle.__file__)]:'),
]
for before, after in edits:
    original.require(source.count(before) == 1, 'V1_SPECIALIZATION_MISMATCH:' + before)
    source = source.replace(before, after)
exec(compile(source, __file__, 'exec'), globals())
