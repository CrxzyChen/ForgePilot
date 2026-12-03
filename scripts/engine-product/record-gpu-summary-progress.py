"""Preserve isolated GPU summary failures and a separately scoped cost experiment."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for p in (base/'gpu-summary-before-ydvqe3i_').rglob('*'):
    if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
contract=bind(root/'docs/development/contracts/N08-GPU-OUTPUT-SUMMARY-FEASIBILITY.json');spec=read(contract)
previous=bind(root/spec['basis'])
for row in spec['sources']:assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
bind(root/'docs/development/contracts/N08-GPU-OUTPUT-RASTER-SUMMARY.json')
entries=[
 ('tf-initial','gpu-output-summary/run-vnpMnL',0,1),
 ('tf-source-detail','gpu-output-summary/run-b6I79S',0,1),
 ('tf-pre-read','gpu-output-summary/run-d1jEqn',0,1),
 ('tf-owned-binding','gpu-output-summary/run-mGuH2x',0,1),
 ('tf-context-loss','gpu-output-summary/run-jE64yn',0,1),
 ('tf-state-isolation','gpu-summary-state/run-8ojjL2',8,9),
 ('tf-read-isolation','gpu-summary-state/run-sgeogz',8,9),
 ('raster-original-state','gpu-output-raster-summary/run-CyeTds',0,1),
 ('no-reduction-single-poll','gpu-summary-feedback-control/run-1uMMPB',2,3),
 ('no-reduction-full-poll','gpu-summary-feedback-control/run-Ckj4Z6',2,3),
 ('no-reduction-unbind-control','gpu-summary-feedback-control/run-zbzTGh',2,4),
 ('normal-cost-invalid-instancing','gpu-output-raster-cost/run-kOwkLD',0,1),
 ('normal-cost-correct-non-morph-entry','gpu-output-raster-cost/run-upH3Tj',1,1),
]
gates=[]
for label,folder,passing,total in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert len(g['cases'])==total and sum(c['status']=='PASS'for c in g['cases'])==passing
    assert g['status']==('PASS'if passing==total else'FAIL')and len(g['failures'])==total-passing
    assert not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),status=g['status'],scope=g['scope'],cases=g['cases'],failures=g['failures']))
cost=gates[-1]['cases'][0]['details']
# The gate returns the complete raw experiment as its details.
assert cost['comparisons']==108 and cost['rejections']==86 and cost['pairs']==30
assert cost['foreignStateRestored']is False and cost['ownedAfterClose']==0
assert cost['allocated']==cost['deleted']==208 and cost['sourceBytes']==3145728 and cost['summaryBytes']==8192
assert len(cost['samples']['full'])==len(cost['samples']['summary'])==30
for prefix in ['gpu-summary','gpu-raster']:
    for p in base.glob(prefix+'*.log'):bind(p)
for name in ['gpu-output-summary-prototype.ts','gpu-output-raster-summary-prototype.ts','gpu-output-summary-probe.mjs','check-gpu-summary-feedback-control.mjs','check-gpu-output-raster-cost.mjs']:bind(root/'scripts/engine-product'/name)
bind(__file__)
out=pathlib.Path(tempfile.mkdtemp(prefix='gpu-summary-progress-',dir=base))
report=dict(identity='n08-gpu-summary-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='ISOLATED_NUMERIC_COST_PROMISING_FOREIGN_STATE_FAILED_NOT_ADOPTED',previous=str(previous),contract=str(contract),productionSourcesUnchanged=spec['sources'],gates=gates,archivedSourceSubstitutions=substitutions,
 findings=[
  'User confirms no Studio flicker. Production composition, prechecks, DYNAMIC_READ, validators, fences, timeouts, budgets and all four frozen production sources remain unchanged. No production GPU summary imports, ordinary capture, installation or publication in this experiment.',
  'Unsigned integer reduction consumes every original non-morph output vertex and preserves sentinel-before-coordinate validation, first-error order, partial bounds, signedzero and subnormal bits. Morph remains unsupported by the prototype and must use the original complete binary64 CPU validation.',
  'Five TF summary gates fail at foreign state; separate nine-case isolation finds only the bound indexed transform-feedback object failing. Explicit read isolation does not fix it. Raster alternative fails the same full-state check. These failures remain actual failures, not waived or relabeled as passes.',
  'No-reduction controls reproduce GPU process exit34/context loss with only fence+flush+zero-timeout polling under foreign feedback binding. No-work/read-only controls pass. The first 10ms single-poll control failed TIMEOUT_EXPIRED and cannot establish device loss; corrected original5000ms polling produces the actual loss. Temporarily unbinding before fence and immediately restoring does not fix it. This narrows the failure but does not prove an engine or driver root cause.',
  'A separate explicitly normal-state-only raster experiment excludes the failed foreign-state block and reports foreignStateRestored=false. Its first run correctly fails because non-morph kernels cannot use the instanced morph entry. The probe is corrected to the existing non-morph contiguous entry; original numeric/error assertions remain unchanged and full-state tests are not weakened.',
  'Normal-state experiment passes108 exact comparisons and86 rejected corruptions, actual128 non-morph skin outputs including a late GPU-buffer corruption, source-byte preservation, stale/cancel guards, close/rebuild after device restoration and208 allocations/deletions with zero owned resources. No allocation fault injection or pending device-loss ownership qualification is claimed.',
  'Thirty alternating pairs after four warmups retain all raw samples. Full3MiB readback+CPU total P50/P95 is about201.9/214.1ms; integer raster copy/reduction+8KiB readback total18.8/23.4ms. These spans include actual contiguous deformation, GPU completion, task waits and extra reduction work. They are an isolated normal-state benchmark, not ordinary Studio input or physical latency. Fixed GPU prototype storage8470528bytes has not been integrated into production accounting.',
  'Targeted lint and repository typecheck pass. N08-02 remainsIMPLEMENTING and all3acceptanceNOT_RUN;20/27DONE unchanged. Listening, admin-terminal and device deferrals remain unchanged.'
 ],next='Before considering production integration, resolve or accurately classify the bound foreign-feedback fence/device failure without dropping the original state assertion. Preserve the failed baseline and determine a valid bounded state-isolation mechanism. Then add allocation-failure and pending device-loss ownership checks, production budget accounting and exact morph fallback; only after functional/lifecycle checks pass run unchanged ordinary diagnostics-off input measurements. Isolated speedup is insufficient for adoption.',limitations=['Foreign GL state gate still fails.','No new ordinary input/full-frame qualification; existing input budget remains unmet.','Morph validation and production resource accounting not implemented by this prototype.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成非morph实际GPU输出整数归约隔离试验，未接入生产：108组精确数值/错误/部分包围盒对照、86非法输出、实际128输出/晚期GPU破坏、取消/过期/恢复后重建与208资源分配释放通过。正常状态30对完整3MiB读回与8KiB摘要读回总耗时P50约201.9/18.8ms，P95约214.1/23.4ms；仅隔离成本证据。TF和整数帧缓冲完整状态门槛仍失败；无归约fence对照也在外部TF绑定下触发GPU退出34，解绑后立刻恢复仍失败。保留13项门槛全部失败/局部通过、源快照与原始样本；不跳过原状态断言，不宣称普通输入改善。生产四文件哈希不变，类型/lint通过。')
task['implementation']['remaining'][0]=report['next']+' 保留用户确认的无闪烁设置与原暂缓边界。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
