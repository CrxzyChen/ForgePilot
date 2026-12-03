"""Freeze a private fixed-size header candidate; public observations unchanged."""
import hashlib,json,re,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
SRC=ROOT/'studio/runtime-host/native-session-host.ts'
PRIOR=ROOT/'artifacts/engine-functional/r16-current-renderer-boundaries/prepared-9ifn3vea'
BASE=ROOT/'artifacts/engine-functional/r16-host-snapshot-header';BASE.mkdir(exist_ok=True)
OUT=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
prior=read(PRIOR/'contract.json');source=SRC.read_text(encoding='utf8')
current=read(PRIOR/'audit-result.json')
assert current['status']=='PASS_CURRENT_NATURAL_PRECISION_DIAGNOSTIC_ONLY'
for p,h in current['hashes'].items():assert sha(p)==h,p
edits=[dict(before='  renderSnapshot(\n',after="  // Snapshot envelopes copy only validated scalar identity fields.\n  // The public identity getter retains its full detached observation contract.\n  #snapshotIdentity() {\n    const identity = this.#presentation?.identity;\n    return identity\n      ? { session: identity.session, revision: identity.revision, tick: identity.tick }\n      : undefined;\n  }\n  renderSnapshot(\n"),
    dict(before='    const identity = this.identity,\n',after='    const identity = this.#snapshotIdentity(),\n'),
    dict(before='    const identity = this.identity;\n',after='    const identity = this.#snapshotIdentity();\n')]
candidate=source
for e in edits:
    assert candidate.count(e['before'])==1,e['before']
    candidate=candidate.replace(e['before'],e['after'])
assert source[source.index('  get identity()'):source.index('  get renderDiagnostic()')]==candidate[candidate.index('  get identity()'):candidate.index('  get renderDiagnostic()')]
(OUT/'before.ts').write_text(source,encoding='utf8');(OUT/'candidate-product.ts').write_text(candidate,encoding='utf8')
def imports(text):
    return re.sub(r"from '([^']+)'",lambda m:"from '"+(SRC.parent/m[1]).resolve().as_uri()+"'"if m[1].startswith('.')else m[0],text)
for mode,text in [('baseline',source),('candidate',candidate)]:
    p=OUT/mode;p.mkdir();(p/'host.ts').write_text(imports(text),encoding='utf8')
failurePath=ROOT/'artifacts/engine-functional/r16-host-snapshot-header/prepared-wkav1gig/baseline/result.json'
assert read(failurePath)['status']=='FAIL'
spec=dict(identity='r16-private-host-snapshot-scalar-header/2',status='FROZEN_BEFORE_HOST_ACTORS',out=str(OUT),source=str(SRC),beforeSha256=sha(SRC),sourceProject=prior['sourceProject'],runtime=str(ROOT/'target/debug/game-runtime.exe'),imageInspector=str(ROOT/'target/release/ai-game-player.exe'),font=str(ROOT/'third-party/ai-game-sans-sc/AIGameSansSC.ttf'),modes=['baseline','candidate'],edits=edits,
    work=dict(ordinaryCurrentGameProjectVersion='game-project/10',installedGameSdk='2.0.0-preview.10',voices=32,uiItems=200,synchronousSnapshotPairs=5000,advanceTicks=16,boundedInputBatchSize=8,worldCheckpointRestore=True),
    proposedBehavior='Only renderSnapshot/audioSnapshot use a fresh3-scalar header before payload access. Public identity getter,decoder ownership,validation,ordered ticks,freeze/reuse and close handling remain identical. No public protocol,SDK or resource-budget change.',
    sourceFinding='Ordinary Worker presentation() calls session.observe([]),so components are empty in this path. This is fixed small-observation overhead,not full-world copying or a proved retained heap.',
    admission='Both arms must pass identical actual-host snapshot,public-copy mutation isolation,advance/checkpoint/restore and retirement assertions. Baseline should expose10000 deep-clone calls for5000snapshot pairs; candidate must have0. Micro operation count only; no RSS,whole-Studio allocation or leak claim. Adoption additionally needs current ordinary Workbench validation.',
    limits='Headless actual runtime/Worker plus ordinary current fixture; not hardware Player/Studio window/audio output/CPU/whole memory or formal R16 qualification.',productChanged=False,qualification='NOT_RUN',formalAdmission=False,
    preservedInitialDriverFailure=str(failurePath),priorRecord=str(ROOT/'artifacts/engine-functional/r16-nursery-cap8-preflight/prepared-k_fwdmb2/record-3cx3hr2m/record.json'))
(OUT/'contract.json').write_text(json.dumps(spec,indent=2)+'\n',encoding='utf8')
inputs=[failurePath,ROOT/'scripts/engine/check-r16-host-snapshot-header.ts',Path(__file__),ROOT/'scripts/engine/check-r16-host-snapshot-header-v2.ts',SRC,ROOT/'studio/workspace/runtime-session-worker.ts',ROOT/'studio/runtime-host/native-project-session.ts',ROOT/'studio/presentation/native-world-projection.ts',ROOT/'studio/presentation/host-presentation-decoders.ts',Path(spec['runtime']),Path(spec['imageInspector']),Path(spec['font']),OUT/'contract.json',Path(spec['priorRecord'])]
inputs += [p for p in Path(spec['sourceProject']).rglob('*')if p.is_file()]
inputs += [p for p in OUT.rglob('*')if p.is_file()]
bindings=current['hashes']|{str(p):sha(p)for p in inputs}
(OUT/'bindings.json').write_text(json.dumps(bindings,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(root=str(OUT),inputs=len(bindings),productChanged=False)))
