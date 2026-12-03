"""Negative controls exercise retained input corruption, never new measurements."""
import copy
import importlib.util
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location('owners', Path(__file__).with_name('review-r16-memory-owners.py'))
R = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(R)
BASE = R.ROOT / 'artifacts/engine-functional/r16-memory-observer-pair/matrix-kUhTDd/pair-1-on'


class OwnerControls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = R.read(BASE / 'cycles.json')

    def changed(self):
        return copy.deepcopy(self.original)

    def test_order_and_warmup_required(self):
        for rows in (self.original[9:], list(reversed(self.original))):
            with self.assertRaisesRegex(ValueError, '39 cycles'):
                R.review_cycles(rows)

    def test_duplicate_native_identity(self):
        c = self.changed()
        c[9]['afterCloseTree']['processes'].append(copy.deepcopy(c[9]['afterCloseTree']['processes'][0]))
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            R.review_cycles(c)

    def test_incoherent_sum(self):
        c = self.changed()
        c[9]['afterCloseTree']['rssBytes'] += 1
        with self.assertRaisesRegex(ValueError, 'Incoherent'):
            R.review_cycles(c)

    def test_root_identity_changed(self):
        c = self.changed()
        c[9]['afterCloseTree']['rootBirth'] += '0'
        with self.assertRaisesRegex(ValueError, 'Changed parent'):
            R.review_cycles(c)

    def test_unverified_or_uncertain_tree(self):
        for mutation in ('birth', 'ancestry', 'status'):
            c = self.changed()
            t = c[9]['afterCloseTree']
            if mutation == 'birth':
                t['processes'][0]['snapshotBirth'] += '0'
            elif mutation == 'ancestry':
                t['uncertainAncestry'].append({'pid': 1})
            else:
                t['status'] = 'UNAVAILABLE'
            with self.assertRaises(ValueError):
                R.review_cycles(c)

    def test_boolean_and_negative_counter_rejected(self):
        for value in (True, -1, float('nan')):
            for field in ('native', 'main', 'renderer'):
                c = self.changed()
                if field == 'native':
                    c[9]['afterCloseTree']['processes'][0]['rssBytes'] = value
                elif field == 'main':
                    c[9]['afterCloseMain']['heapUsed'] = value
                else:
                    c[9]['rendererHeap']['used'] = value
                with self.assertRaises(ValueError):
                    R.review_cycles(c)

    def test_pid_reuse_is_distinct_and_cannot_decompose(self):
        c = self.changed()
        pid = c[9]['afterCloseTree']['processes'][1]['pid']
        for row in c[24:]:
            for p in row['afterCloseTree']['processes']:
                if p['pid'] == pid:
                    p['birthFileTime100ns'] = p['snapshotBirth'] = str(int(p['birthFileTime100ns']) + 10000000)
        g = R.review_cycles(c)['groups'][0]
        cohorts = [p for p in g['cohorts'] if p['pid'] == pid]
        self.assertEqual(len(cohorts), 2)
        self.assertTrue(all(p['metrics']['rssBytes']['missingCycles'] for p in cohorts))
        self.assertEqual(g['endpointDecomposition']['rssBytes']['status'], 'UNAVAILABLE_CHANGED_COHORT_SET')

    def test_missing_process_never_zero_filled(self):
        c = self.changed()
        t = c[11]['afterCloseTree']  # final DPI 1
        p = t['processes'].pop()
        for f in ('rssBytes', 'privateBytes'):
            t[f] -= p[f]
        g = R.review_cycles(c)['groups'][0]
        cohort = next(k for k in g['cohorts'] if k['pid'] == p['pid'])
        self.assertEqual(cohort['metrics']['rssBytes']['missingCycles'], [11])
        self.assertEqual(len(cohort['metrics']['rssBytes']['samples']), 9)
        self.assertEqual(g['endpointDecomposition']['rssBytes']['cohorts'], [])

    def test_creation_mismatch_does_not_label_by_pid(self):
        c = self.changed()
        pid = c[11]['afterCloseTree']['processes'][1]['pid']
        next(m for m in c[11]['afterClose'] if m['pid'] == pid)['creationTime'] += 0.001
        cohort = next(k for k in R.review_cycles(c)['groups'][0]['cohorts'] if k['pid'] == pid)
        self.assertIsNone(cohort['label'])
        self.assertEqual(cohort['roleObservations'][0]['status'], 'UNMATCHED')
        self.assertTrue(cohort['metrics']['rssBytes']['completeTenPoints'])

    def test_ambiguous_and_conflicting_labels_stay_explicit(self):
        for mutation in ('ambiguous', 'conflicting'):
            c = self.changed()
            m = c[11]['afterClose'][0]
            if mutation == 'ambiguous':
                c[11]['afterClose'].append(copy.deepcopy(m))
            else:
                m['type'] = 'GPU'
            p = next(p for p in R.review_cycles(c)['groups'][0]['cohorts'] if p['pid'] == m['pid'])
            self.assertIsNone(p['label'])
            self.assertEqual(p['labelStatus'], 'INCOMPLETE_LABEL' if mutation == 'ambiguous' else 'CONFLICTING_LABELS')

    def test_real_reopen_denominator_and_distinct_heap_metrics(self):
        s = R.series([{'cycle': c} for c in range(9, 39, 3)], [c * R.MIB for c in range(9, 39, 3)])
        self.assertEqual(s['slopeMiBPerReopen'], 1)
        self.assertEqual(s['medianGrowthMiB'], 21)
        g = R.review_cycles(self.original)['groups'][0]
        self.assertEqual(set(g['mainHeap']), {'heapUsed', 'heapTotal', 'external', 'arrayBuffers'})
        self.assertEqual(set(g['rendererHeapApproximate']), {'used', 'total'})
        for f in ('rssBytes', 'privateBytes'):
            d = g['endpointDecomposition'][f]
            self.assertEqual(d['aggregateDeltaBytes'], sum(p['deltaBytes'] for p in d['cohorts']))

    def test_original_work_failure_cannot_pass_review(self):
        spec = importlib.util.spec_from_file_location('original_evaluator', Path(__file__).with_name('evaluate-r16-memory-lifecycle.py'))
        evaluator = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(evaluator)
        c = self.changed()
        c[9]['completedFrames'] = 119
        with self.assertRaisesRegex(ValueError, 'Original resource/work'):
            R.verify_original(evaluator, c, R.read(BASE / 'method.json'), R.read(BASE / 'resource-audit.json'), R.review_cycles(c))

    def test_heap_used_above_capacity_rejected(self):
        for location, used, total in [('afterCloseMain', 'heapUsed', 'heapTotal'), ('rendererHeap', 'used', 'total')]:
            c = self.changed()
            c[9][location][used] = c[9][location][total] + 1
            with self.assertRaisesRegex(ValueError, 'exceeds capacity'):
                R.review_cycles(c)

    def test_median_growths_are_not_an_additive_decomposition(self):
        rows = [{'cycle': i * 3} for i in range(10)]
        a, b = [0, 0, 100] + [100] * 7, [100, 0, 0] + [100] * 7
        aggregate = R.series(rows, [x + y for x, y in zip(a, b)])
        self.assertNotEqual(aggregate['medianGrowthMiB'],
                            R.series(rows, a)['medianGrowthMiB'] + R.series(rows, b)['medianGrowthMiB'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
