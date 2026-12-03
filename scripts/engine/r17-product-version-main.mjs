import assert from 'node:assert/strict';
import {app,dialog} from 'electron';
import {readFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const config=JSON.parse(readFileSync(process.env.AIGAME_VERSION_TEST_CONFIG,'utf8'));
assert(resolve(config.parent).startsWith(resolve(config.out)+sep));
// Only the OS folder chooser is substituted; production approvedParents and IPC are untouched.
dialog.showOpenDialog=async options=>{
 assert.equal(options.title,'选择游戏项目父目录');
 assert.deepEqual(options.properties,['openDirectory','createDirectory']);
 return {canceled:false,filePaths:[config.parent]};
};
app.on('browser-window-created',(_event,window)=>window.once('ready-to-show',()=>window.showInactive()));
await import(pathToFileURL(resolve(process.env.AIGAME_STUDIO_ROOT,'dist/electron/main/main.js')).href);
