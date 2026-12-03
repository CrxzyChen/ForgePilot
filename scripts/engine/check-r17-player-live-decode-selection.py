import hashlib,json,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];base=ROOT/'artifacts/engine-functional/r17-player-live-decode';out=Path(tempfile.mkdtemp(prefix='selection-',dir=base));binary=ROOT/'target/debug/ai-game-player.exe'
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
flag='--observe-player-resource-decode';version='native-player-live-decode/1'
jobs=[('missing',[flag]),('unknown',[flag,'unknown/1']),('duplicate',[flag,version,flag,version]),('verify',[flag,version,'--verify']),('inspector',[flag,version,'--inspect-audio-stdin']),('offscreen',[flag,version,'--render-snapshot'])]
sources=[Path(__file__),ROOT/'docs/design/R17-PLAYER-LIVE-DECODE-v1.json',ROOT/'crates/player/src/resource_decode_live.rs',ROOT/'crates/player/src/main.rs',binary];hashes={str(p):sha(p) for p in sources};rows=[]
for name,args in jobs:
 run=subprocess.run([str(binary),*args],input=b'',capture_output=True,timeout=10);row=dict(id=name,args=args,exitCode=run.returncode,stdout=run.stdout.decode(),stderr=run.stderr.decode());rows.append(row)
 assert row['exitCode']==1 and row['stdout']=='' and row['stderr']=='[player] PLAYER_DECODE_OBSERVATION_SELECTION\r\n'.replace('\r\n','\n'),row
# A selected failure before window creation must still emit honest empty data.
args=[flag,version,'--package',str(out/'absent.player.json')];run=subprocess.run([str(binary),*args],capture_output=True,timeout=10);failure=dict(args=args,exitCode=run.returncode,stdout=run.stdout.decode(),stderr=run.stderr.decode());report=json.loads(run.stdout)
assert run.returncode==1 and report['succeeded'] is False and report['data']['records']==[] and report['outstandingContexts']==0 and report['complete'] is True
for p,h in hashes.items():assert sha(p)==h,p
result=dict(identity='r17-player-live-decode-selection/1',status='PASS',hashes=hashes,cases=rows,selectedFailure=failure,scope='Actual early CLI rejection and selected pre-window failure; no window or playback claim.',qualification='NOT_RUN',formalAdmission=False);path=out/'result.json';path.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(dict(path=str(path),rejections=len(rows),selectedFailures=1)))
