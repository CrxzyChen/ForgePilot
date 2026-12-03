"""Regression tests for the amended measurement decision, not product qualification."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import unittest


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


evaluator = module('memory_evaluator', 'evaluate-r16-memory-lifecycle.py')
collector = module('memory_collector', 'run-r16-memory-lifecycle.py')
MIB = evaluator.MIB


def fixture():
    def process(pid, name, size):
        return {'pid': pid, 'name': name, 'snapshotBirth': str(pid), 'birthFileTime100ns': str(pid),
                'status': 'MEASURED', 'rssBytes': size, 'privateBytes': size // 2}
    def tree(native=False):
        owners = [process(1, 'electron.exe', 200 * MIB), process(2, 'electron.exe', 100 * MIB)]
        if native:
            owners += [process(3, 'game-runtime.exe', MIB), process(4, 'ui-runtime-v2.exe', MIB)]
        return {'rootPid': 1, 'rootBirth': '1', 'status': 'MEASURED', 'uncertainAncestry': [],
                'processes': owners, 'rssBytes': sum(p['rssBytes'] for p in owners),
                'privateBytes': sum(p['privateBytes'] for p in owners)}
    rows = []
    for index in range(39):
        dpi, final = evaluator.DPIS[index % 3], evaluator.DPIS[(index + 1) % 3]
        rows.append({'cycle': index, 'parent': {'pid': 1, 'creationTime': 1}, 'token': f'session:{index}',
            'dpi': dpi, 'liveTransitionDpi': final, 'closeMs': 50, 'completedFrames': 120,
            'committedTicks': 130, 'firstTick': 0, 'lastTick': 130,
            'frames': [{'frame': i, 'dpi': dpi if i < 60 else final, 'captureSha256': f'hash{i}'} for i in range(120)],
            'audioReady': {'liveCursors': 32, 'contexts': [{}], 'starts': (index + 1) * 32, 'decodes': 4,
                           'resourceRequests': (index + 1) * 4, 'wavHashes': (index + 1) * 8},
            'audioClosed': {'liveCursors': 0, 'contexts': [], 'starts': (index + 1) * 32, 'stops': (index + 1) * 32},
            'retiredObserver': {'width': 0, 'height': 0}, 'closedFonts': [],
            'beforeCloseTree': tree(True), 'afterCloseTree': tree(),
            'afterCloseMain': {'heapUsed': 20 * MIB, 'heapTotal': 50 * MIB}})
    return rows


def grow(row, mib, owner=0, field='rssBytes'):
    tree = row['afterCloseTree']
    tree['processes'][owner][field] += mib * MIB
    tree[field] += mib * MIB


class AmendmentTests(unittest.TestCase):
    def setUp(self):
        self.rows = fixture()
        self.manifest = {'identity': evaluator.IDENTITY, 'contractSha256': evaluator.digest(evaluator.CONTRACT),
                         'warmupCycles': 9, 'measuredCycles': 30}

    def evaluate(self):
        return evaluator.evaluate(self.rows, self.manifest)

    def test_stable_data_cannot_pass_uncalibrated_qualification(self):
        result = self.evaluate()
        self.assertEqual(result['observedResourceAndWorkChecks'], 'PASS')
        self.assertEqual(result['status'], 'REVIEW_REQUIRED')
        self.assertEqual(result['qualification'], 'NOT_RUN')
        self.assertEqual(result['peak']['verdict'], 'NOT_RUN')
        self.assertEqual(result['measuredCycles'], 30)

    def test_32_mib_plateau_alert_is_not_failure(self):
        for row in self.rows[3:]:
            grow(row, 80)
        result = self.evaluate()
        self.assertEqual(result['rssAlert']['status'], 'ALERT')
        self.assertEqual(result['failures'], [])
        self.assertEqual(result['trends']['dpi:1:treeRssMiB']['slopeMiBPerReopen'], 0)

    def test_same_dpi_grouping_removes_scale_steps(self):
        for row in self.rows:
            grow(row, row['liveTransitionDpi'] * 100)
        result = self.evaluate()
        for dpi in evaluator.DPIS:
            t = result['trends'][f'dpi:{dpi}:treeRssMiB']
            self.assertEqual(t['count'], 10)
            self.assertEqual(t['slopeMiBPerReopen'], 0)

    def test_linear_growth_is_reported_in_actual_cycle_units(self):
        for row in self.rows:
            grow(row, row['cycle'])
        for dpi in evaluator.DPIS:
            self.assertEqual(self.evaluate()['trends'][f'dpi:{dpi}:treeRssMiB']['slopeMiBPerReopen'], 1)

    def test_process_growth_not_hidden_by_aggregate_cancellation(self):
        for row in self.rows:
            grow(row, row['cycle'])
            grow(row, -row['cycle'], owner=1)
        result = self.evaluate()['trends']
        self.assertEqual(result['dpi:1:treeRssMiB']['slopeMiBPerReopen'], 0)
        self.assertEqual(result['dpi:1:process:1:1:rssMiB']['slopeMiBPerReopen'], 1)

    def test_private_commit_is_not_labelled_private_rss(self):
        for row in self.rows:
            grow(row, row['cycle'] * 2, field='privateBytes')
        result = self.evaluate()['trends']
        self.assertEqual(result['dpi:1:treePrivateCommitMiB']['slopeMiBPerReopen'], 2)
        self.assertEqual(result['dpi:1:treeRssMiB']['slopeMiBPerReopen'], 0)

    def test_legacy_data_cannot_be_relabelled_new_qualification(self):
        result = evaluator.evaluate(self.rows[:30])
        self.assertEqual(result['scope'], 'LEGACY_DIAGNOSTIC_ONLY')
        self.assertEqual(result['warmupCycles'], 0)
        self.assertEqual(result['measuredCycles'], 30)
        self.assertEqual(result['qualification'], 'NOT_RUN')

    def test_incomplete_or_adaptively_warmed_run_fails(self):
        self.rows.pop()
        self.assertEqual(self.evaluate()['status'], 'FAIL')
        self.rows = fixture()
        self.manifest['warmupCycles'] = 12
        self.assertEqual(self.evaluate()['status'], 'FAIL')

    def test_wrong_contract_and_wrong_identity_fail(self):
        self.manifest['contractSha256'] = 'wrong'
        self.assertEqual(self.evaluate()['status'], 'FAIL')
        self.manifest['identity'] = 'wrong'
        self.assertEqual(self.evaluate()['status'], 'FAIL')

    def test_observed_resource_and_deadline_failures_remain_hard(self):
        mutations = [lambda r: r['audioClosed'].update(liveCursors=1),
            lambda r: r['audioClosed'].update(contexts=[{}]),
            lambda r: r['closedFonts'].append({'family': 'NativeUiPinned_test'}),
            lambda r: r['retiredObserver'].update(width=1), lambda r: r.update(closeMs=2001),
            lambda r: r['afterCloseTree']['processes'][1].update(name='ui-runtime-v2.exe')]
        for mutation in mutations:
            with self.subTest(mutation=mutation):
                self.rows = fixture()
                mutation(self.rows[0])
                self.assertEqual(self.evaluate()['status'], 'FAIL')

    def test_missing_observation_identity_or_aggregate_fails(self):
        mutations = [lambda r: r['afterCloseTree'].update(status='NOT_RUN'),
            lambda r: r['parent'].update(creationTime=2),
            lambda r: r['afterCloseTree'].update(rootBirth='new'),
            lambda r: r['afterCloseTree'].update(privateBytes=float('nan')),
            lambda r: r['afterCloseTree'].update(rssBytes=1),
            lambda r: r['afterCloseTree']['processes'][0].update(snapshotBirth='other')]
        for mutation in mutations:
            with self.subTest(mutation=mutation):
                self.rows = fixture()
                mutation(self.rows[10])
                self.assertEqual(self.evaluate()['status'], 'FAIL')

    def test_sampled_peak_breach_fails_even_with_flat_growth(self):
        for row in self.rows:
            grow(row, 1300)
        self.assertEqual(self.evaluate()['peak']['verdict'], 'FAIL')

    def test_frame_and_tick_reductions_fail(self):
        self.rows[10]['frames'][1]['captureSha256'] = self.rows[10]['frames'][0]['captureSha256']
        self.rows[10]['committedTicks'] = 119
        self.assertEqual(self.evaluate()['status'], 'FAIL')

    def test_evaluation_never_mutates_original_data(self):
        original = deepcopy(self.rows)
        self.evaluate()
        self.assertEqual(self.rows, original)

    def test_specialization_preserves_original_and_rejects_drift(self):
        source = collector.ORIGINAL.read_text(encoding='utf8')
        digest = collector.sha(collector.ORIGINAL)
        generated, patches = collector.specialize(source, Path('manifest.json'), Path('collector.ts'))
        self.assertEqual(collector.sha(collector.ORIGINAL), digest)
        self.assertIn('cycle<39', generated)
        self.assertIn('assert.equal(records.observations, 79);', generated)
        self.assertIn('for(let frame=0;frame<120;frame++)', generated)
        self.assertIn("assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE')", generated)
        self.assertIn("assert.deepEqual(retiredObserver,{width:0,height:0})", generated)
        self.assertIn('assert.equal(audioReady.decodes,4)', generated)
        self.assertTrue(patches)
        with self.assertRaises(ValueError):
            collector.specialize(source.replace('cycle<30', 'cycle<29'), Path('m'), Path('c'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
