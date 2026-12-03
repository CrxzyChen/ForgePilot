"""Retain the historical explicit GPU shadow-order failure without weakening it."""
from pathlib import Path
import json,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,sha,write_new,native_sources
attempt=sys.argv[1];raw=f'artifacts/engine-product/N12/atlas-original-gpu-{attempt}/result.json';r=json.loads((ROOT/raw).read_bytes())
assert r['status']=='FAIL' and r['sourcesUnchanged'] and r['native']==native_sources()
cases=[c for run in r['runs'] for c in run['cases']];assert len(cases)==8 and sum(c['status']=='ok' for c in cases)==7
fail=[c for c in cases if c['status']=='FAILED'];assert len(fail)==1 and fail[0]['name']=='frame_upload_tests::frame_upload_actual_gpu_calls_cache_parity_failure_and_device'
history='artifacts/engine-product/N11/text-integration-gpu-before-01/case-0/result.json';h=json.loads((ROOT/history).read_bytes());logpath=f'artifacts/engine-product/N12/atlas-original-gpu-{attempt}/1.log';log=(ROOT/logpath).read_text(encoding='utf8')
signature='assertion `left == right` failed\n  left: String("shadow-matrix")\n right: "shadow-fallback-instance"'
assert signature in log and signature in h['failureSignatures'][0]
frozen=json.loads((ROOT/'artifacts/engine-product/N12/atlas-before-01/native.json').read_bytes());old=json.loads((ROOT/'artifacts/engine-product/N11/text-integration-gpu-before-01/sources.json').read_bytes())
paths=['crates/player/src/frame_upload_tests.rs','crates/servers/rendering/src/gpu_wgpu/render_pipeline/shadow_depth.rs','crates/servers/rendering/src/frame_upload_events.rs']
assert all(frozen[p]==sha(ROOT/p) for p in paths);assert old[paths[1]]==sha(ROOT/paths[1])
report=dict(status='PASS_WITH_ORIGINAL_FAILURE_RETAINED',raw=raw,passed=7,failed=1,originalFailure=fail[0]['name'],signature=signature,historicalReference=history,shadowAlgorithmUnchangedSinceHistoricalReference=True,unchangedSinceN12Freeze={p:sha(ROOT/p) for p in paths},hashes={p:sha(ROOT/p) for p in [raw,history,logpath]},scope='Original glyph upload/warm/pixel/device assertions run before the original shadow-order failure. Raw run remains FAIL; original assertion and ignored marker unchanged.')
write_new(ROOT/f'artifacts/engine-product/N12/atlas-original-gpu-classification-{attempt}.json',report);print(report['status'],7,1)
