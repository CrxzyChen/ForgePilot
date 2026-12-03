"""Adversarial controls for reference review, using the retained raw observations."""
import copy
import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location('reference_review', Path(__file__).with_name('review-r16-memory-reference.py'))
REVIEW = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(REVIEW)
BASE = REVIEW.ROOT / 'artifacts/engine-functional/r16-bounded-timeline/matrix-aszTsF'


class ReferenceControls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = [REVIEW.read(BASE / f'repetition-{i}/cycles.json') for i in (1, 2, 3)]
        cls.windows = [REVIEW.review_cycles(c) for c in cls.original]

    def test_all_actual_cycles_and_three_independent_parents(self):
        self.assertEqual(len(self.windows), 3)
        self.assertTrue(all(w['warmupCyclesRetained'] == 9 and w['measuredCycles'] == 30 for w in self.windows))
        self.assertEqual(sum(len(g['aggregate']['samples']) for w in self.windows for g in w['groups']), 180)

    def test_no_tolerance_from_positive_observed_drift(self):
        d = REVIEW.decision(self.windows, [])
        self.assertTrue(d['recurrentPositiveAggregateGroups'])
        self.assertIsNone(d['numericTolerance'])
        self.assertFalse(d['formalAdmission'])
        self.assertEqual(d['qualification'], 'NOT_RUN')

    def test_zero_and_negative_trends_cannot_authorize_pass(self):
        for step in (0, -REVIEW.MIB):
            rows = [{'cycle': i * 3} for i in range(10)]
            flat = REVIEW.series(rows, [100 * REVIEW.MIB + step * i for i in range(10)])
            windows = copy.deepcopy(self.windows)
            for w in windows:
                for g in w['groups']:
                    g['aggregate'] = flat
            d = REVIEW.decision(windows, [])
            self.assertEqual(d['recurrentPositiveAggregateGroups'], [])
            self.assertEqual(d['status'], 'INSUFFICIENT_BASIS_FOR_NUMERIC_TOLERANCE')
            self.assertIsNone(d['numericTolerance'])

    def test_actual_reopen_indices_not_dpi_group_indices(self):
        points = REVIEW.series([{'cycle': c} for c in range(9, 39, 3)],
                               [c * REVIEW.MIB for c in range(9, 39, 3)])
        self.assertEqual(points['slopeMiBPerReopen'], 1)
        self.assertEqual(points['medianGrowthMiB'], 21)

    def test_missing_owner_is_never_zero_filled(self):
        points = REVIEW.series([{'cycle': c} for c in range(9, 39, 3)],
                               [REVIEW.MIB] + [None] * 9)
        self.assertEqual(points['samples'], [{'cycle': 9, 'valueMiB': 1}])
        self.assertEqual(points['missingCycles'], list(range(12, 39, 3)))
        self.assertIsNone(points['medianGrowthMiB'])
        self.assertIsNone(points['slopeMiBPerReopen'])
        self.assertFalse(points['completeTenPoints'])

    def test_pid_reuse_remains_two_cohorts(self):
        cycles = copy.deepcopy(self.original[0])
        selected = cycles[9]['afterCloseTree']['processes'][1]
        pid, birth = selected['pid'], selected['birthFileTime100ns']
        for c in cycles[24:]:
            for p in c['afterCloseTree']['processes']:
                if p['pid'] == pid:
                    p['birthFileTime100ns'] = p['snapshotBirth'] = birth + '0'
        g = REVIEW.review_cycles(cycles)['groups'][0]
        owners = [p for p in g['processes'] if p['pid'] == pid]
        self.assertEqual(len(owners), 2)
        self.assertTrue(all(p['missingCycles'] and not p['completeTenPoints'] for p in owners))

    def test_no_dropped_warmup_or_reordered_cycles(self):
        for cycles in (self.original[0][9:], list(reversed(self.original[0]))):
            with self.assertRaisesRegex(ValueError, '39 cycles'):
                REVIEW.review_cycles(cycles)

    def test_duplicate_owner_or_incoherent_sum_rejected(self):
        for mode in ('duplicate', 'sum'):
            cycles = copy.deepcopy(self.original[0])
            tree = cycles[15]['afterCloseTree']
            if mode == 'duplicate':
                tree['processes'].append(copy.deepcopy(tree['processes'][0]))
            else:
                tree['rssBytes'] += 1
            with self.assertRaises(ValueError):
                REVIEW.review_cycles(cycles)

    def test_repeated_parent_cannot_be_three_repetitions(self):
        with self.assertRaisesRegex(ValueError, 'Repeated parent'):
            REVIEW.decision([self.windows[0]] * 3, [])

    def test_source_drift_is_separate_from_raw_integrity(self):
        historical = REVIEW.decision(self.windows, [{'path': 'changed source'}])
        current = REVIEW.decision(self.windows, [])
        self.assertEqual(historical['sourceApplicability'], 'HISTORICAL_SOURCE_DRIFT')
        self.assertEqual(current['sourceApplicability'], 'RECORDED_SOURCES_MATCH')
        self.assertEqual(historical['recurrentPositiveAggregateGroups'], current['recurrentPositiveAggregateGroups'])
        self.assertEqual(current['qualification'], historical['qualification'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
