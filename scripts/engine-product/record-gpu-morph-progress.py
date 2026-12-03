"""Bind conservative morph proof, actual failures/fixes and production integration boundary."""
import datetime,hashlib,json,pathlib,shutil,tempfile
from fractions import Fraction
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['gpu-summary-before-ydvqe3i_','gpu-poll-isolation-before-n16hn2p8','gpu-poll-isolation-withdrawn-bbf8prou','gpu-morph-before-wrx5zkgv']:
    for p in (base/folder).rglob('*'):
        if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
previous=bind(base/'gpu-feedback-progress-p6qfmhmz/result.json');verify(read(previous)['hashes'])
contract=bind(root/'docs/development/contracts/N08-GPU-MORPH-CERTIFICATE.json')
integrity=bind(root/'docs/development/contracts/N08-GPU-CERTIFICATE-READBACK-INTEGRITY.json')
integration=bind(root/'docs/development/contracts/N08-GPU-MORPH-ORDINARY-INTEGRATION.json')
for row in read(integration)['sources']:assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
delta=Fraction(1,65536);proof=Fraction(1,2048)+3*(4*delta+delta*delta)+Fraction(1,2**40)
assert proof==Fraction(read(contract)['proof']['upperErrorRational']) and proof<Fraction(1,1000)
entries=[
 ('initial-morph','gpu-morph-certificate/run-38EjvI',1,1),
 ('named-default-state','gpu-morph-certificate/run-wHTV12',1,1),
 ('initial-morph-lifetime','gpu-morph-lifetime/run-F1Z6LE',1,1),
 ('silent-read-draw-failure','gpu-certificate-integrity/run-QBlcYK',2,4),
 ('read-draw-invalidation','gpu-certificate-integrity/run-okxF5U',4,4),
 ('silent-pack-failure','gpu-certificate-integrity/run-ovgVIl',5,6),
 ('pack-invalidation','gpu-certificate-integrity/run-MjAKDa',6,6),
 ('all-integrity-controls','gpu-certificate-integrity/run-iF5nvG',7,7),
 ('final-morph','gpu-morph-certificate/run-1nzARX',1,1),
 ('final-morph-lifetime','gpu-morph-lifetime/run-JzoGPw',1,1),
]
gates=[]
for label,folder,passing,total in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert len(g['cases'])==total and sum(c['status']=='PASS'for c in g['cases'])==passing
    assert g['status']==('PASS'if passing==total else'FAIL')and len(g['failures'])==total-passing
    assert not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),status=g['status'],scope=g['scope'],cases=g['cases'],failures=g['failures']))
final=gates[-2]['cases'][0]['details'];life=gates[-1]['cases'][0]['details']
assert final['arithmeticCases']==2048 and final['comparisons']==344 and final['rejections']==290 and final['validFallbacks']==26
assert final['certified']==28 and final['fallbacks']==316 and final['settledNamedAndDefaultForeignStateRestored']
assert final['actualMorphOutputs']==128 and final['actualMorphVertices']==49152 and final['randomCertifiedVertices']==8192
assert final['allocated']==final['deleted']==465 and final['ownedAfterClose']==0
assert final['pairs']==30 and len(final['samples']['certificate'])==30 and all(not s['fallback']and s['bytes']==8192 for s in final['samples']['certificate'])
assert len(life['faults'])==12 and life['ownedAfterClose']==0 and life['allocated']==life['deleted']
for key in ['pendingClose','nullFenceRecovery','pendingDeviceLoss','actualOutputAfterRestore']:assert life[key]
for prefix in ['gpu-morph-','gpu-certificate-']:
    for p in base.glob(prefix+'*.log'):bind(p)
