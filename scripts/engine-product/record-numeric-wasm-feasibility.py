"""Record actual synchronous numeric feasibility without promoting acceptance."""
import datetime,hashlib,json,pathlib,shutil,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for p in (base/'numeric-wasm-before-905pw8hz').iterdir():
 if p.is_file():bind(p);archives[sha(p)]=p
def verify(mapping):
 for p,h in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==h:bind(p)
  else:
   assert h in archives,(p,h)
   q=bind(archives[h]);row=dict(source=p,sha256=h,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
contracts=[bind(root/'docs/development/contracts'/name)for name in ['N08-NUMERIC-WASM-FEASIBILITY.json','N08-NUMERIC-WASM-BATCH-FEASIBILITY.json','N08-NUMERIC-WASM-SIMD-FEASIBILITY.json']]
for r in read(contracts[0])['sources']:assert sha(bind(r['path']))==sha(bind(r['snapshot']))==r['sha256']
previous=bind(base/'viewport-content-progress-vtwlb1h1/result.json');production=read(previous)['production']
for r in production:assert sha(bind(r['path']))==sha(bind(r['snapshot']))==r['sha256']
gates=[]
for label,folder in [('scalar','numeric-wasm-feasibility/run-sqMGdL'),('batch','numeric-wasm-batch-feasibility/run-JiPWlo'),('simd','numeric-wasm-simd-feasibility/run-3rFTWJ')]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p);assert g['status']=='PASS' and not g['failures'] and not g['skips'] and not g['changedInputs'] and len(g['cases'])==1 and g['cases'][0]['status']=='PASS';verify(g['hashes']);verify(g['artifactHashes']);r=g['cases'][0]['details']
 assert r['comparisons']==356 and r['rejections']==222 and r['pairs']==60 and r['bytes']==3145728 and r['segments']==128 and r['vertices']==49152 and r['gpu']['real'] and r['gpu']['bufferRetired'] and r['memoryBytes']==3342336 and r['fullByteHashes'] and r['exactSignedZeroAndPartialBounds'] and r['thresholdNeighbours'] and r['imports']==[]
 assert len(r['samples']['js'])==len(r['samples']['wasm'])==60
 for mode in ['js','wasm']:
  for field,stats in r['timing'][mode].items():
   values=sorted(row[field]for row in r['samples'][mode]);assert all(v>=0 for v in values);assert abs(stats['p50']-statistics.median(values))<1e-9 and stats['p95']==values[56] and stats['maximum']==max(values)
 paired={field:statistics.median(b[field]-a[field]for a,b in zip(r['samples']['js'],r['samples']['wasm']))for field in ['total','clear','read','numeric']}
 compiler=next(p for p in g['artifactHashes']if p.endswith('compiler.json'));c=read(compiler);assert c['imports']==[] and '--target' in c['args'] and 'wasm32-wasip1' in c['args']
 if label=='simd':assert 'target-feature=+simd128' in c['args'] and paired['total']<-.3 and paired['numeric']<-.2
 gates.append(dict(label=label,path=str(p),case=g['cases'][0],pairedMedianDifferenceMs=paired,compiler=compiler))
for name in ['skin-output-wasm-feasibility.rs','check-numeric-wasm-feasibility.mjs','record-numeric-wasm-feasibility.py']:bind(root/'scripts/engine-product'/name)
for p in base.glob('numeric-wasm*.log'):
 if not p.name.endswith('-record.log'):bind(p)
