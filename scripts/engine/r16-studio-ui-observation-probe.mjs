import { app, ipcMain } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const config=JSON.parse(readFileSync(process.argv[2],'utf8'));
const recording={mode:config.observed?'on':'off',publications:[],summaries:[]};
const handle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>handle(channel,async(event,...args)=>{
  const reply=await listener(event,...args);
  if(channel==='studio:workspace:native-ui'&&typeof reply?.value?.observeWork==='boolean')
    recording.summaries.push({command:args[1],token:reply.value.token,observeWork:reply.value.observeWork});
  return reply;
});
app.on('browser-window-created',(_event,win)=>{
  const send=win.webContents.send.bind(win.webContents);
  win.webContents.send=(channel,...args)=>{
    if(channel==='studio:workspace:native-ui-state'&&args[0]?.value?.version==='native-ui-publication/2'){
      const p=args[0].value;
      recording.publications.push({token:p.token,sequence:p.sequence,baseSequence:p.baseSequence,reset:p.reset,work:structuredClone(p.work)});
    }
    return send(channel,...args);
  };
});
const exit=app.exit.bind(app);
app.exit=code=>{
  writeFileSync(config.out+'/ui-observation.json',JSON.stringify(recording,null,2));
  exit(code);
};
await import(pathToFileURL(config.originalProbe).href);
