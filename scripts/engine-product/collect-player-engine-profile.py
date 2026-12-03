"""Derive the existing ordinary4200 collector, adding full native commit windows."""
import hashlib,json,pathlib,subprocess,sys
root=pathlib.Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
base=pathlib.Path(sys.argv[1]).resolve();assert base.is_relative_to(root/'artifacts/engine-product/N08')
assert base.name.startswith('player-engine-profile-')
contract=root/'docs/development/contracts/N08-PLAYER-ENGINE-PROFILE.json'
for row in read(contract)['sources']:assert sha(root/row['path'])==row['sha256'],row['path']
baseline=read(base/'baseline.json');assert baseline['identity']=='n08-player-engine-profile/1'
package=read(baseline['package']['path']);assert package['runtime']['native']['version']=='native-player/15'and package['runtime']['native']['program']['seed']==baseline['seed']==1801
clocksource=root/'scripts/engine-product/check-player-commit-clock.mjs';clock=clocksource.read_text(encoding='utf8');clock_edits=[]
def replace_clock(before,after):
    global clock
    assert clock.count(before)==1,before
    clock=clock.replace(before,after);clock_edits.append(dict(before=before,after=after))
replace_clock('ledger.afterTick >= 720','ledger.afterTick >= 4200')
replace_clock('fixedWindow: interval(120, 720), segments: [120, 240, 360, 480, 600].map(t => interval(t, t + 120))','fixedWindow: interval(600, 4200), segments: [600, 1200, 1800, 2400, 3000, 3600].map(t => interval(t, t + 600))')
clockpath=base/'commit-clock.mjs';clockpath.write_bytes(clock.encode())
measure=base/'measure-commit.mjs';measure.write_bytes(('''import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {measureCommitClock,rejectCorruptClocks} from './commit-clock.mjs';
const [input,elapsed,output]=process.argv.slice(2),r=JSON.parse(readFileSync(input,'utf8'));
const measurement=measureCommitClock(r,Number(elapsed)),negativeControls=rejectCorruptClocks(r,Number(elapsed));
assert.equal(measurement.fixedWindow.intervals,3600);assert.equal(measurement.segments.length,6);assert.equal(negativeControls.length,14);
writeFileSync(output,JSON.stringify({measurement,negativeControls},null,2));
''').encode())
source=root/'scripts/engine/check-r18-player-profile-window.py';original=source.read_text(encoding='utf8');code=original;edits=[]
def replace(before,after):
    global code
    assert code.count(before)==1,before
    code=code.replace(before,after);edits.append(dict(before=before,after=after))
replace('ROOT = Path(__file__).resolve().parents[2]','ROOT = Path('+repr(str(root))+')')
replace("ROOT/'artifacts/engine-functional/r18-player-profile-window'","ROOT/'artifacts/engine-product/N08'")
replace("summary = verify(smoke[0], events)",'''summary = verify(smoke[0], events)
        assert summary['physicalSurfaceDimensions'] == [(1280,720)]
        assert smoke[0]['nativeUi']['viewport'] == [1280,720] and smoke[0]['nativeUi']['dpi'] == 1
        write(out/'native-window.json',smoke[0])
        clock_run=subprocess.run(['node',str(base/'measure-commit.mjs'),str(out/'native-window.json'),str((time.monotonic()-started)*1000),str(out/'commit-clock.json')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/'commit-analysis-process.json',dict(exitCode=clock_run.returncode,stdout=clock_run.stdout,stderr=clock_run.stderr))
        assert clock_run.returncode == 0, clock_run.stderr
        commit_clock=read(out/'commit-clock.json')
        summary['commitClock']=commit_clock
        assert not psutil.pid_exists(child.pid) or psutil.Process(child.pid).create_time()!=read(out/'started.json')['birth']
        summary['processRetired']=True''')
replace("'Actual ordinary Player collection coverage. No physical input, full-frame or memory qualification.'","'Current fullengine ordinary Player4200presentation and600..4200nativecommit coverage. No physical input, fullframe or memory qualification.'")
replace("status='PASS_4200_ORDINARY_PRESENTATION_COLLECTION'","status='PASS_CURRENT_ENGINE_PLAYER_PRESENTATION_AND_COMMIT_COLLECTION'")
generated=base/'collect.py';generated.write_bytes(code.encode())
method=base/'method.json';method.write_bytes((json.dumps(dict(identity='n08-player-engine-profile-collector/1',source=str(source),sourceSha256=sha(source),generated=str(generated),generatedSha256=sha(generated),edits=edits,clockSource=str(clocksource),clockSourceSha256=sha(clocksource),clockEdits=clock_edits,qualification='NOT_RUN'),indent=2)+'\n').encode())
bindingpath=base/'build-binding.json';binding=read(bindingpath)
for p in [pathlib.Path(__file__).resolve(),contract,source,clocksource,clockpath,measure,generated,method,base/'baseline.json',base/'hardware.json']:binding['protectedHashes'][str(p)]=sha(p)
bindingpath.write_bytes((json.dumps(binding,indent=2)+'\n').encode())
run=subprocess.run([sys.executable,str(generated),str(base)],cwd=root,creationflags=subprocess.CREATE_NO_WINDOW)
sys.exit(run.returncode)
