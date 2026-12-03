"""Generate an exact isolated-build adapter for missing C2 event causality."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-c2-native-event-causality'
BASE.mkdir(exist_ok=True)
original=ROOT/'scripts/engine/build-r16-native-ui-resource-observer.py'
def sha(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def write(path,value):path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='adapter-',dir=BASE))
source=original.read_text(encoding='utf8');patches=[]
def replace(before,after,count=1):
    global source
    assert source.count(before)==count,(before[:90],source.count(before))
    source=source.replace(before,after)
    patches.append(dict(original=before,replacement=after,occurrences=count))
replace('ROOT = Path(__file__).resolve().parents[2]','ROOT = Path('+repr(str(ROOT))+')')
replace("CONTRACT = ROOT / 'docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json'","CONTRACT = ROOT / 'docs/testing/R16-C2-NATIVE-EVENT-CAUSALITY.json'")
replace("NAME = 'ai-game-player-resource-observer'","NAME = 'ai-game-player-input-state-observer'")
replace("assert contract['identity'] == 'r16-native-ui-resource-frames/3'","assert contract['identity'] == 'r16-c2-native-event-causality/1'")
replace("r16-native-ui-resource-observer-build/1","r16-c2-native-input-state-observer-build/1",2)
replace("base=ROOT/'artifacts/engine-functional/r16-native-ui-resource-frames'","base=ROOT/'artifacts/engine-functional/r16-c2-native-event-causality'")
start=source.index('ANCHOR = ');end=source.index('\ndef sha(path):',start)
snapshot='''self.native_ui.as_ref().map(|ui|{let r=ui.report();json!({"version":r["version"],"document":r["document"],"sourceSha256":r["sourceSha256"],"focus":r["focus"],"dpi":r["dpi"],"viewport":r["viewport"],"closed":r["closed"]})})'''
event_projection='''let diagnosis=match &event {
            WindowEvent::Focused(focused)=>Some(json!({"kind":"focused","focused":focused})),
            WindowEvent::Resized(size)=>Some(json!({"kind":"resized","physical":[size.width,size.height]})),
            WindowEvent::ScaleFactorChanged{scale_factor,..}=>Some(json!({"kind":"scale-factor-changed","scale":scale_factor})),
            _=>None,
        };
        if let (Some(probe),Some(diagnosis))=(&self.window_input_probe,&diagnosis) {
            probe.emit("window-state-before-sync",self.tick,json!({"event":diagnosis,"ui":SNAPSHOT,
                "window":self.window.as_ref().map(|w|json!({"focused":w.has_focus(),"physical":[w.inner_size().width,w.inner_size().height],"scale":w.scale_factor()}))}));
        }
        if let Err(error) = self.sync_native_ui_viewport() {'''.replace('SNAPSHOT',snapshot)
anchor='if let Err(error) = self.sync_native_ui_viewport() {'
replace(source[start:end],'ANCHOR = '+repr(anchor)+'\nPROJECTION = '+repr(event_projection)+'\n')
extra_main_before='''        match event {
            WindowEvent::CloseRequested => {'''
extra_main_after='''        if let (Some(probe),Some(diagnosis))=(&self.window_input_probe,&diagnosis) {
            probe.emit("window-state-after-sync",self.tick,json!({"event":diagnosis,"ui":SNAPSHOT}));
        }
        match event {
            WindowEvent::CloseRequested => {'''.replace('SNAPSHOT',snapshot)
route_before='        let (routed, action) = ui.input(input)?;'
route_after='''        let diagnosis_before=self.window_input_probe.as_ref().map(|_|ui.report());
        let (routed, action) = ui.input(input)?;
        if let Some(probe)=&self.window_input_probe {
            let before=diagnosis_before.as_ref().unwrap();let after=ui.report();
            probe.emit("ui-input-route",self.tick,json!({"input":format!("{input:?}"),
                "before":{"focus":before["focus"],"document":before["document"],"viewport":before["viewport"],"dpi":before["dpi"]},
                "after":{"focus":after["focus"],"document":after["document"],"viewport":after["viewport"],"dpi":after["dpi"]},
                "consumed":routed.consumed,"activated":routed.activated.as_deref(),"action":action.as_deref()}));
        }'''
addition="    edited(main,[dict(original="+repr(extra_main_before)+",replacement="+repr(extra_main_after)+",occurrences=1)])\n"
addition+="    edited(isolated/'crates/player/src/native_ui_window.rs',[dict(original="+repr(route_before)+",replacement="+repr(route_after)+",occurrences=1)])\n"
replace("    manifest_path = isolated/'Cargo.toml'",addition+"    manifest_path = isolated/'Cargo.toml'")
replace("scope='Isolated source-identical Player except one pure scalar trace projection; compilation is not window qualification or productbinary replacement.'",
    "scope='Isolated source-identical Player except pure focus/geometry/UI-routing trace projections; compilation is not window qualification or productbinary replacement.'")
generated=out/'build-observer.py';generated.write_text(source,encoding='utf8')
write(out/'adapter.json',dict(identity='r16-c2-native-event-build-adapter/1',original=str(original),originalSha256=sha(original),
    generated=str(generated),generatedSha256=sha(generated),patches=patches,productChange=False,qualification='NOT_RUN'))
print(json.dumps(dict(adapter=str(out),command=[sys.executable,'-X','utf8',str(generated)])),flush=True)
result=subprocess.run([sys.executable,'-X','utf8',str(generated)],cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW)
assert sha(original)==json.loads((out/'adapter.json').read_text())['originalSha256']
assert sha(generated)==json.loads((out/'adapter.json').read_text())['generatedSha256']
raise SystemExit(result.returncode)
