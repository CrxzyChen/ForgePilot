"""Calibration schedule controls: invalid timing/geometry cannot become a baseline."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('calibration',Path(__file__).with_name('run-r16-memory-trend-calibration.py'))
calibration=importlib.util.module_from_spec(spec)
spec.loader.exec_module(calibration)


def fixture():
    rows=[]
    for cycle in range(39):
        dpi=(1,1.5,2)[cycle%3]; end=(1,1.5,2)[(cycle+1)%3]
        opened=cycle*16000
        frames=[]
        for frame in range(120):
            d=dpi if frame<60 else end
            frames.append({'frame':frame,'dpi':d,'captureClip':{'x':40,'y':40,'width':round(200*d),'height':round(24*d)},
                           'contentBounds':{'x':0,'y':0,'width':round(2000*d),'height':round(1600*d)},
                           'captures':[{'attempt':0,'captureStarted':opened+100+frame*100}]})
        rows.append({'cycle':cycle,'dpi':dpi,'liveTransitionDpi':end,'openedAt':opened,
                     'beforeCloseAt':opened+14000,'closedAt':opened+14500,'frames':frames,'completedFrames':120,
                     'afterCloseTree':{'rssBytes':123}})
    return rows


class CalibrationControls(unittest.TestCase):
    def test_complete_schedule_is_independent_of_memory_results(self):
        a=fixture(); b=copy.deepcopy(a)
        for c in b:c['afterCloseTree']['rssBytes']=10**12
        self.assertEqual(calibration.schedule_from(a),calibration.schedule_from(b))
        self.assertEqual(sum(len(c['frames']) for c in calibration.schedule_from(a)),4680)

    def test_missing_reordered_rounds_rejected(self):
        a=fixture()
        with self.assertRaises(AssertionError):calibration.schedule_from(a[:-1])
        a[0],a[1]=a[1],a[0]
        with self.assertRaises(AssertionError):calibration.schedule_from(a)

    def test_invalid_deadlines_rejected(self):
        for value in [float('nan'),float('inf'),-1,15000]:
            a=fixture();a[0]['frames'][0]['captures'][0]['captureStarted']=value
            with self.assertRaises(AssertionError):calibration.schedule_from(a)
        a=fixture();a[0]['frames'][0]['captures'][0]['captureStarted']=0
        self.assertEqual(calibration.schedule_from(a)[0]['frames'][0]['attempts'][0]['startOffsetMs'],0)

    def test_duplicate_or_reordered_attempts_rejected(self):
        a=fixture();a[0]['frames'][0]['captures'][0]['attempt']=1
        with self.assertRaises(AssertionError):calibration.schedule_from(a)
        a=fixture();a[0]['frames'][1]['captures'][0]['captureStarted']=1
        with self.assertRaises(AssertionError):calibration.schedule_from(a)

    def test_scale_and_geometry_changes_rejected(self):
        a=fixture();a[0]['frames'][61]['dpi']=1
        with self.assertRaises(AssertionError):calibration.schedule_from(a)
        a=fixture();a[0]['frames'][61]['captureClip']['width']=200
        with self.assertRaises(AssertionError):calibration.schedule_from(a)

    def test_all_original_attempts_preserved(self):
        a=fixture();a[0]['frames'][0]['captures'].append({'attempt':1,'captureStarted':150})
        rows=calibration.schedule_from(a)
        self.assertEqual(rows[0]['frames'][0]['attempts'],[{'attempt':0,'startOffsetMs':100},{'attempt':1,'startOffsetMs':150}])


if __name__=='__main__':
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(CalibrationControls)
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({'tests':result.testsRun,'failures':len(result.failures),'errors':len(result.errors),'skips':len(result.skipped),'qualification':'NOT_RUN'}))
    raise SystemExit(not result.wasSuccessful())
