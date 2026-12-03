"""Bind the complete current compiled nonignored suite without claiming ignores."""
import hashlib,json,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BINDING=ROOT/'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/test-binding.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):
    with Path(p).open('x',encoding='utf8')as f:json.dump(v,f,indent=2)
binding=read(BINDING);assert binding['status']=='PASS_CURRENT_DEBUG_TEST_BUILD_ONLY'
assert binding['compilerProfile']==dict(opt_level='3',debuginfo=2,debug_assertions=True,overflow_checks=True,test=True)
inputs=dict(binding['sourceHashes'])
for p,h in inputs.items():assert sha(p)==h,p
exe=binding['snapshot'];assert sha(exe)==binding['sha256']
parent=ROOT/'artifacts/engine-functional/r16-current-player-default-suite';parent.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=parent));(out/'temp').mkdir()
lists={};metadata=[]
for mode in ['all','ignored']:
    args=[exe,*(['--ignored']if mode=='ignored'else[]),'--list','--test-threads=1']
    r=subprocess.run(args,cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
    assert r.returncode==0
    p=out/(mode+'-list.txt');p.write_bytes(r.stdout);inputs[str(p)]=sha(p)
    names=[l[:-6]for l in r.stdout.decode('utf8').splitlines()if l.endswith(': test')]
    assert len(names)==len(set(names))==(412 if mode == 'all' else 110);lists[mode]=names
    metadata.append(dict(command=args,exitCode=0,compiledCount=len(names),gpuContexts=0,executedTests=0))
selected=[n for n in lists['all']if n not in set(lists['ignored'])];assert len(selected)==302
prior=ROOT/'artifacts/engine-functional/r16-color-srgb8-resolve/prepared-15ncxpif/record-sv4oj7qi/record.json'
for p in [BINDING,Path(exe),Path(__file__).resolve(),ROOT/'scripts/engine/run-r16-current-player-default-suite.py',prior]:inputs[str(p)]=sha(p)
spec=dict(identity='r16-current-player-default-302-suite/1',status='FROZEN_BEFORE_DEFAULT_TEST_ACTOR',out=str(out),testExecutable=exe,testExecutableSha256=sha(exe),
    command=[exe,'--nocapture','--test-threads=1'],inputs=inputs,allCompiledIdentities=lists['all'],ignoredIdentities=lists['ignored'],selectedNonignoredIdentities=selected,
    metadata=metadata,compilerProfile=binding['compilerProfile'],sourceInputCount=len(binding['sourceHashes']),priorRecord=str(prior),
    admission='One actual current snapshot test process,all302nonignored tests,all110originalignore attributes explicitlyretained. Requireevery selectedidentity toexecute andallharnesssummary counts. No ignoredcase execution or original assertion changes;metadata lists arenot executions.',
    environment=dict(TEMP=str(out/'temp'),TMP=str(out/'temp')),
    scope='Current byte-bound debug opt3/assertions-enabled Player default302test regression only. IgnoredGPU/device/fixture112ledger remains separate. Not allRust/crates,Release/window/SDK/currentignored admission orR16performance qualification.',
    productSourceChanged=False,originalTestsAndAssertionsChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(out/'contract.json',spec);print(json.dumps(dict(out=str(out),status=spec['status'],selected=302,compiledIgnored=110,bindings=len(inputs))))
