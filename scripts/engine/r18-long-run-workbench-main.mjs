// Private window placement only. The ordinary packaged main/preload/renderer,
// commands, simulation and resources remain unchanged.
import {app,screen} from 'electron';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
app.on('browser-window-created',(_event,window)=>{
 window.once('ready-to-show',()=>{
  const display=screen.getAllDisplays().find(d=>d.scaleFactor===1&&d.workArea.width>=1300&&d.workArea.height>=740);
  if(!display){writeFileSync(process.env.AIGAME_LONG_RUN_GEOMETRY,JSON.stringify({status:'UNAVAILABLE',reason:'ACTUAL_96DPI_DISPLAY_REQUIRED'}));app.quit();return;}
  window.setPosition(display.workArea.x+10,display.workArea.y+10);
  window.setContentSize(1280,720);
  window.showInactive();
  writeFileSync(process.env.AIGAME_LONG_RUN_GEOMETRY,JSON.stringify({status:'ACTUAL_WINDOW',displayId:display.id,scaleFactor:display.scaleFactor,contentBounds:window.getContentBounds(),bounds:window.getBounds()}));
 });
});
await import(pathToFileURL(resolve(process.env.AIGAME_STUDIO_ROOT,'dist/electron/main/main.js')).href);
