"""Guard full-window composition against false peak/qualification passes."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('full_timeline', Path(__file__).with_name('run-r16-memory-timeline-lifecycle.py'))
full = importlib.util.module_from_spec(spec)
spec.loader.exec_module(full)


class FullTimelineTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.arm = {'raw': str(self.root), 'timeline': str(self.root / 'timeline.json'), 'rootPid': 1, 'rootBirth': '123'}
        self.boundary = {'cycles': 39, 'warmupCycles': 9, 'measuredCycles': 30,
            'scope': 'NEW_METHOD_COLLECTION', 'observedResourceAndWorkChecks': 'PASS', 'qualification': 'NOT_RUN',
            'closeMaxMs': 50, 'rssAlert': {'status': 'ALERT'}}
        self.timeline = {'identity': 'r16-owned-memory-timeline/2', 'rootPid': 1, 'rootBirth': '123',
            'qualification': 'NOT_RUN', 'sampledTreeRssPeak': {'bytes': 1000 * 1048576},
            'coverage': 'COMPLETE_SAMPLED_WINDOW', 'status': 'PASS', 'completion': 'EXPLICIT_STOP',
            'completeSamples': 6400, 'unavailableSamples': 0, 'skippedSlots': 0, 'lateSamples': 0,
            'overlongSamples': 0, 'identityFailures': 0, 'changedInputs': [],
            'observerCpuMs': 2000, 'elapsedMs': 640000}

    def assess(self):
        (self.root / 'memory-assessment.json').write_text(json.dumps(self.boundary))
        Path(self.arm['timeline']).write_text(json.dumps(self.timeline))
        return full.assess(self.arm)

    def test_valid_sampled_window_is_never_whole_memory_qualification(self):
        result = self.assess()
        self.assertEqual(result['status'], 'REVIEW_REQUIRED')
        self.assertEqual(result['sampledLifecyclePeak']['verdict'], 'PASS_SAMPLED_LIFECYCLE_WINDOW')
        self.assertEqual(result['qualification'], 'NOT_RUN')
        self.assertEqual(result['trendCalibration'], 'NOT_RUN')
        self.assertEqual(result['rssAlert']['status'], 'ALERT')

    def test_budget_breach_still_fails_with_missing_coverage(self):
        self.timeline['sampledTreeRssPeak']['bytes'] = 1537 * 1048576
        self.timeline['coverage'] = 'NOT_RUN'
        self.assertEqual(self.assess()['sampledLifecyclePeak']['verdict'], 'FAIL')

    def test_incomplete_inconsistent_or_changed_coverage_cannot_pass(self):
        original = deepcopy(self.timeline)
        for field, value in [('coverage', 'NOT_RUN'), ('completeSamples', 0), ('unavailableSamples', 1),
            ('skippedSlots', 1), ('lateSamples', 1), ('overlongSamples', 1), ('identityFailures', 1),
            ('changedInputs', ['changed']), ('sampledTreeRssPeak', None), ('completion', 'TIMEOUT')]:
            with self.subTest(field=field):
                self.timeline = {**deepcopy(original), field: value}
                result = self.assess()
                self.assertEqual(result['status'], 'FAIL')
                self.assertEqual(result['sampledLifecyclePeak']['verdict'], 'NOT_RUN')

    def test_nonfinite_negative_and_boolean_peak_rejected(self):
        for value in [float('nan'), float('inf'), -1, True]:
            with self.subTest(value=value), self.assertRaises(AssertionError):
                self.timeline['sampledTreeRssPeak']['bytes'] = value
                self.assess()

    def test_wrong_identity_short_or_legacy_workload_rejected(self):
        self.timeline['rootBirth'] = 'other'
        with self.assertRaises(AssertionError): self.assess()
        self.timeline['rootBirth'] = '123'
        self.boundary['cycles'] = 3
        with self.assertRaises(AssertionError): self.assess()
        self.boundary['cycles'] = 39
        self.boundary['scope'] = 'LEGACY_DIAGNOSTIC_ONLY'
        with self.assertRaises(AssertionError): self.assess()

    def test_generated_controller_and_full_workload_preserve_hard_assertions(self):
        original_hash = full.sha(full.CONTROL)
        full.controller(self.root)
        method = json.loads((self.root / 'controller-method.json').read_text())
        self.assertEqual(len(method['patches']), 3)
        arm = self.root / 'on'; arm.mkdir()
        generated = full.prepare(arm, 'on').read_text(encoding='utf8')
        for code in ['cycle<39', 'frame<120', 'assert.equal(records.observations, 79)',
                     "assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE')", 'assert.equal(audioReady.decodes,4)',
                     "assert.deepEqual(retiredObserver,{width:0,height:0})", "await timelineFence('timeline-stopped')"]:
            self.assertIn(code, generated)
        self.assertEqual(full.sha(full.CONTROL), original_hash)


if __name__ == '__main__':
    unittest.main(verbosity=2)
