"""Current-source admission of the unchanged native input/GPU-close slice only."""
import hashlib,json,math,sys,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from r16_raw_profile_evaluator import evaluate_groups,elapsed_ms,load_policy
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
matrix_path=Path(sys.argv[1]).resolve();audit_path=Path(sys.argv[2]).resolve()
matrix,audit=read(matrix_path),read(audit_path);binding_path=Path(matrix['nativeBuild']);binding=read(binding_path)
assert matrix['status']=='PASS_SCOPED_COLLECTION' and len(matrix['cases'])==12 and not matrix['failures'] and not matrix['skips'] and not matrix['changedInputs']
assert matrix['hardwareBefore']==matrix['hardwareAfter'] and matrix['dpiSelection']==[1,1.5] and matrix['missingCurrentDpi']==[192]
assert audit['status']=='PASS_SCOPED_EVIDENCE' and len(audit['cases'])==7 and all(c['status']=='PASS' for c in audit['cases'])
assert binding['identity']=='r16-player-source-readmission/1' and binding['status']=='PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY' and binding['productEditedThisStage'] is False
assert binding['compilerProfile']['opt_level']=='3' and not binding['compilerProfile']['test'] and not binding['compilerProfile']['debug_assertions']
hashes={**matrix['hashes'],**matrix['artifactHashes'],**audit['hashes'],**binding['sourceHashes'],**binding['protectedHashes']}
for p in [matrix_path,audit_path,binding_path,Path(__file__),ROOT/'scripts/engine/r16_raw_profile_evaluator.py',ROOT/'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json']:hashes[str(p)]=sha(p)
def check(pair):p,h=pair;assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(check,hashes.items()))
policy_path=ROOT/'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json';policy=load_policy(policy_path,'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669')
groups=[];summaries=[];gpu_count=0;identities=set()
for c in matrix['cases']:
 raw_path=Path(c['destination'])/'result.json';raw=read(raw_path)
 assert (raw['pid'],raw['birthFileTime100ns']) not in identities;identities.add((raw['pid'],raw['birthFileTime100ns']))
 assert raw['status']=='PASS' and len(raw['actions'])==20 and raw['dpi']==c['dpi']
 values=[elapsed_ms(a['startedNs'],a['acceptedCapture']['completedNs']) for a in raw['actions']]
 assert all(math.isclose(v,a['upperBoundMs'],rel_tol=1e-12,abs_tol=1e-9) for v,a in zip(values,raw['actions']))
 close=raw['close']['close']['completedMs'];series={'R16.inputToComposedPixelP95Ms':values,'R16.closeMaxMs':[close]}
 ended=next(row for row in raw['trace'] if row['stage']=='window-loop-ended')
 if c['observed']:
  gpu=ended['details']['gpuFrameTimings'];assert gpu['status']=='MEASURED' and not gpu['scopeErrors'] and gpu['omittedSubmissions']==0
  duration=[elapsed_ms(v['rawStart'],v['rawEnd'])*gpu['timestampPeriodNs'] for v in gpu['samples']]
  assert all(math.isclose(v,s['renderPassMs'],rel_tol=1e-12,abs_tol=1e-12) for v,s in zip(duration,gpu['samples']))
  series['R16.gpuMainPassP95Ms']=duration;gpu_count+=len(duration)
 else:assert 'gpuFrameTimings' not in ended['details']
 groups.append({'id':c['id'],'host':'Native Player','dpi':c['dpi'],'repetition':c['repetition'],'observation':c['observed'],'series':series})
 summaries.append({'id':c['id'],'pid':raw['pid'],'birth':raw['birthFileTime100ns'],'actions':20,'originalInputP95Ms':raw['p95UpperBoundMs'],'closeMs':close,'gpu':c['gpuAudit']})
numeric=evaluate_groups(groups,policy,['SCOPED_INPUT_CLOSE_FIXTURE_NOT_COMPLETE_FRAME_OR_CAPACITY_PROFILE','NATIVE_MAIN_PASS_PRESENT_SUBMITTED_EXCLUDES_STUDIO_COMPOSITOR_SCANOUT','CURRENT_192_DPI_NOT_COLLECTED','BOUNDED_MEMORY_TREND_AND_OBSERVER_QUALIFICATION_INCOMPLETE','SECOND_PHYSICAL_AUDIO_ENDPOINT_DEFERRED_NOT_RUN'])
assert not numeric['numericFailures']
for result,summary in zip(numeric['groups'],summaries):assert result['metrics'][0]['selected']==summary['originalInputP95Ms']
base=ROOT/'artifacts/engine-functional/r16-player-source-readmission';out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
record={'identity':'r16-player-source-readmission-record/1','status':'CURRENT_SCOPED_NATIVE_INPUT_GPU_CLOSE_VERIFIED','acceptancePolicy':{'identity':policy['identity'],'sha256':sha(policy_path)},'contract':'docs/testing/R16-PLAYER-SOURCE-READMISSION-v1.json','matrix':str(matrix_path),'audit':str(audit_path),'build':str(binding_path),'summary':{'parents':12,'actions':240,'actualDpi':[96,144],'missingCurrentDpi':[192],'gpuRawSamples':gpu_count,'maxInputP95Ms':max(r['originalInputP95Ms'] for r in summaries),'maxCloseMs':max(r['closeMs'] for r in summaries),'sourceInputs':len(binding['sourceHashes']),'changedOrNewSources':len(binding['changedSources']),'originalAuditGroups':7},'groups':summaries,'numericEvaluation':numeric,'hashes':hashes,'productEditedThisStage':False,'qualification':'INCOMPLETE','formalAdmission':False,'scope':'Current private Release build, original unchanged12 ordinary input/pixel/audio/CPU-profile journeys and explicit raw GPU identity/readback audit; exact declared sources/artifacts match. Original failure records and missing192DPI retained. This readmits only the executed native slice; no whole functional/measurement profile, Studio compositor, memory, physical scanout, fault path readmission or installation claim.'}
(out/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(out/'record.json'),'sha256':sha(out/'record.json'),'bindings':len(hashes),'summary':record['summary']},ensure_ascii=False))
