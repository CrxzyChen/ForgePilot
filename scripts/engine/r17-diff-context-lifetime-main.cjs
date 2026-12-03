// oxlint-disable typescript/no-require-imports -- Electron CommonJS bootstrap.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');
const [html,out,mode]=process.argv.slice(2);
app.setPath('userData',path.join(out,'user-data'));app.on('window-all-closed',()=>app.quit());
void app.whenReady().then(async()=>{let w;const result={mode,status:'RUNNING'};
try{
 w=new BrowserWindow({width:1440,height:920,useContentSize:true,show:false,webPreferences:{contextIsolation:true,sandbox:true}});await w.loadFile(html);w.showInactive();
 const js=s=>w.webContents.executeJavaScript(s),pause=ms=>new Promise(r=>setTimeout(r,ms));
 for(let i=0;i<400;i++){if(await js('!!window.lifetimeProbe'))break;await pause(25);}
 result.repeat=await js('window.lifetimeProbe.repeat()');
 const send=async(key,modifiers=[])=>{w.webContents.sendInputEvent({type:'keyDown',keyCode:key,modifiers});w.webContents.sendInputEvent({type:'keyUp',keyCode:key,modifiers});await pause(100);};
 const focus=async(index)=>{const point=await js('window.lifetimeProbe.point('+index+')');w.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});w.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});await pause(100);return js('window.lifetimeProbe.focus('+index+')');};
 result.sourcePair=await js('window.lifetimeProbe.mount("source-pair")');await pause(100);result.focusA=await focus(0);await send('S',['control']);result.saveA=await js('window.lifetimeProbe.snapshot()');result.focusB=await focus(1);await send('S',['control']);result.saveB=await js('window.lifetimeProbe.snapshot()');await js('window.lifetimeProbe.clear()');
 await js('window.lifetimeProbe.mount("diff-pair")');await pause(500);result.diffBefore=await js('window.lifetimeProbe.snapshot()');
 result.navigation=[];for(const[index,mods]of [[0,[]],[1,['shift']],[2,[]],[3,['shift']]]){const focused=await focus(index);await send('F7',mods);result.navigation.push({index,mods,focused,state:await js('window.lifetimeProbe.snapshot()')});}
 result.remainingDiff=await js('window.lifetimeProbe.keepSecondDiff()');result.remainingFocus=await focus(0);await send('F7');result.remainingNavigation=await js('window.lifetimeProbe.snapshot()');
 fs.writeFileSync(path.join(out,'editors.png'),(await w.webContents.capturePage()).toPNG());result.after=await js('window.lifetimeProbe.clear()');
 result.modelLifetimes=await js('window.lifetimeProbe.inspectDiffModels()');
 result.contextOwners=await js('window.lifetimeProbe.inspectDiffContexts()');
 result.status='COLLECTED';
}catch(e){result.status='FAIL';result.error=String(e.stack||e);}finally{fs.writeFileSync(path.join(out,'raw.json'),JSON.stringify(result,null,2));w?.destroy();app.quit();}
});

