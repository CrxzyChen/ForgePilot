"""Original 20 controls plus offline native-lifecycle corruption controls."""
import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
import sys
import time
import unittest

import r16_bounded_trend_admission_v2 as admission
import r16_process_lifecycle as lifecycle
import r16_trend_dispatch as dispatch

ORIGINAL_TEST = Path(__file__).with_name('check-r16-bounded-trend-admission.py')
source = ORIGINAL_TEST.read_text(encoding='utf-8').replace(
    'import r16_bounded_trend_admission as admission', 'import r16_bounded_trend_admission_v2 as admission')
for name in ('r16-bounded-trend-input', 'r16-trend-run', 'r16-trend-calibration'):
    source = source.replace(name + '/1', name + '/2')
namespace = {'__name__': 'original_controls_for_v2', '__file__': str(ORIGINAL_TEST)}
exec(compile(source, str(ORIGINAL_TEST), 'exec'), namespace)
OriginalControls = namespace['Controls']


class LifecycleControls(OriginalControls):
    # Original assertions are inherited without deletion or weaker expectations.
    def fixture(self):
        base = 1_700_000_000_000_000_000
        def born(ns): return str(lifecycle.EPOCH_100NS + ns // 100)
        def process(pid, parent, name, birth):
            return dict(pid=pid, parent=parent, name=name, birthFileTime100ns=born(birth),
                        snapshotBirth=born(birth), status='MEASURED', rssBytes=1048576, privateBytes=2097152)
        root = process(1000, 999, 'electron.exe', base-1_000_000_000)
        child = process(1001, 1000, 'electron.exe', base-500_000_000)
        helper = process(1002, 1000, 'git.exe', base+43*lifecycle.PERIOD-50_000_000)
        identity = lifecycle.key(helper)
        def tree(slot, boundary=False):
            rows = [copy.deepcopy(root), copy.deepcopy(child)]
            if slot == 43: rows.append(copy.deepcopy(helper))
            a = base+slot*lifecycle.PERIOD+(5_000_000 if boundary else 0)
            return dict(version='owned-process-native-snapshot/2', status='MEASURED', uncertainAncestry=[],
                        rootPid=1000, rootBirth=root['birthFileTime100ns'], beforeUnixNs=str(a), afterUnixNs=str(a+1_000_000),
                        processes=rows, **{m: sum(p[m] for p in rows) for m in lifecycle.METRICS})
        events = [dict(kind='final' if i==119 else 'regular', slot=i, dueNs=1000+i*lifecycle.PERIOD,
                       startedNs=1000+i*lifecycle.PERIOD, endedNs=1000+i*lifecycle.PERIOD+1_000_000,
                       sample=dict(status='MEASURED', observation=tree(i))) for i in range(120)]
        cycles = []
        for i in range(39):
            cycles.append(dict(cycle=i, dpi=(1,1.5,2)[i%3], liveTransitionDpi=(1,1.5,2)[(i+1)%3],
                               afterCloseTree=tree(3*i+1,True), afterClose=[dict(pid=1000,type='Browser'),dict(pid=1001,type='Tab')]))
        launch = dict(pid=1000,birth=root['birthFileTime100ns'],firstSampleEndedNs=events[0]['endedNs'],
                      resumeBeforeNs=2_000_000,resumeAfterNs=3_000_000,resultObservedNs=events[-1]['startedNs']-1,
                      exitCode=0,terminalExitCode=0,exitObservedNs=events[-1]['endedNs']+1)
        return dict(events=events,cycles=cycles,launch=launch,owner=identity,start=base,end=base+12_000_000_000)

    def bind_fixture(self, f, final_edit=None, proof_edit=None):
        events=f['events']; data=b''.join((json.dumps(e)+'\n').encode() for e in events)
        p=self.root/'samples.jsonl';p.write_bytes(data)
        raw=dict(path=p.name,sha256=hashlib.sha256(data).hexdigest())
        summary={}
        for event in events:
            for p in event['sample']['observation']['processes']:
                k=lifecycle.key(p)
                row=summary.setdefault(k,dict(pid=k[0],birth=k[1],name=p['name'],firstSlot=event['slot'],lastSlot=event['slot'],
                                             observations=0,sampledRssPeakBytes=0,sampledPrivateCommitPeakBytes=0))
                row['lastSlot']=event['slot'];row['observations']+=1
                row['sampledRssPeakBytes']=max(row['sampledRssPeakBytes'],p['rssBytes'])
                row['sampledPrivateCommitPeakBytes']=max(row['sampledPrivateCommitPeakBytes'],p['privateBytes'])
        final=dict(identity='r16-owned-memory-timeline/4',status='PASS',coverage='COMPLETE_SAMPLED_WINDOW',completion='EXPLICIT_STOP',
            rootPid=f['launch']['pid'],rootBirth=f['launch']['birth'],observerPid=9999,completeSamples=len(events),
            unavailableSamples=0,skippedSlots=0,lateSamples=0,overlongSamples=0,identityFailures=0,changedInputs=[],
            hashes={str(self.root/'source.json'):self.context['source']['sha256']},artifactHashes={raw['path']:raw['sha256']},
            sampledTreeRssPeak=dict(bytes=max(e['sample']['observation']['rssBytes'] for e in events)),
            sampledTreePrivateCommitPeak=dict(bytes=max(e['sample']['observation']['privateBytes'] for e in events)),processes=list(summary.values()),
            writer=dict(method='bounded-fifo-external-writer/1',sealed=True,failure=None,pendingRecords=0,pendingBytes=0,
                        maximumPendingRecords=128,maximumPendingUtf8Bytes=1048576,closeDeadlineSeconds=5,
                        acceptedRecords=len(events),writtenRecords=len(events),acceptedBytes=len(data),writtenBytes=len(data),
                        peakPendingRecords=1,peakPendingBytes=max(len(json.dumps(e).encode())+1 for e in events)))
        if final_edit: final_edit(final)
        run=dict(cycles=self.put('lifecycle-cycles.json',f['cycles']),startedAtUnixNs=f['start'],endedAtUnixNs=f['end'])
        proof=dict(identity='r16-process-lifecycle-evidence/1',contextSha256=self.context_hash,cycles=run['cycles'],
                   launch=self.put('launch.json',f['launch']),final=self.put('final.json',final),samples=raw)
        if proof_edit: proof_edit(proof)
        run['lifecycle']=self.put('lifecycle.json',proof)
        return run

    def review(self, f, **kw):
        run=self.bind_fixture(f,**kw)
        evidence=lifecycle.load(run,f['cycles'],admission.Reader(self.root),self.context_hash)
        return lifecycle.retirement(evidence,f['owner'])

    def test_finite_lifetime_preserves_original_points_and_bytes(self):
        f=self.fixture();before=copy.deepcopy(f['cycles'])
        r=self.review(f)
        self.assertEqual(r['firstSlot'],43);self.assertEqual(r['lastSlot'],43)
        self.assertEqual(r['presentCycles'],[14]);self.assertEqual(f['cycles'],before)
        self.assertEqual(f['cycles'][14]['afterCloseTree']['rssBytes'],3*1048576)

    def test_full_v2_comparison_keeps_aggregate_and_null_transient_trends(self):
        f=self.fixture();run=self.bind_fixture(f)
        # Isolated synthetic matrix: this is not a real calibration receipt.
        self.runs[0].update(run,cyclesData=f['cycles'])
        for r in self.runs[1:6]:r.update(startedAtUnixNs=f['start'],endedAtUnixNs=f['end'])
        self.basis['reviewedAtUnixNs']=f['end']+1;self.calibration['frozenAtUnixNs']=f['end']+2
        for r in self.runs[6:]:r.update(startedAtUnixNs=f['end']+3,endedAtUnixNs=f['end']+4)
        manifest=self.manifest()
        # manifest() addresses the unchanged cycle bytes at its own file; proof must bind that exact reference.
        calibration=json.loads((self.root/'calibration.json').read_text())
        first=json.loads((self.root/'run-0.json').read_text());proof=json.loads((self.root/'lifecycle.json').read_text())
        proof['cycles']=first['cycles'];first['lifecycle']=self.put('lifecycle.json',proof)
        calibration['references'][0]=self.put('run-0.json',first);manifest['calibration']=self.put('calibration.json',calibration)
        r=admission.evaluate(manifest,admission.Reader(self.root))
        self.assertEqual(r['status'],'WITHIN_DECLARED_TREND_LIMITS',r['errors'])
        self.assertEqual(len(r['lifecycleComparisons']),2)
        self.assertTrue(all(c['slopeMiBPerReopen'] is None and c['medianGrowthMiB'] is None for c in r['lifecycleComparisons']))
        self.assertEqual(len(r['comparisons']),9*6*3)
        self.assertFalse(r['formalAdmission']);self.assertEqual(r['qualification'],'NOT_RUN')

    def test_nested_git_console_and_creation_envelope(self):
        for name in ['git.exe','conhost.exe']:
            f=self.fixture()
            for tree in [f['events'][43]['sample']['observation'],f['cycles'][14]['afterCloseTree']]:
                p=copy.deepcopy(tree['processes'][-1]);p.update(pid=1003,parent=1002,name=name)
                p['birthFileTime100ns']=p['snapshotBirth']=str(int(p['birthFileTime100ns'])+1)
                tree['processes'].append(p)
                for m in lifecycle.METRICS:tree[m]+=p[m]
            f['owner']=lifecycle.key(p)
            self.assertEqual(self.review(f)['presentCycles'],[14])
        f=self.fixture()
        for tree in [f['events'][43]['sample']['observation'],f['cycles'][14]['afterCloseTree']]:
            p=tree['processes'][-1];p['birthFileTime100ns']=p['snapshotBirth']=str(int(p['birthFileTime100ns'])-2_000_000)
        f['owner']=lifecycle.key(p)
        with self.assertRaisesRegex(ValueError,'LIFECYCLE_BIRTH_WINDOW'):self.review(f)

    def test_live_final_or_reappearing_owner_is_rejected(self):
        for slot,code in [(119,'LIFECYCLE_NOT_RETIRED'),(45,'LIFECYCLE_REAPPEARED')]:
            f=self.fixture();p=copy.deepcopy(f['events'][43]['sample']['observation']['processes'][-1])
            tree=f['events'][slot]['sample']['observation'];tree['processes'].append(p)
            for m in lifecycle.METRICS:tree[m]+=p[m]
            with self.assertRaisesRegex(ValueError,code):self.review(f)

    def test_unknown_helper_host_runtime_and_root_are_not_retirement_exceptions(self):
        for name in ['electron.exe','game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe','ai-game-player.exe','unknown.exe']:
            f=self.fixture()
            f['events'][43]['sample']['observation']['processes'][-1]['name']=name
            f['cycles'][14]['afterCloseTree']['processes'][-1]['name']=name
            with self.assertRaisesRegex(ValueError,'LIFECYCLE_HELPER_ROLE'):self.review(f)
        f=self.fixture();f['cycles'][14]['afterClose'].append(dict(pid=f['owner'][0],type='Tab'))
        with self.assertRaisesRegex(ValueError,'LIFECYCLE_HOST_COHORT'):self.review(f)
        f=self.fixture();f['owner']=(f['launch']['pid'],f['launch']['birth'])
        with self.assertRaisesRegex(ValueError,'LIFECYCLE_HOST_COHORT'):self.review(f)

    def test_missing_boundary_during_lifetime_is_rejected(self):
        f=self.fixture();tree=f['cycles'][14]['afterCloseTree'];p=tree['processes'].pop()
        for m in lifecycle.METRICS:tree[m]-=p[m]
        with self.assertRaisesRegex(ValueError,'LIFECYCLE_AMBIGUOUS_BOUNDARY_ABSENCE'):self.review(f)

    def test_wrong_birth_parent_and_boundary_time_are_rejected(self):
        for mutation,code in [
            (lambda f:f['cycles'][14]['afterCloseTree']['processes'][-1].update(parent=1001),'LIFECYCLE_BOUNDARY_IDENTITY'),
            (lambda f:f.update(owner=(1002,str(int(f['owner'][1])+1))),'LIFECYCLE_OWNER_NOT_SAMPLED'),
            (lambda f:f['cycles'][14]['afterCloseTree'].update(beforeUnixNs=str(f['start']),afterUnixNs=str(f['start']+1)),'LIFECYCLE_BOUNDARY_OUTSIDE_LIFETIME'),
            (lambda f:f['launch'].update(pid=42),'LIFECYCLE_PARENT')]:
            f=self.fixture();mutation(f)
            with self.assertRaisesRegex(ValueError,code):self.review(f)

    def test_source_context_raw_hash_and_cycle_binding_are_rejected(self):
        for field in ['contextSha256','cycles','samples']:
            def edit(p):p[field]='bad' if field=='contextSha256' else dict(path='bad',sha256='0'*64)
            with self.assertRaises((ValueError,OSError)):self.review(self.fixture(),proof_edit=edit)
        f=self.fixture();run=self.bind_fixture(f);(self.root/'source.json').write_text('changed')
        with self.assertRaisesRegex(ValueError,'HASH_MISMATCH'):lifecycle.load(run,f['cycles'],admission.Reader(self.root),self.context_hash)

    def test_missing_slot_terminal_lateness_and_incoherent_bytes_are_rejected(self):
        for mutation,code in [
            (lambda f:f['events'].pop(20),'LIFECYCLE_SLOT'),
            (lambda f:f['events'][-1].update(kind='regular'),'LIFECYCLE_SAMPLE_COUNT'),
            (lambda f:f['events'][20].update(dueNs=0),'LIFECYCLE_CADENCE'),
            (lambda f:f['events'][20]['sample']['observation'].update(rssBytes=0),'LIFECYCLE_SUM'),
            (lambda f:f['events'][20]['sample'].update(status='UNAVAILABLE'),'LIFECYCLE_SNAPSHOT_UNAVAILABLE')]:
            f=self.fixture();mutation(f)
            with self.assertRaisesRegex(ValueError,code):self.review(f)

    def test_unsealed_writer_counts_peaks_summary_and_late_run_are_rejected(self):
        for mutation,code in [
            (lambda f:f['writer'].update(sealed=False),'LIFECYCLE_WRITER_UNSEALED'),
            (lambda f:f['writer'].update(writtenBytes=1),'LIFECYCLE_WRITER_COUNTS'),
            (lambda f:f['sampledTreeRssPeak'].update(bytes=0),'LIFECYCLE_PEAK_MISMATCH'),
            (lambda f:f['processes'][0].update(observations=1),'LIFECYCLE_OWNER_SUMMARY'),
            (lambda f:f.update(skippedSlots=1),'LIFECYCLE_COVERAGE')]:
            with self.assertRaisesRegex(ValueError,code):self.review(self.fixture(),final_edit=mutation)
        f=self.fixture();f['start']=f['end']
        with self.assertRaisesRegex(ValueError,'LIFECYCLE_RUN_TIME'):self.review(f)

    def test_dispatch_accepts_only_explicit_supported_versions(self):
        for version in [1,2,99]:
            path=self.root/'input.json';path.write_text(json.dumps(dict(identity=f'r16-bounded-trend-input/{version}',calibration=None)))
            r=dispatch.load_manifest(path)
            self.assertEqual(r['status'],'MISSING_CALIBRATION' if version in (1,2) else 'INVALID_INPUT')


if __name__ == '__main__':
    # Avoid running the inherited class twice under two discovery names.
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(LifecycleControls)
    names=[test.id() for test in suite]
    output=io.StringIO();outcome=unittest.TextTestRunner(stream=output,verbosity=2).run(suite)
    root=Path(__file__).resolve().parents[2]
    base=root/'artifacts/engine-functional/r16-lifecycle-trend';base.mkdir(exist_ok=True)
    target=Path(tempfile.mkdtemp(prefix='controls-',dir=base))
    (target/'stdout.txt').write_text(output.getvalue(),encoding='utf-8')
    paths=[Path(__file__),ORIGINAL_TEST,Path(admission.__file__),Path(lifecycle.__file__),Path(dispatch.__file__),
           Path(admission.original.__file__),admission.CONTRACT,admission.original.CONTRACT,Path(admission.reference.__file__),target/'stdout.txt']
    receipt=dict(identity='r16-lifecycle-trend-controls/1',status='PASS' if outcome.wasSuccessful() and not outcome.skipped else 'FAIL',
                 tests=names,testsRun=outcome.testsRun,failures=len(outcome.failures),errors=len(outcome.errors),skips=outcome.skipped,
                 originalControlsRetained=20,recordedAtUnixNs=time.time_ns(),
                 hashes={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths},
                 qualification='NOT_RUN',formalAdmission=False)
    (target/'result.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
    sys.stdout.write(output.getvalue());print(target/'result.json')
    raise SystemExit(not outcome.wasSuccessful())
