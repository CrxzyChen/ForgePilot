"""Compare same-build diagnostic inline and detached paths without qualifying them."""
import hashlib,json,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
paths=[Path(p).resolve() for p in sys.argv[1:3]]
before,after=map(read,paths)
assert before['status']==after['status']=='MEASURED_NOT_QUALIFIED'
assert before['hashes']==after['hashes']
assert before['selection']['AI_GAME_PLAYER_POSE_INLINE_DIAGNOSTIC']=='1'
assert 'AI_GAME_PLAYER_POSE_INLINE_DIAGNOSTIC' not in after['selection']
assert before['phases']['poseSampling']['units']['mean']==32
assert after['phases']['poseSampling']['units']['mean']==0
assert before['phases']['poseCapture']['units']['mean']==after['phases']['poseCapture']['units']['mean']==32
assert before['phases']['displayConversion']['units']==after['phases']['displayConversion']['units']
assert after['consumer']['mathMs']['count']==2400
out=Path(tempfile.mkdtemp(prefix='detached-pose-comparison-',dir=root/'artifacts/engine-product/N08'))
metrics={k:dict(before=v,after=after['metrics'][k],meanChangePercent=(after['metrics'][k]['mean']/v['mean']-1)*100 if v['mean'] else None) for k,v in before['metrics'].items()}
report=dict(version='detached-pose-comparison/1',status='MEASURED_SAME_BUILD_NOT_QUALIFIED',inputs=[dict(path=str(p),sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in paths],
 metrics=metrics,beforePhases=before['phases'],afterPhases=after['phases'],beforeDetails=before['details'],afterDetails=after['details'],consumer=after['consumer'],
 scope='Elapsed wall time with explicit default-off diagnostics; no inference of physical input latency, full GPU time or long-duration qualification.')
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps(dict(out=str(out),status=report['status'],worker=metrics['workerTotalMs'],consumer=report['consumer'])))
