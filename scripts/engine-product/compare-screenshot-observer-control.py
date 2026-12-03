"""Require complete ABBA; report both pairs without accepting production performance."""
import hashlib
import json
import pathlib
import statistics
import sys

root=pathlib.Path.cwd()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
paths=[pathlib.Path(p).resolve() for p in sys.argv[1:]]
assert len(paths)==4 and len(set(paths))==4
rows=[read(p) for p in paths]
assert [r['run'] for r in rows]==[0,1,2,3] and [r['mode'] for r in rows]==['capture','quiet','quiet','capture']
assert all(r['status']=='FIXED_CADENCE_OBSERVER_SCOPE_MEASURED' and len(r['negativeControls'])==9 for r in rows)
hashes={}
for path,row in zip(paths,rows):
    hashes[str(path)]=hashlib.sha256(path.read_bytes()).hexdigest()
    for name,digest in row['hashes'].items():
        assert hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest()==digest
        hashes[name]=digest
scope='controller-gpu-candidate.ts:poll:getError'
metrics={}
for name,extract in [
    ('fenceGetErrorMsPerSecond',lambda r:r['groups'][scope]['wallMsPerSecond']),
    ('fenceGetErrorMsPerCompleteFrame',lambda r:r['groups'][scope]['wallMsPerCompleteFrame']),
    ('fenceRendererMainOverlapMsPerSecond',lambda r:r['groups'][scope]['overlapMsPerSecond']['RendererMainThreadMs']),
    ('fenceRasterOverlapMsPerSecond',lambda r:r['groups'][scope]['overlapMsPerSecond']['RendererRasterWorkerMs']),
    ('fenceWebglOverlapMsPerSecond',lambda r:r['groups'][scope]['overlapMsPerSecond']['WebGLMs']),
    ('completeFramesPerSecond',lambda r:r['completeFrames']*1000/r['windowMs']),
    ('allMeasuredNativeMsPerSecond',lambda r:r['nativeWallMs']*1000/r['windowMs']),
    ('inputLatenessMaxMs',lambda r:max(r['inputLatenessMs'])),
]:
    values=[extract(r) for r in rows];capture=statistics.mean([values[0],values[3]]);quiet=statistics.mean([values[1],values[2]])
    metrics[name]=dict(orderValues=values,captureMean=capture,quietMean=quiet,
                       quietMinusCapture=quiet-capture,pairQuietMinusCapture=[values[1]-values[0],values[2]-values[3]])
for p in (pathlib.Path(__file__).resolve(),root/'docs/development/contracts/N08-SCREENSHOT-OBSERVER-ANALYSIS.json'):
    hashes[str(p)]=hashlib.sha256(p.read_bytes()).hexdigest()
record=dict(identity='n08-screenshot-observer-abba/1',status='FOUR_VALID_WINDOWS_EXPLORATORY_COMPARISON',qualification='NOT_RUN',
            analyses=[str(p) for p in paths],metrics=metrics,
            windows=[{k:r[k] for k in ('mode','run','windowMs','completeFrames','publishedInstances','nativeCalls','captures','captureObserverMs','observerMarkSpanMs','inputLatenessMs','inputRendererIntervalsMs','handlers','clockAvailability')} for r in rows],
            limitations=['Only2windows per condition; counterbalanced exploratorydiagnostic, not statistical or production performance acceptance.',
                         'Quiet mode has no visible-input latency measurement. Never subtract this difference from priorinputP95.',
                         'Capture40vsquiet0 is the intervention; sharedCDPmarkers/status reads remain. Perframe/persecond normalizations do not make two runs identical.',
                         'GPUhandler overlap does not prove unique requestcausality or hardware GPUexecution.'],hashes=hashes)
out=paths[0].parent/'screenshot-observer-abba.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),metrics=metrics)))
