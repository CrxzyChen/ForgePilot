"""Preserve residual owner evidence and the incomplete profiled workload."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
hashes={}

def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)

def verify(bindings):
    for p,h in bindings.items():assert sha(p)==h,p;hashes[str(Path(p).resolve())]=h

residual_path=ROOT/'artifacts/engine-product/N08/studio-compositor-residual-sgUFKD/gpu-allocation-analysis.json'
partial_path=ROOT/'artifacts/engine-product/N08/studio-gpu-native-heap-Ic8i22/native-heap-partial-analysis.json'
residual,partial=bind(residual_path),bind(partial_path)
assert residual['status']=='ANALYZED_DIAGNOSTIC' and len(residual['samples'])==9
assert partial['status']=='PARTIAL_STACK_INVENTORY_FAILED_WORKLOAD' and partial['workloadStatus']=='FAIL'
assert partial['growthComparisons']=='NOT_AVAILABLE' and partial['comparisons']==[] and len(partial['samples'])==3
verify(residual['hashes']);verify(partial['hashes'])
assert partial['resolvedAddresses']==522 and partial['requestedAddresses']==523
failed=bind(partial_path.parent/'result.json');actor=bind(partial_path.parent/'workbench-result.json');runtime=bind(partial_path.parent/'failure-runtime.json')
assert failed['status']=='INCOMPLETE' and failed['completedCycles']==14 and failed['changedInputs']==[]
assert actor['status']=='FAIL' and 'liveCursors===32' in actor['failure'] and actor['cycles']==14
assert runtime['status']=='paused' and runtime['hostScheduleOverload']['initialDebtNs']==2108765561
preflight_path=ROOT/'artifacts/engine-functional/N08/studio-gpu-native-heap/run-Iefhyq/result.json';preflight=bind(preflight_path)
assert preflight['status']=='PASS' and len(preflight['cases'])==2 and all(c['status']=='PASS' for c in preflight['cases'])
assert preflight['failures']==preflight['skips']==preflight['changedInputs']==[]
verify(preflight['hashes']);verify(preflight['artifactHashes'])
old_path=ROOT/'artifacts/engine-functional/N08/studio-gpu-native-heap/run-iiFD3W/result.json';old=bind(old_path)
assert old['status']=='FAIL' and len(old['failures'])==1
snapshots={ROOT/'scripts/engine-product/check-studio-gpu-native-heap.py':old_path.parent/'check-before-export-group-fix.py',
    ROOT/'docs/development/contracts/N08-GPU-NATIVE-HEAP-ATTRIBUTION.json':old_path.parent/'contract-before-export-group-fix.json'}
preserved=[]
for p,h in old['hashes'].items():
    source=Path(p).resolve()
    if sha(source)==h:hashes[str(source)]=h;continue
    saved=snapshots[source];assert sha(saved)==h;hashes[str(saved)]=h;preserved.append(dict(source=str(source),snapshot=str(saved),sha256=h))
verify(old['artifactHashes'])
rows=[dict(cycle=s['cycle'],dpi=s['dpi'],tileBytes=s['tileAccounting']['bytes'],gpuPrivateMiB=s['roles']['GPU']['nativeBoundaryPrivateMiB']) for s in residual['samples']]
assert all(r['tileBytes']['size']<=128*1048576 for r in rows)
gpu_deltas=[dict(dpi=c['dpi'],mallocDeltaBytes=next(x['sizeDeltaBytes'] for x in c['changes'] if x['name']=='malloc')) for c in residual['comparisons'] if c['role']=='GPU']
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='gpu-native-heap-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='gpu-native-heap-progress/1',status='PARTIAL_FAILED_DIAGNOSTIC_PRESERVED',qualification='NOT_RUN',
    residualAnalysis=str(residual_path),residualRows=rows,gpuMallocDeltas=gpu_deltas,partialStackInventory=str(partial_path),
    completedLifetimes=14,completedFrames=1680,sealedHeaps=3,resolvedElectronAddresses=522,requestedElectronAddresses=523,
    failedRuntime=runtime,failedPreflight=str(old_path),passedPreflight=str(preflight_path),historicalSourceBindings=preserved,hashes=hashes,
    limitations=['The compositor capacity remains effective throughout nine diagnostic brackets, but the uninstrumented numeric failure remains.',
    'The 64 KiB sampled-heap diagnostic failed at the fifteenth lifetime after 2108.765561ms host debt. Profiler overhead is unqualified; causality is not established.',
    'Three initial heaps provide only an inventory, not same-DPI growth evidence. Symbolization success does not repair failed workload coverage.',
    'Keep the original 100ms scheduling protection, audio assertion and full workload. Any changed sampling method requires its own preflight and preserved failure baseline.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-GPU-NATIVE-HEAP-ATTRIBUTION.json']))
prefix='残余 GPU 分配诊断：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[prefix+'新候选完成 39 生命周期和九个封口原生记录，DPI 2 tile 117.39–123.66 MiB 均在 128 MiB 内、可见 53.41 MiB 不变，GPU malloc 独立视图增长约 5.71–8.09 MiB。64KiB 堆采样预检通过，但完整负载在第 15 次启动因 2108.77ms 欠账暂停并音频超时；仅 14 生命周期/1680 帧/3 堆记录。已解析 522/523 个 Electron 地址，只有初始栈清单，不能计算增长或计验收。']
task['implementation']['remaining']=[s for s in task['implementation']['remaining'] if not s.startswith('GPU 原生堆采样需')]
task['implementation']['remaining'].append('GPU 原生堆采样需处理诊断开销和完整覆盖：当前仅初始三份记录，尚未定位后续原生分配增长路径；2.11s 欠账的原因未证明。保持原 100ms 保护、音频就绪断言和 39 生命周期，不重复原样数值测量，不用部分堆栈推断泄漏或完成修复。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'])))
