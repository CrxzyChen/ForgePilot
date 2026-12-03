"""Isolated borrowed typed-clock candidate; no production edit or qualification."""
from pathlib import Path
import collections,datetime,hashlib,json,re,shutil,subprocess,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=Path(tempfile.mkdtemp(prefix='animation-clock-conversion-',dir=base));iso=out/'workspace'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
contract=root/'docs/development/contracts/N08-ANIMATION-CLOCK-CONVERSION.json'
spec=read(contract)
for p,h in spec['sourceHashes'].items():assert sha(p)==h,p
target=iso/'animation';shutil.copytree(root/'crates/animation',target)
text=(root/'Cargo.toml').read_text(encoding='utf-8');first=text.index('[workspace.package]');last=text.index('# Keep application code')
(iso/'Cargo.toml').write_text('[workspace]\nresolver="2"\nmembers=["animation"]\n'+text[first:last],encoding='utf-8')
shutil.copyfile(root/'Cargo.lock',iso/'Cargo.lock')
path=target/'src/animation_instance.rs';code=path.read_text(encoding='utf-8')
anchor='pub fn instance_position(animation_id: &str, ticks_per_second: u64, state: &Instance, clip: &Clip, tick: u64) -> Result<f64,String> {'
assert code.count(anchor)==1;first=code.index(anchor);last=code.index('\npub fn sample_instance(',first)
body=code[first:last].replace(anchor,'pub fn instance_position_from_time(animation_id: &str, ticks_per_second: u64, state: InstanceTime<\'_>, clip: &Clip, tick: u64) -> Result<f64,String> {')
body=body.replace('state.speed.numerator','state.speed_numerator').replace('state.speed.denominator','state.speed_denominator')
view='''/// Internal typed time view; uses the same validation as the wire Instance.
/// Borrows for one calculation only. No cached authority or public SDK handles.
#[derive(Debug, Clone, Copy)]
pub struct InstanceTime<'a> {
    pub schema_version: &'a str,
    pub instance_id: &'a str,
    pub animation_id: &'a str,
    pub clip_id: &'a str,
    pub simulation_ticks_per_second: u64,
    pub anchor_tick: u64,
    pub position_tick: f64,
    pub speed_numerator: u64,
    pub speed_denominator: u64,
    pub playing: bool,
}
'''
wrapper=anchor+'''
    instance_position_from_time(animation_id,ticks_per_second,InstanceTime {
        schema_version:&state.schema_version,instance_id:&state.instance_id,
        animation_id:&state.animation_id,clip_id:&state.clip_id,
        simulation_ticks_per_second:state.simulation_ticks_per_second,anchor_tick:state.anchor_tick,
        position_tick:state.position_tick,speed_numerator:state.speed.numerator,
        speed_denominator:state.speed.denominator,playing:state.playing,
    },clip,tick)
}
'''
code=code[:first]+view+wrapper+body+code[last:]
code+='\n#[cfg(test)]\n#[path="n08_clock_conversion_probe.rs"]\nmod n08_clock_conversion_probe;\n'
path.write_bytes(code.encode('utf-8'));shutil.copyfile(root/'scripts/engine-product/animation-clock-conversion-probe.rs',target/'src/n08_clock_conversion_probe.rs')
runtime=root/'crates/engine-runtime/src/native_execution/animation_clock.rs';runtime_code=runtime.read_text(encoding='utf-8')
before=next(l for l in runtime_code.splitlines()if 'let instance:Instance=serde_json::from_value(json!'in l)
after='''        let instance = InstanceTime {schema_version:&clock.schema_version,instance_id:&clock.instance_id,
            animation_id:&clock.animation_id,clip_id:&clock.clip_id,simulation_ticks_per_second:clock.simulation_ticks_per_second,
            anchor_tick:clock.anchor_tick,position_tick:clock.position_tick,speed_numerator:clock.speed_numerator,
            speed_denominator:clock.speed_denominator,playing:clock.playing};'''
runtime_edits=[('animation_instance::{Clip, Instance, instance_position}','animation_instance::{Clip, InstanceTime, instance_position_from_time}'),
               (before,after),('instance_position(&binding.animation, *rate, &instance, clip, tick)','instance_position_from_time(&binding.animation, *rate, instance, clip, tick)')]