out=pathlib.Path(tempfile.mkdtemp(prefix='numeric-wasm-progress-',dir=base))
report=dict(identity='n08-numeric-wasm-feasibility-progress/1',status='ACTUAL_SIMD_NUMERIC_FEASIBILITY_PASSED_PRODUCTION_INTEGRATION_PENDING',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=list(map(str,contracts)),productionUnchanged=production,gates=gates,archivedSourceSubstitutions=substitutions,
 findings=[
  'No installation:existing rustc wasm32-wasip1 compiles no_std no-allocator module with0imports. Rust source authoritative;compiler/version/args and exactbinaryhash recorded. Stripped batch module2140bytes;SIMD replaces only full16lane finite predicate with standard exactFloat32 classification. Norm/orthogonality arithmetic stays binary64 and original error/bounds order.',
  'Actual Electron WebGL2 upload/fence then directgetBufferSubData into normal JS or WASMmemory Float32Array;each branch clears original3MiB before readback and validates128segments/49152vertices.60alternating warmed pairs per trial. Includes metadata/bounds setup/return. Original fullbyteSHA preserved before/after;GPU buffer deleted. WebAssembly memory3,342,336bytes (3MiB data+192KiB reserved/rounding),capped16MiB+192KiB;physicalGC/RSS andproductionretirement notqualified.',
  'All3experiments356 comparisons/222rejections withall16lanes poisoned byNaN/±Inf atfirst/middle/last vertices,morph/nonmorph modes,thresholdFloat32neighbours,signedzero,preexistingnonfinitebounds andpartialerrorbounds. Scalar andbatch both checked inbatch/SIMDexperiment. ExactcurrentJS kernelreference;earlier independent-original kernel assertions remain unchanged.',
  'Scalar median readback+numeric3.90msJS/3.75msWASM,insufficient. Corrected timing dispatch to statically boundJS and testedonebatchcall instead128hostcalls:3.70/4.00ms,alsoinsufficient. Preserved both exactsources andbinaries. StandardSIMD fullfinite predicate:3.75/3.10ms medians;per-pair totaldelta median-0.400000ms,numericdelta-0.300000ms. This is an isolated feasibility signal,not anordinaryinput orfullframe claim;noquantiles added orGPUclock subtraction.',
  'Production EngineViewport/contentsource,selectedpool andJS numeric kernel remainbyteidentical to acceptedpreviousbaseline. Latest ordinaryinput99.1169ms(singlePASS) and107.4327msFAIL stillestablishno stable100ms qualification. No productionperformance acceptance promoted.'
 ],next='Freeze and implement bounded optional synchronous WASM scratch ownership on ordinary selected async pool, with source/binary reproducibility, fixed descriptor/range validation,allnumericchecks,error/partialbounds parity andfallback to unchanged JS for unsupported/non-owned cases. Account completeWASMmemory plusmetadata,avoid extra copy,retire references onpool/device/session/failure paths,coverchunked>16MiB transactions andoldliveoutputconservation. Use original GPU/readback/lifecycle assertions plusactualadmittedGame/ScenePNG andordinary120inputcontrol;onlyadopt if ordinary costs supportit. No new SDK,publicpointer,Worker,installation orbudgetrelaxation.',limitations=['Diagnostic kernels only. NoordinaryproductionWASM integration,fullframe16.7ms orstableinput100ms acceptance.','N08-02 IMPLEMENTING/all3acceptanceNOT_RUN. N06listening/N08-01administrator terminal and all external device deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance']) and not any('numeric-wasm-progress-'in e for e in task['evidence']);shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成真实Electron同步WASM数值验证可行性，生产未改：使用已安装rustc wasm32-wasip1、0导入no_std模块，不安装工具。3组各356数值对照/222拒绝覆盖所有16lane NaN/±Inf、阈值邻点、负零和错误部分bounds；每组60交替配对，从实际已栅栏GPU缓冲直接回读3MiB并完整验证128段，前后全字节SHA一致、GPU缓冲释放。标量总中位3.90→3.75ms；静态JS对照/整批单调用3.70→4.00ms，不足采用。标准SIMD只等价替换16lane有限性检查，范数/正交性仍binary64，合计中位3.75→3.10ms，配对总差-0.40ms、数值差-0.30ms；内存3,342,336字节含192KiB额外容量，非物理内存资格。原源码/二进制/编译参数及两弱收益版本保留。此为下一步生产试点依据，不证明输入延迟或完整帧达标；当前99.1169ms单轮PASS/107.4327msFAIL基线不变。')
task['implementation']['remaining'][0]='按N08-NUMERIC-WASM可行性证据继续普通输入优化：冻结后将同步整批WASM试点接入普通selected异步池，保留完整原数值校验和失败顺序，覆盖源码/二进制复现、私有descriptor/范围验证、完整内存记账、分块、取消/设备/会话/失败销毁和旧live输出守恒；泛型/不支持环境保持原JS，避免额外拷贝或Worker周转。运行原GPU/回读/生命周期断言、真实Game/Scene图像及普通120输入对照后决定采用，不把约0.40ms配对微测收益当输入资格。保持当前无闪烁合成/READ/2预检查/负载预算。稳定100ms和整帧16.7ms仍待验收，N08-02三项NOT_RUN、N06/N08-01暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
