"""Isolate the original Player and add explicit bounded work measurements."""
import hashlib,json,os,re,shutil,subprocess,sys,tempfile,tomllib,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
CONTRACT=ROOT/'docs/testing/R16-NATIVE-ORDINARY-AUDIO-WORK-OBSERVATION-V2.json'
NAME='ai-game-player-audio-work-observer-v2'
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def run(out,label,command):
    with (out/(label+'.stdout.txt')).open('w',encoding='utf8') as stdout,(out/(label+'.stderr.txt')).open('w',encoding='utf8') as stderr:
        result=subprocess.run(command,cwd=ROOT,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
    write(out/(label+'.json'),dict(command=command,exit=result.returncode))
    assert result.returncode==0,(out/(label+'.stderr.txt')).read_text(encoding='utf8')[-10000:]
    return result
def current(p):
    r=read(p);assert r['status']=='PASS' and not r.get('changedInputs') and not r.get('skips')
    bindings={str(Path(p).resolve()):sha(p)}
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():assert sha(q)==h,q;bindings[str(Path(q).resolve())]=h
    return r,bindings
def main():
    base=ROOT/'artifacts/engine-functional/r16-native-audio-work';base.mkdir(parents=True,exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='prepared-v2-',dir=base));iso=out/'isolated-root';failure=None;bindings={};copies={};edits=[]
    try:
        contract=read(CONTRACT);assert contract['status']=='FROZEN_BEFORE_OBSERVER_IMPLEMENTATION'
        original,bindings=current(ROOT/contract['sources']['originalPlayerBuild'])
        original_binary=ROOT/original['cases'][0]['details']['binary'];binary_before=sha(original_binary)
        for p in [Path(__file__).resolve(),CONTRACT,ROOT/'scripts/engine/r16-native-audio-work-meter.rs']:
            bindings[str(p)]=sha(p)
        workspace=tomllib.loads((ROOT/'Cargo.toml').read_text(encoding='utf8'))
        for member in workspace['workspace']['members']:
            shutil.copytree(ROOT/member,iso/member,ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
        for folder in ['schemas','templates','sdk','fixtures/engine','third-party/noto-sans-sc','third-party/ai-game-sans-sc']:
            shutil.copytree(ROOT/folder,iso/folder,ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
        for p in ['Cargo.toml','Cargo.lock']:shutil.copyfile(ROOT/p,iso/p)
        # Filtered cargo tests still compile every Player test module. Preserve
        # their literal include resources, including existing historical tests.
        for origin in (ROOT/'crates/player').rglob('*.rs'):
            for reference in re.findall(r'include_(?:str|bytes)!\(\s*"([^"]+)"\s*\)',origin.read_text(encoding='utf8')):
                resource=(origin.parent/reference).resolve();assert resource.is_relative_to(ROOT),resource
                target=iso/resource.relative_to(ROOT)
                if not target.exists():
                    target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(resource,target)
        for p in iso.rglob('*'):
            if p.is_file():
                origin=ROOT/p.relative_to(iso);assert sha(p)==sha(origin)
                copies[str(p)]=dict(original=str(origin),originalSha256=sha(origin));bindings[str(origin)]=sha(origin)
        def edited(relative,patches):
            path=iso/relative;source=path.read_text(encoding='utf8');before=source
            for p in patches:
                assert source.count(p['original'])==p.get('occurrences',1),(relative,p['original'],source.count(p['original']))
                source=source.replace(p['original'],p['replacement'])
            path.write_text(source,encoding='utf8');restored=path.read_text(encoding='utf8')
            for p in reversed(patches):
                assert restored.count(p['replacement'])==p.get('occurrences',1)
                restored=restored.replace(p['replacement'],p['original'])
            assert restored==before
            edits.append(dict(original=str(ROOT/relative),generated=str(path),patches=patches,
                originalSha256=sha(ROOT/relative),generatedSha256=sha(path),reverseTextEquality=True))
        edited('crates/player/src/main.rs',[
            dict(original='fn run() -> Result<(), String> {',replacement='mod r16_audio_work_observer;\n\nfn run() -> Result<(), String> {'),
            dict(original='    let arguments = env::args_os().skip(1).collect::<Vec<_>>();',replacement='    let arguments = env::args_os().skip(1).collect::<Vec<_>>();\n    r16_audio_work_observer::initialize(&arguments);'),
            dict(original='        self.sync_native_audio();\n        self.started = true;',replacement='        self.sync_native_audio();\n        r16_audio_work_observer::observe(self.tick,"after-audio-sync",||self.native_audio.as_ref().and_then(|a|a.observation()));\n        self.started = true;'),
            dict(original='            audio.finish()?;\n        }\n        self.native_audio.take();',replacement='            audio.finish()?;\n            r16_audio_work_observer::observe(self.tick,"after-audio-owner-retirement",||audio.observation());\n        }\n        self.native_audio.take();'),
            dict(original='    retired?;\n    if app.window_input_probe.is_some()',replacement='    r16_audio_work_observer::finish(app.tick,retired.is_ok());\n    retired?;\n    if app.window_input_probe.is_some()')])
        edited('crates/player/src/native_audio_voice_batch.rs',[
            dict(original='    permits: [Option<Arc<AtomicBool>>; 2],',replacement='    permits: [Option<Arc<AtomicBool>>; 2],\n    r16_meter: crate::r16_audio_work_observer::SampleMeter,'),
            dict(original='.map(|s| s * f32::from_bits(self.control.gain.load(Ordering::Acquire)))',replacement='.map(|s| { self.r16_meter.sample(); s * f32::from_bits(self.control.gain.load(Ordering::Acquire)) })'),
            dict(original='        let (input, output) = mixer(channels, rate);',replacement='        let (input, output) = mixer(channels, rate);\n        crate::r16_audio_work_observer::batch(self.pending.len());'),
            dict(original='                permits,\n            });',replacement='                permits,\n                r16_meter: crate::r16_audio_work_observer::sample_meter(),\n            });')])
        # Original assertions remain verbatim. New actual mixer test is appended.
        test_file=iso/'crates/player/src/native_audio_voice_batch_tests.rs';original_test=test_file.read_text(encoding='utf8')
        addition='''\n#[test]
fn r16_observed_batch_counts_real_successful_iterator_contributions() {
    crate::r16_audio_work_observer::set_test_enabled(true);
    let f = Fixture::new();let mut voices=Voices::default();
    for i in 0..8 { voices.start(&format!("observed:{i}"),f.clip.source(0,true).unwrap(),0.125); }
    let mut batch=voices.take(2,44100).unwrap();
    for _ in 0..500 { assert!(batch.next().is_some()); }
    voices.clear();assert!(batch.next().is_none());drop(batch);
    let work=crate::r16_audio_work_observer::meter_snapshot();
    assert_eq!(work["successfulSamplesLowerBound"],4000);
    assert_eq!(work["mixerBatchMembers"],8);assert_eq!(work["nonemptyMixerBatches"],1);
    assert_eq!(work["measuredVoicesCreated"],8);assert_eq!(work["measuredVoicesDropped"],8);
    assert_eq!(work["livingMeasuredVoices"],0);assert_eq!(work["unflushedSampleUpperBound"],0);
    crate::r16_audio_work_observer::set_test_enabled(false);
}
'''
        test_file.write_text(original_test+addition,encoding='utf8');assert test_file.read_text(encoding='utf8').removesuffix(addition)==original_test
        edits.append(dict(original=str(ROOT/'crates/player/src/native_audio_voice_batch_tests.rs'),generated=str(test_file),
            originalSha256=sha(ROOT/'crates/player/src/native_audio_voice_batch_tests.rs'),generatedSha256=sha(test_file),
            appendedText=addition,originalAssertionsUnchanged=True))
        meter=iso/'crates/player/src/r16_audio_work_observer.rs';shutil.copyfile(ROOT/'scripts/engine/r16-native-audio-work-meter.rs',meter)
        edited('crates/player/Cargo.toml',[
            dict(original='default-run = "ai-game-player"',replacement='default-run = "'+NAME+'"\nautobins = false'),
            dict(original='[dependencies]',replacement='[[bin]]\nname = "'+NAME+'"\npath = "src/main.rs"\n\n[dependencies]')])
        for path in [iso/'Cargo.toml',*[iso/m/'Cargo.toml' for m in workspace['workspace']['members']]]:
            text=path.read_text(encoding='utf8');patches=[];origin=ROOT/path.relative_to(iso)
            for reference in re.findall(r'path = "([^"]+)"',text):
                resolved=(origin.parent/reference).resolve()
                if resolved.is_relative_to(ROOT/'third-party'):
                    old='path = "'+reference+'"';patches.append(dict(original=old,replacement='path = '+json.dumps(resolved.as_posix()),occurrences=text.count(old)))
            if patches:edited(path.relative_to(iso),patches)
        # Helper changes only opt-in CLI and observation summary admission.
        helper_original=ROOT/contract['sources']['originalCaptureHelper'];helper=helper_original.read_text(encoding='utf8');helper_patches=[]
        def helper_edit(old,new):
            nonlocal helper
            assert helper.count(old)==1;helper=helper.replace(old,new);helper_patches.append(dict(original=old,replacement=new))
        helper_edit("cursor_trace = '--cursor-trace' in sys.argv[5:]","cursor_trace = '--cursor-trace' in sys.argv[5:]\nwork_trace = '--work-trace' in sys.argv[5:]")
        helper_edit("    report['command'] = command","    if work_trace:\n        command.append('--r16-audio-work-trace')\n    report['command'] = command")
        helper_edit("    report['terminal'] = terminal[0]","    work_rows=[r for r in trace if r.get('kind')=='r16-native-audio-work/1']\n    summaries=[r for r in rows if r.get('kind')=='r16-native-audio-work-summary/1']\n    if work_trace:\n        assert len(summaries)==1 and summaries[0]['retired'] and not summaries[0]['overflow']\n        assert summaries[0]['records']==len(work_rows)\n    else:\n        assert not work_rows and not summaries\n    report['audioWorkRows']=work_rows\n    report['audioWorkSummary']=summaries[0] if summaries else None\n    report['workTraceEnabled']=work_trace\n    report['terminal'] = terminal[0]")
        helper_file=out/'capture.py';helper_file.write_text(helper,encoding='utf8');bindings[str(helper_original)]=sha(helper_original)
        method=dict(identity=contract['identity'],status='FROZEN_BEFORE_BUILD_AND_EXECUTION',contract=str(CONTRACT),contractSha256=sha(CONTRACT),
            isolatedRoot=str(iso),sourceCopies=copies,sourceEdits=edits,generatedHashes={str(p):sha(p) for p in [meter,helper_file]},
            helperPatches=helper_patches,hashes=bindings,originalBinary=str(original_binary),originalBinarySha256=binary_before,
            binName=NAME,packageNameUnchanged=True,workspaceMembersUnchanged=True,rootProductChanged=False,qualification='NOT_RUN')
        write(out/'method.json',method);print(json.dumps(dict(phase='prepared',path=str(out),copies=len(copies))),flush=True)
        command=['cargo','metadata','--locked','--offline','--format-version','1','--filter-platform','x86_64-pc-windows-msvc']
        run(out,'root-metadata',command+['--manifest-path',str(ROOT/'Cargo.toml')])
        run(out,'isolated-metadata',command+['--manifest-path',str(iso/'Cargo.toml')])
        def norm(value):
            if isinstance(value,str):return value.replace(iso.as_posix(),ROOT.as_posix()).replace(str(iso),str(ROOT))
            if isinstance(value,list):return [norm(v) for v in value]
            if isinstance(value,dict):return {k:norm(v) for k,v in value.items()}
            return value
        a=norm(read(out/'root-metadata.stdout.txt'));b=norm(read(out/'isolated-metadata.stdout.txt'))
        for field in ['workspace_members','workspace_default_members','resolve']:assert a[field]==b[field],field
        def packages(metadata):return {p['id']:{k:p[k] for k in ['name','version','source','dependencies','features','manifest_path']} for p in metadata['packages']}
        assert packages(a)==packages(b) and sha(ROOT/'Cargo.lock')==sha(iso/'Cargo.lock')
        write(out/'dependencies.json',dict(status='PASS',resolvedGraphAndFeaturesExact=True,lockedIdentical=True,registryPackages=len(a['packages'])))
        arguments=['--locked','--offline','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(ROOT/'target'),'-p','ai-game-player','--bin',NAME]
        for label,filter in [('meter-controls','r16_audio_work_observer::tests'),('original-batch-controls','player_audio_batch'),('actual-iterator-control','r16_observed_batch_counts'),('original-host-lifecycle','player_audio_app')]:
            print(json.dumps(dict(phase=label)),flush=True);run(out,label,['cargo','test',*arguments,filter,'--','--test-threads=1'])
        for label,count in [('meter-controls',5),('original-batch-controls',2),('actual-iterator-control',1),('original-host-lifecycle',5)]:
            log=(out/(label+'.stdout.txt')).read_text(encoding='utf8');assert f'test result: ok. {count} passed; 0 failed; 0 ignored' in log,(label,log[-2000:])
        print(json.dumps(dict(phase='release-build')),flush=True);run(out,'build',['cargo','build','--release',*arguments])
        binary=out/(NAME+'.exe');shutil.copyfile(ROOT/'target/release'/(NAME+'.exe'),binary)
        assert sha(original_binary)==binary_before
        for p,h in bindings.items():assert sha(p)==h,p
        changed={e['generated']:e['generatedSha256'] for e in edits}
        for p,row in copies.items():assert sha(p)==changed.get(p,row['originalSha256']),p
    except Exception:failure=traceback.format_exc()
    report=dict(identity='r16-native-audio-work-isolated-build/2',status='FAIL' if failure else 'PASS',qualification='NOT_RUN',
        failure=failure,failures=[] if failure is None else [failure],skips=[],changedInputs=[],method=str(out/'method.json'),
        binary=str(out/(NAME+'.exe')) if (out/(NAME+'.exe')).is_file() else None,
        hashes=bindings,artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()},
        rootProductChanged=False,scope='Source isolation/dependency graph/original2batch/original5host/new6actualmeter controls/Release compilation. Actual ordinary window pair NOT_RUN.')
    write(out/'result.json',report);print(json.dumps(dict(status=report['status'],path=str(out/'result.json'),failure=failure)),flush=True)
    return 1 if failure else 0
if __name__=='__main__':raise SystemExit(main())