for a,b in runtime_edits:assert runtime_code.count(a)==1,a;runtime_code=runtime_code.replace(a,b)
runtime_target=out/'animation_clock.rs';runtime_target.write_bytes(runtime_code.encode('utf-8'))
sources={str(p.resolve()):sha(p)for p in(root/'crates/animation').rglob('*')if p.is_file()}
sources.update(spec['sourceHashes']);sources[str(contract)]=sha(contract)
method=dict(identity='n08-animation-clock-conversion-probe/1',productionChanged=False,qualification='NOT_RUN',
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),sources=sources,
            runtimeCandidate=str(runtime_target),runtimeCandidateSha256=sha(runtime_target),runtimeEdits=runtime_edits,
            generatedHashes={str(p):sha(p)for p in iso.rglob('*')if p.is_file()},
            limits='Animation crate tests and paired typed-clock microprobe only. Runtime candidate text is not yet compiled/integrated; no ordinary input qualification.')
(out/'method.json').write_text(json.dumps(method,indent=2),encoding='utf-8')
print(json.dumps(dict(out=str(out),stage='FROZEN')),flush=True)
cmd=['cargo','test','--offline','--release','--manifest-path',str(iso/'Cargo.toml'),'--target-dir',str(root/'target'),'-p','ai-game-animation','--lib','--','--nocapture','--test-threads=1']
log=out/'cargo.log'
with log.open('w',encoding='utf-8')as f:run=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT,cwd=root,timeout=600,creationflags=subprocess.CREATE_NO_WINDOW)
text=log.read_text(encoding='utf-8');cases=re.findall(r'^test (\S+) \.\.\. (ok|FAILED|ignored)$',text,re.M)
match=re.search(r'N08_CLOCK_CONVERSION:(\{[^\n]+\})',text)
# --nocapture emits the probe JSON on its test-name line; count the summary as
# well as checking both new identities and every explicit original result.
summary=re.search(r'test result: ok\. (\d+) passed; 0 failed; 0 ignored;',text)
assert run.returncode==0 and match and summary,text[-5000:]
assert 'n08_clock_conversion_probe::conversion_boundaries_preserve_errors_and_bits ... ok'in text
assert 'n08_clock_conversion_probe::conversion_alternating_microprobe ... N08_CLOCK_CONVERSION:'in text
assert all(status=='ok'for _,status in cases)
original_names=[name for p in(root/'crates/animation/src').rglob('*.rs')
                for name in re.findall(r'#\[test\]\s+fn (\w+)\(',p.read_text(encoding='utf-8'))]
observed_names=[name.split('::')[-1]for name,_ in cases if 'n08_clock_conversion_probe::'not in name]
assert len(original_names)==64 and collections.Counter(original_names)==collections.Counter(observed_names)
assert int(summary[1])==len(original_names)+2
data=json.loads(match[1]);assert data['comparisons']==15360 and len(data['samples'])==120
totals=[sum(s[i]for s in data['samples'])for i in [0,1]];improvement=1-totals[1]/totals[0]
for p,h in sources.items():assert sha(p)==h,p
result=dict(identity='n08-animation-clock-conversion-result/1',status='LOCAL_EQUIVALENCE_VERIFIED',
            productionChanged=False,qualification='NOT_RUN',tests=int(summary[1]),boundaryComparisons=84,data=data,totalsMs=totals,
            conversionImprovementFraction=improvement,decision='JUSTIFIES_RUNTIME_CANDIDATE'if improvement>=.25 else'REJECT_LOCAL_GAIN',
            runtimeCandidateCompiled=False,command=cmd,exit=run.returncode,method=str(out/'method.json'),
            hashes={**sources,str(log):sha(log),str(out/'method.json'):sha(out/'method.json'),str(iso/'Cargo.lock'):sha(iso/'Cargo.lock'),str(runtime_target):sha(runtime_target)})
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(dict(path=str(out/'result.json'),tests=result['tests'],totalsMs=totals,improvement=improvement,decision=result['decision'])),flush=True)
