"""Record the real entry correction, preserving failed historical source bindings."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
hashes={};historical_replacements=[]
snapshot_path=ROOT/'artifacts/engine-product/N08/history-stream-before/inputs.json'; snapshots=read(snapshot_path)
def bind(path):
    p=Path(path).resolve();hashes[str(p)]=sha(p);return read(p)
def verify(bindings,historical=False):
    for name,expected in bindings.items():
        p=Path(name).resolve()
        if p.exists() and sha(p)==expected:hashes[str(p)]=expected;continue
        saved=next((v for k,v in snapshots.items() if (ROOT/k).resolve()==p),None) if historical else None
        assert saved and saved['sha256']==expected and sha(saved['snapshot'])==expected,name
        hashes[saved['snapshot']]=expected
        historical_replacements.append(dict(source=str(p),snapshot=saved['snapshot'],sha256=expected))

numeric_path=ROOT/'artifacts/engine-product/N08/native-control-evaluation-iajjq2ru/result.json';numeric=bind(numeric_path)
assert numeric['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE' and numeric['errors']==[]
assert len(numeric['cells'])==3 and all(c['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE' and not c['errors'] and not c['failures'] for c in numeric['cells'])
verify(numeric['hashes'])
capture=bind(numeric['receipt']['path']);actor=bind(capture['actorReceipt']['path'])
assert capture['coverage']['status']=='COMPLETE_SAMPLED_WINDOW' and capture['retirement']['status']=='OBSERVED_OWNERS_RETIRED'
assert actor['status']=='PASS' and len(actor['cases'])==4 and all(c['status']=='PASS' for c in actor['cases'])
assert actor['failures']==actor['skips']==actor['changedInputs']==[]
old_path=ROOT/'artifacts/engine-product/N08/native-control-evaluation-rkql4jzl/result.json';old=bind(old_path)
assert old['status']=='FAIL_CONTROL_NUMERIC_ENVELOPE';verify(old['hashes'],True)
traffic_path=ROOT/'artifacts/engine-product/N08/native-control-traffic-ktagsdas/traffic-analysis.json';traffic=bind(traffic_path)
assert traffic['status']=='ANALYZED_DIAGNOSTIC';verify(traffic['hashes'],True)
traffic_capture=bind(traffic_path.parent/'result.json');verify(traffic_capture['hashes'],True);verify(traffic_capture['artifactHashes'],True)
bind(snapshot_path)
checks=[]
for relative,count in [
 ('artifacts/engine-functional/N08/history-stream-work/run-fJ1gZS/result.json',1),
 ('artifacts/engine-functional/N08/history-stream-semantics/run-GoqSSP/result.json',4),
 ('artifacts/engine-functional/N08/history-append-reuse/run-DLTzpZ/result.json',2),
 ('artifacts/engine-functional/N08/studio-startup-workbench/run-rCILXT/result.json',1)]:
    path=ROOT/relative;report=bind(path)
    assert report['status']=='PASS' and len(report['cases'])==count and all(c['status']=='PASS' for c in report['cases'])
    assert report['failures']==report['skips']==report['changedInputs']==[]
    verify(report['hashes']);verify(report['artifactHashes']);checks.append(dict(path=str(path),cases=count,scope=report['scope']))
baseline_path=ROOT/'artifacts/engine-functional/N08/history-stream-work/run-4nwaBR/result.json';baseline=bind(baseline_path)
assert baseline['status']=='FAIL' and len(baseline['failures'])==1
for original,snapshot in baseline['sourceSnapshots'].items():
    p=baseline_path.parent/snapshot;assert sha(p)==baseline['hashes'][original];hashes[str(p)]=sha(p)
collision_path=ROOT/'artifacts/engine-functional/N08/history-stream-semantics/run-LENTYk/result.json';collision=bind(collision_path)
assert collision['status']=='FAIL' and collision['failures'][0]['id']=='exclusive-open-collision-never-removes-unowned-file'
collision_source=ROOT/'artifacts/engine-functional/r16-memory-amendment-workbench/run-6OTGcg/atomic-json-parts-before-collision-fix.ts'
assert sha(collision_source)==collision['hashes']['studio/workspace/transactions/atomic-json-parts.ts'];hashes[str(collision_source)]=sha(collision_source)
for p in [Path(__file__).resolve(),ROOT/'docs/development/contracts/N08-HISTORY-STREAMED-PERSISTENCE.md',
 ROOT/'studio/workspace/history/index.ts',ROOT/'studio/workspace/history/serialize-history.ts',ROOT/'studio/workspace/transactions/atomic-json-parts.ts']:
    hashes[str(p)]=sha(p)
out=Path(tempfile.mkdtemp(prefix='history-stream-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='history-stream-persistence-progress/1',status='SCOPED_CONTROL_MEMORY_PASS_STUDIO_PENDING',qualification='PER_SCOPE_ONLY',formalN08Acceptance=False,
    numeric=str(numeric_path),preservedNumericFailure=str(old_path),trafficDiagnostic=str(traffic_path),checks=checks,
    cells=[{k:c[k] for k in ['preset','status','growthRiskMiB','peaksMiB']} for c in numeric['cells']],coverage=capture['coverage'],retirement=capture['retirement'],
    preservedWorkFailure=str(baseline_path),preservedCollisionFailure=str(collision_path),historicalSourceReplacements=historical_replacements,hashes=hashes,
    limitations=['The prior 2D failure remains retained, while the changed-source actual native capture passes its control-process envelope.',
      'Studio scheduling-overload diagnosis and its complete numeric matrix remain unfinished. No whole N08, CPU/frame, long-run or device qualification.',
      'Allocation samples locate unnecessary history serialization; they are not a complete native allocator census.'])
out.write_text(json.dumps(result,indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-HISTORY-STREAMED-PERSISTENCE.md']))
prefix='原生 MCP/Electron 入口已实际测量：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[
 prefix+'历史原子保存改为分段序列化与复用 64KiB 写缓冲，保持 JSON 字节、撤销恢复与失败边界。真实 Studio 3 生命周期/360 变化画面/6 像素对照通过；修正后原生 MCP 原 4 项功能及 926 个 100ms 采样通过，2D/3D/mixed 增长指标分别 15.14/1.53/3.36 MiB，均在 20.48 MiB 内；旧 2D 23.56 MiB 失败保留。']
resolved_prefixes=('既有 source/bundle 控制内存窗口使用 Node CLI；','原生 MCP/Electron 2D 控制进程私有提交增长超限需','控制进程需补齐互斥 Worker','辅助 Worker 的完整测量组尚不能解释')
task['implementation']['remaining']=[s for s in task['implementation']['remaining'] if not s.startswith(resolved_prefixes)]
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],taskStatus=task['status'])))
