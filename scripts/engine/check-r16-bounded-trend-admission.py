"""Controlled admission fixtures; none of these values is a hardware calibration."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import r16_bounded_trend_admission as admission


class Controls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.context = {k: self.put(k+'.json', {'controlledFixture': k}) for k in
                        ['source', 'binary', 'hardware', 'runtime', 'fixture', 'observer', 'capacity']}
        self.context_hash = admission.digest(self.context)
        self.limits = [dict(dpi=dpi, metric=metric, slopeMiBPerReopen=0, medianGrowthMiB=0)
                       for dpi in (1, 1.5, 2) for metric in ('rssBytes', 'privateBytes')]
        self.basis = dict(identity='memory-retention-engineering-basis/1', status='JUSTIFIED',
            contextSha256=self.context_hash, usesQualificationResults=False,
            kind='INDEPENDENT_PLATFORM_AND_OWNER_CAPACITY', rationale='Controlled test only; not hardware evidence.',
            reviewedAtUnixNs=900, ceilings=copy.deepcopy(self.limits))
        self.runs = []
        for role in ['active', 'control', 'qualification']:
            for repetition in (1, 2, 3):
                index = len(self.runs)+1
                cycles = []
                for cycle in range(39):
                    processes = [dict(pid=index*10+j, parent=index*10, birthFileTime100ns=str(index*100+j),
                                      rssBytes=1048576, privateBytes=2097152) for j in (0, 1)]
                    cycles.append(dict(cycle=cycle, dpi=(1, 1.5, 2)[cycle%3],
                        liveTransitionDpi=(1, 1.5, 2)[(cycle+1)%3], afterCloseTree=dict(
                            rootPid=index*10, rootBirth=str(index*100), processes=processes,
                            rssBytes=2097152, privateBytes=4194304)))
                self.runs.append(dict(identity='r16-trend-run/1', role=role, repetition=repetition,
                    contextSha256=self.context_hash, startedAtUnixNs=1100 if role=='qualification' else 100,
                    endedAtUnixNs=1200 if role=='qualification' else 800, cyclesData=cycles))
        self.calibration = dict(identity='r16-trend-calibration/1', context=self.context,
                                frozenAtUnixNs=1000, limits=copy.deepcopy(self.limits))

    def put(self, name, value):
        p = self.root/name
        p.write_text(json.dumps(value), encoding='utf-8')
        return dict(path=name, sha256=hashlib.sha256(p.read_bytes()).hexdigest())

    def manifest(self):
        refs = []
        for i, r in enumerate(self.runs):
            row = {k:v for k,v in r.items() if k!='cyclesData'}
            row['cycles'] = self.put(f'cycles-{i}.json', r['cyclesData'])
            refs.append(self.put(f'run-{i}.json', row))
        calibration = dict(self.calibration, basis=self.put('basis.json', self.basis), references=refs[:6])
        return dict(identity='r16-bounded-trend-input/1', calibration=self.put('calibration.json', calibration),
                    qualificationRuns=refs[6:])

    def evaluate(self):
        return admission.evaluate(self.manifest(), admission.Reader(self.root))

    def test_complete_control_fixture_compares_all_processes_but_never_qualifies(self):
        r=self.evaluate()
        self.assertEqual(r['status'], 'WITHIN_DECLARED_TREND_LIMITS')
        self.assertEqual(r['independentParents'], 9)
        self.assertEqual(len(r['comparisons']), 9*6*3)
        self.assertFalse(r['formalAdmission']);self.assertEqual(r['qualification'], 'NOT_RUN')

    def test_missing_calibration_is_explicit(self):
        r=admission.evaluate(dict(identity='r16-bounded-trend-input/1', calibration=None), admission.Reader(self.root))
        self.assertEqual(r['status'], 'MISSING_CALIBRATION')

    def test_reference_drift_cannot_be_allowed_automatically(self):
        for row in self.runs[0]['cyclesData']:
            delta=row['cycle']*1024
            row['afterCloseTree']['processes'][0]['rssBytes']+=delta
            row['afterCloseTree']['rssBytes']+=delta
        self.assertEqual(self.evaluate()['status'], 'CALIBRATION_OUTSIDE_LIMITS')

    def test_qualification_excess_rejected(self):
        for row in self.runs[6]['cyclesData']:
            delta=row['cycle']*1024
            row['afterCloseTree']['processes'][0]['privateBytes']+=delta
            row['afterCloseTree']['privateBytes']+=delta
        self.assertEqual(self.evaluate()['status'], 'TREND_LIMIT_EXCEEDED')

    def test_aggregate_cancellation_does_not_hide_owner_growth(self):
        for row in self.runs[6]['cyclesData']:
            delta=row['cycle']*1024
            row['afterCloseTree']['processes'][0]['rssBytes']+=delta
            row['afterCloseTree']['processes'][1]['rssBytes']-=delta
        r=self.evaluate();self.assertEqual(r['status'], 'TREND_LIMIT_EXCEEDED')
        failed=[c for c in r['comparisons'] if c['exceeded']]
        self.assertTrue(failed);self.assertTrue(all(c['owner']!='tree' for c in failed))

    def test_missing_or_changed_basis_rejected(self):
        for status in ['REVIEW_REQUIRED', 'NOT_RUN']:
            self.basis['status']=status
            self.assertEqual(self.evaluate()['errors'], ['BASIS_UNRESOLVED'])

    def test_basis_cannot_use_qualification_or_wrong_context(self):
        self.basis['usesQualificationResults']=True
        self.assertEqual(self.evaluate()['errors'], ['BASIS_DEPENDENCE'])
        self.basis['usesQualificationResults']=False;self.basis['contextSha256']='f'*64
        self.assertEqual(self.evaluate()['errors'], ['BASIS_DEPENDENCE'])

    def test_frozen_limits_cannot_exceed_basis(self):
        self.calibration['limits'][0]['medianGrowthMiB']=1
        self.assertEqual(self.evaluate()['errors'], ['LIMIT_EXCEEDS_ENGINEERING_BASIS'])

    def test_negative_nonfinite_and_boolean_limits_rejected(self):
        for value in [-1, float('nan'), float('inf'), True]:
            self.calibration['limits'][0]['slopeMiBPerReopen']=value
            self.assertEqual(self.evaluate()['errors'], ['LIMIT_VALUE'])

    def test_duplicate_limit_or_missing_dpi_rejected(self):
        self.calibration['limits'][1]=copy.deepcopy(self.calibration['limits'][0])
        self.assertEqual(self.evaluate()['errors'], ['LIMIT_IDENTITY'])
        self.calibration['limits'].pop()
        self.assertEqual(self.evaluate()['errors'], ['LIMIT_COVERAGE'])

    def test_freeze_must_precede_qualification_and_follow_reference(self):
        self.runs[6]['startedAtUnixNs']=999
        self.assertEqual(self.evaluate()['errors'], ['CALIBRATION_CHRONOLOGY'])
        self.runs[6]['startedAtUnixNs']=1100;self.runs[0]['endedAtUnixNs']=1001
        self.assertEqual(self.evaluate()['errors'], ['CALIBRATION_CHRONOLOGY'])

    def test_engineering_review_chronology(self):
        self.basis['reviewedAtUnixNs']=1001
        self.assertEqual(self.evaluate()['errors'], ['BASIS_REVIEW_TIME'])
        self.basis['reviewedAtUnixNs']=799
        self.assertEqual(self.evaluate()['errors'], ['BASIS_BEFORE_REFERENCES'])

    def test_current_context_and_evidence_hashes_required(self):
        self.runs[6]['contextSha256']='a'*64
        self.assertEqual(self.evaluate()['errors'], ['RUN_CONTEXT'])
        manifest=self.manifest();(self.root/'source.json').write_text('changed')
        self.assertTrue(admission.evaluate(manifest, admission.Reader(self.root))['errors'][0].startswith('HASH_MISMATCH:'))

    def test_independent_parent_identity_required(self):
        self.runs[6]['cyclesData']=copy.deepcopy(self.runs[0]['cyclesData'])
        self.assertEqual(self.evaluate()['errors'], ['REUSED_PARENT'])

    def test_missing_reordered_and_partial_cohorts_rejected(self):
        original=copy.deepcopy(self.runs[6]['cyclesData'])
        for rows in [original[9:], list(reversed(original))]:
            self.runs[6]['cyclesData']=rows
            self.assertEqual(self.evaluate()['status'], 'INVALID_INPUT')
        self.runs[6]['cyclesData']=original
        tree=original[20]['afterCloseTree'];tree['processes'].pop();tree['rssBytes']=1048576;tree['privateBytes']=2097152
        self.assertEqual(self.evaluate()['errors'], ['INCOMPLETE_PROCESS_COHORT'])

    def test_raw_process_sum_cannot_be_forged(self):
        self.runs[6]['cyclesData'][12]['afterCloseTree']['rssBytes']+=1
        self.assertEqual(self.evaluate()['status'], 'INVALID_INPUT')

    def test_raw_boolean_cycle_or_invalid_process_identity_rejected(self):
        self.runs[6]['cyclesData'][0]['cycle']=False
        self.assertEqual(self.evaluate()['errors'], ['RAW_CYCLE_IDENTITY'])
        self.runs[6]['cyclesData'][0]['cycle']=0
        self.runs[6]['cyclesData'][0]['afterCloseTree']['rootPid']=True
        self.assertEqual(self.evaluate()['errors'], ['RAW_PROCESS_IDENTITY'])

    def test_changed_input_at_end_is_not_admitted(self):
        class ChangedReader(admission.Reader):
            def stable(self): return False
        result=admission.evaluate(self.manifest(), ChangedReader(self.root))
        self.assertEqual(result['errors'], ['INPUT_CHANGED_DURING_REVIEW'])

    def test_boolean_repetition_and_duplicate_roles_rejected(self):
        self.runs[6]['repetition']=True
        self.assertEqual(self.evaluate()['errors'], ['RUN_REPETITION'])
        self.runs[6]['repetition']=1;self.runs[1]['repetition']=1
        self.assertEqual(self.evaluate()['errors'], ['DUPLICATE_RUN'])

    def test_attachment_preserves_old_failure_skip_and_other_profiles(self):
        old=dict(task='P86-02',status='FAIL',originalFailures=['preserve'],originalSkips=['preserve'],
                 policyCases=[dict(id='P86-02-C2',profileRefs=[dict(identity='original')],originalStatus='FAIL')])
        result=copy.deepcopy(old);trend=self.evaluate()
        admission.attach(result, dict(path='controlled',sha256='a'*64), trend)
        self.assertEqual(result['status'],old['status']);self.assertEqual(result['originalFailures'],old['originalFailures'])
        self.assertEqual(result['originalSkips'],old['originalSkips'])
        self.assertEqual(result['policyCases'][0]['originalStatus'],'FAIL')
        self.assertEqual(len(result['policyCases'][0]['profileRefs']),2)


if __name__ == '__main__':
    unittest.main(verbosity=2)
