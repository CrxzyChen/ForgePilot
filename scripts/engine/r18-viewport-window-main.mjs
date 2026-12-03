// Native geometry control for one private acceptance window; never a product port.
import {app,screen} from 'electron';
import {readFileSync,writeFileSync,watchFile,unwatchFile} from 'node:fs';
import {pathToFileURL} from 'node:url';
const request=process.env.R18_GEOMETRY_REQUEST,response=process.env.R18_GEOMETRY_RESPONSE;
app.on('browser-window-created',(_event,window)=>window.once('ready-to-show',()=>{
 const display=screen.getAllDisplays().find(d=>d.scaleFactor===1&&d.workArea.width>=2100&&d.workArea.height>=1320);
 if(!display){writeFileSync(response,JSON.stringify({status:'UNAVAILABLE',reason:'ACTUAL_DISPLAY_SPACE'}));app.quit();return;}
 let serial=-1;
 const apply=()=>{
  let value;try{value=JSON.parse(readFileSync(request,'utf8'));}catch{return;}
  if(value.serial===serial)return;
  const uiCheck=value.mode==='ui-layout-check'&&value.serial>=5&&[1,1.5].includes(value.zoom);
  if(!Number.isSafeInteger(value.serial)||value.serial<0||value.serial>6||(!uiCheck&&value.serial>4)||!Number.isSafeInteger(value.width)||!Number.isSafeInteger(value.height)||value.width<960||value.height<720||value.width>display.workArea.width-20||value.height>display.workArea.height-40){
   writeFileSync(response,JSON.stringify({status:'REJECTED_GEOMETRY',request:value,display}));return;
  }
  serial=value.serial;window.setPosition(display.workArea.x+10,display.workArea.y+10);window.setContentSize(value.width,value.height);if(uiCheck)window.webContents.setZoomFactor(value.zoom);window.showInactive();
  writeFileSync(response,JSON.stringify({status:'ACTUAL_WINDOW',serial,display:{id:display.id,scaleFactor:display.scaleFactor,workArea:display.workArea},content:window.getContentBounds(),bounds:window.getBounds(),zoomFactor:window.webContents.getZoomFactor()}));
 };
 apply();watchFile(request,{interval:25},apply);window.once('closed',()=>unwatchFile(request));
}));
await import(pathToFileURL(process.env.R18_CANDIDATE_BOOTSTRAP).href);
