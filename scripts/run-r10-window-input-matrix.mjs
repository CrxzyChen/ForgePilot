import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

assert.equal(process.platform, 'win32');
assert.equal(process.argv.length, 4, 'Expected prepared hold launch.json and overload/focus-step');
const prepared = resolve(process.argv[2]);
const mode = process.argv[3];
assert(['overload','focus-step'].includes(mode));
const launch = JSON.parse(readFileSync(prepared,'utf8'));
assert(launch.args.includes('--native-window-input-hold'));
const base = resolve('artifacts/r10-native-window-input-matrix-v1');
mkdirSync(base,{recursive:true});
const output = mkdtempSync(join(base,'run-'));
const launchPath=join(output,'launch.json');
writeFileSync(launchPath,JSON.stringify({...launch,output},null,2));
writeFileSync(join(output,'case.json'),JSON.stringify({version:'native-window-input-matrix/1',mode,qualification:'NOT_RUN'},null,2));
const hashes=JSON.parse(readFileSync(join(dirname(prepared),'source-hashes.json'),'utf8'));
const paths=[prepared,launchPath,join(output,'case.json'),'scripts/run-r10-window-input-matrix.mjs',
  'scripts/check-r10-window-input-matrix.mjs','scripts/r10/window-input-matrix.cs',
  'scripts/r10/window-input-matrix.ps1','docs/testing/R10-NATIVE-WINDOW-INPUT-MATRIX-v1.json',
  ...readdirSync(dirname(launch.binary),{recursive:true}).map((name)=>join(dirname(launch.binary),String(name))).filter((path)=>statSync(path).isFile())];
const hash=(path)=>createHash('sha256').update(readFileSync(path)).digest('hex');
for(const [path,expected] of Object.entries(hashes))assert.equal(hash(path),expected,path);
for(const path of paths)hashes[resolve(path)]=hash(path);
writeFileSync(join(output,'source-hashes.json'),JSON.stringify(hashes,null,2));
const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-STA','-File',resolve('scripts/r10/window-input-matrix.ps1'),'-LaunchPath',launchPath,'-Mode',mode],{windowsHide:true,stdio:'inherit'});
const exit=await new Promise((ok,fail)=>{child.once('error',fail);child.once('close',(code,signal)=>ok({code,signal}));});
writeFileSync(join(output,'observer-exit.json'),JSON.stringify(exit));
console.log(JSON.stringify({output,mode,...exit}));
assert.equal(exit.code,0,'Observer failed; raw evidence retained');
for(const [path,expected] of Object.entries(hashes))assert.equal(hash(path),expected,path);