for name in ['gpu-morph-certificate-prototype.ts','gpu-morph-certificate-probe.mjs','check-gpu-morph-certificate.mjs','check-gpu-morph-lifetime.mjs','check-gpu-certificate-readback-integrity.mjs','gpu-output-raster-summary-prototype.ts']:bind(root/'scripts/engine-product'/name)
bind(__file__);out=pathlib.Path(tempfile.mkdtemp(prefix='gpu-morph-progress-',dir=base))
report=dict(identity='n08-gpu-morph-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='MORPH_CERTIFICATE_IMPLEMENTED_ISOLATED_PARITY_LIFETIME_INTEGRITY_PASS_PRODUCTION_NOT_YET_INTEGRATED',previous=str(previous),contract=str(contract),integrityContract=str(integrity),integrationContract=str(integration),gates=gates,archivedSourceSubstitutions=substitutions,
 proof=dict(q16ErrorUpperBound=str(delta),acceptedNormDotBound=str(Fraction(1,2048)),binary64AndQuantizationUpperBound=str(proof),strictlyBelowOriginalTolerance=proof<Fraction(1,1000),arithmetic='16-bit limb unsigned products, high/low carry/borrow, separate positive/negative dot sums; all Q16 magnitudes<=131072. No GPU floating-point norm or tolerance comparison.'),
 findings=[
  'Implemented actual integer morph certificate on the original raster storage path. All16 lane bit patterns must be finite; normal.w exactly+1, tangent.w exactly+1/-1 and direction components bounded before Q16 conversion. Exact integer squared norm/dot bounds conservatively prove original binary64 tests. Any uncertified block causes complete original CPU validation and no bounds mutation; malformed proof aborts rather than publishing.',
  'Same GLSL arithmetic passes2048 independent BigInt-product/Q16 quantization oracles including limb/carry edges.344 actual output comparisons include all16 lanes with4NaN/Inf patterns at4vertices around block boundaries, threshold-adjacent norm/dot directions, signedzero/subnormal/extreme coordinates, first-error order, initialNaN/infinite bounds, malformed statuses,8192random valid direction frames and actual128-output49152vertex morph+instanced skinning.',
  'Final comparisons contain28certified batches and316whole-CPU fallbacks, including290original CPU rejections and26valid-but-conservatively-uncertain cases. Actual late GPU sentinel corruption and valid near-threshold output both fall back with exact original results. All original GPU source bytes remain unchanged. This is conservative acceptance, not a replacement tolerance or GPU approximate rejection.',
  'Settled external READ-buffer state tests now cover both named and default TF objects with indexed bindings, plus original framebuffer/pack/unpack/program/VAO/texture/sampler states.465owned allocations/deletions and zero resources. Original pending READ-shadow/TF browser failure is still preserved separately; no transient unbinding workaround returned.',
  'Failure injection exposed stale valid certificate reuse: initial silent CPU read and silent raster draw incorrectly accepted an invalid next output (2/4PASS baseline). Clear private framebuffer and CPU scratch before reuse plus complete certificate bounds/status checks fixed those. Additional silent pack transfer still incorrectly accepted stale data (5/6PASS baseline); invalidating the private pack buffer before readPixels fixed it. Final7/7 controls cover silent/partial read,draw,pack and partial coordinate word; all reject or fall back before mutating bounds. Both actual failed baselines and snapshots retained.',
  'New morph shader retains all10allocation failures plus compile/link failures (12cases), null-fence recovery, pending close, immediate device loss, cleanup and actual new certified output after restore. Final lifetime passes after all invalidation changes. Production ownership/budgets remain untested and unchanged.',
  'Final30alternating actual morph pairs after4warmups: full totalP50/P95 approximately190.35/200.9ms versus certificate16.05/19.2ms, all30certificate pairs certified. Explicit application readback3145728B versus8192B, with extra source copy/raster/pack invalidation work included in timing. Chromium may still perform automatic READ-buffer shadow copies; no claim of eliminating all GPU transfer or ordinary input latency. This hidden isolated benchmark is not ordinary qualification.',
  'Frozen production integration contract requires using the pool existing fence and publication transaction, complete original GPU/CPU/scratch accounting, original full fallback, pending-use ownership and ordinary120input candidate/control evidence. Production four original sources unchanged. Type/lint pass;20/27DONE, N08-02IMPLEMENTING and all3acceptanceNOT_RUN unchanged.'
 ],next='Implement the frozen ordinary integration contract now: production-owned bounded morph certificate dispatch/read under existing SelectedSkinOutputPool fence, full original fallback and accounted resource lifetime. Verify against frozen old pool, budgets/faults/GLstate/pending-release/device/ordinary Game+Scene; only then run unchanged diagnostics-off ordinary120input measurement. Do not repeat non-morph or isolated microbenchmark work as a substitute for integration.',limitations=['No production imports or ordinary input/fullframe qualification yet.','Original pending external READ-shadow/TF platform baseline remains failed.','No-flicker settings and original listening/admin/device deferrals retained.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('实现GPU morph整数保守证明原型：Q16量化与64位整数积/和，不使用GPU浮点阈值替代原binary64校验；不确定整批回退原CPU。2048整数运算、344对照通过，含290非法输出/26有效边界回退、8192随机方向、实际128路morph与晚期GPU破坏；具名/默认TF等完整已完成状态恢复、465资源归零。修复实测发现的旧证明复用：保留2/4与5/6失败基线，补齐GPU framebuffer/pack/CPU scratch失效与字段校验后7/7故障拒绝发布。12构造故障、空fence恢复、pending关闭/设备丢失重建通过。隔离30对总耗时P95约200.9/19.2ms，不能代表普通输入；冻结普通池现有fence/预算/所有权集成合同，生产四文件未改。类型/lint通过，验收不推进。')
task['implementation']['remaining'][0]=report['next']+' 保留无闪烁与原暂缓边界。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
