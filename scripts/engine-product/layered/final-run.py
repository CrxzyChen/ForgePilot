"""Preserved ordinary replay, with distinct archive and live-workspace provenance.

Only the driver/source binding and diagnostic declaration vary. The ordinary JS
launcher, fixture, controls, budget, frame capacity and retirement are unchanged.
"""
from pathlib import Path
import argparse,json,os,sys
from sources import ROOT,sha,native_sources,host_sources,write_new
p=argparse.ArgumentParser();p.add_argument('mode',choices=['player','studio']);p.add_argument('label');p.add_argument('--variant',required=True,choices=['baseline','final']);p.add_argument('--diagnostic',action='store_true');a=p.parse_args()
b='artifacts/engine-product/N11/';jr=lambda p:json.loads((ROOT/p).read_bytes())
frozen=jr(b+'final-before-01/native.json');assert frozen==native_sources() and jr(b+'final-before-01/host.json')==host_sources()
binding=b+('build-ordinary-baseline-01' if a.variant=='baseline' else 'build-ordinary-application-final-01')+'/binding.json'
expected=jr(b+'baseline-20261111/native-sources.json') if a.variant=='baseline' else frozen
assert jr(binding)['sources']==expected
archive=b+('baseline-20261111' if a.variant=='baseline' else 'final-before-01')
freeze=jr(archive+'/freeze.json');assert sha(ROOT/archive/'source.zip')==freeze.get('sourceZipSha256',freeze.get('snapshotSha256'))
method=ROOT/b/('final-method-'+a.label);method.mkdir(exist_ok=False)
original=Path(__file__).with_name('run.py');source=original.read_text(encoding='utf8');changes=[]
def change(before,after):
 global source
 assert source.count(before)==1,(before,source.count(before));source=source.replace(before,after);changes.append(dict(before=before,after=after))
change("assert native==binding['sources'],'Native code differs from executable'","assert native==json.loads((ROOT/'artifacts/engine-product/N11/final-before-01/native.json').read_bytes()),'Workspace differs from final freeze'; assert binding['sources']==executable_sources")
change("'nativeBefore':native,'hostBefore':host", "'nativeBefore':native,'hostBefore':host,'executableSources':executable_sources,'executableSourceArchive':source_archive,'variant':variant")
if a.diagnostic:
 hook_source=ROOT/'artifacts/instance-render-240-20261109/profile-child-env-v2.mjs'
 hook_text=hook_source.read_text(encoding='utf8');assert hook_text.count("timeline==='tails'?'3000':''")==1
 hook=method/'diagnostic-hook.mjs';hook.write_text(hook_text.replace("timeline==='tails'?'3000':''","timeline==='tails'?'0':''"),encoding='utf8',newline='\n')
 change("hook=ROOT/'artifacts/instance-render-240-20261109/profile-child-env-v2.mjs'",'hook=Path('+repr(str(hook))+')')
 change("'diagnostic':'off','backend':'vulkan','backendValidation':'off','gpuPassProfile':'off'","'diagnostic':'tails','backend':'vulkan','backendValidation':'off','gpuPassProfile':'on'")
 change("'tailWarmup':None,'native':'current'","'tailWarmup':0,'native':'source-bound-diagnostic'")
 change("GPU_WORK_WINDOW_PROFILE='off',INSTANCE_RENDER_TIMELINE='off',INSTANCE_RENDER_TAIL_WARMUP=''","GPU_WORK_WINDOW_PROFILE='on',INSTANCE_RENDER_TIMELINE='tails',INSTANCE_RENDER_TAIL_WARMUP='0'")
 change("'--diagnostic','off','--backend'","'--diagnostic','tails','--backend'")
 change("'--gpu-pass-profile','off'","'--gpu-pass-profile','on'")
else:change("'native':'current'","'native':'source-bound-comparison'")
change("Path(__file__).resolve(),Path(__file__).with_name('sources.py')","Path(__file__).resolve(),Path(__file__).with_name('sources.py'),driver_source,method_source,source_archive_path,ROOT/'docs/development/contracts/N11-12-OVERALL-ACCEPTANCE.md'")
entry=method/'driver.py';entry.write_text(source,encoding='utf8',newline='\n')
write_new(method/'method.json',dict(original=str(original),originalSha256=sha(original),driver=str(entry),driverSha256=sha(entry),changes=changes,variant=a.variant,executableSources=archive,diagnostic=a.diagnostic,rule='nativeBefore/After refer to current workspace; executableSources refer to immutable binary provenance. No old source restored.'))
sys.argv=[str(original),a.mode,a.label,'--binding',binding]
exec(compile(source,str(entry),'exec'),dict(__name__='__main__',__file__=str(original),executable_sources=expected,source_archive=archive,source_archive_path=ROOT/archive/'source.zip',variant=a.variant,driver_source=Path(__file__).resolve(),method_source=method/'method.json'))
