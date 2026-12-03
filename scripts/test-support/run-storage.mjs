import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createScratch, removeScratch } from '../../studio/workspace/workspace-storage.mjs';

const fixtures = [];
export function temporaryFixture(group) {
  if (!fixtures.length) process.once('exit', () => {
    for (const [dir, name] of fixtures) {
      try { removeScratch(dir,name); }
      catch (error) { process.stderr.write('Scratch retained for cleanup: '+dir+' ('+error.message+')\n'); }
    }
  });
  const dir = createScratch(group);
  fixtures.push([dir,group]);
  return dir;
}

/** New reports publish their canonical path. The organizer preserves existing legacy names. */
export function evidenceRun(name) {
  if (!/^[a-z0-9-]+$/u.test(name)) throw Error('Invalid evidence name');
  const artifacts = resolve('artifacts');
  const group = join(artifacts, 'evidence', 'runs', name);
  mkdirSync(group, {recursive:true});
  return mkdtempSync(join(group, name+'-'));
}

export function evidenceFamily(name) {
  if (!/^[a-z0-9-]+$/u.test(name)) throw Error('Invalid evidence family');
  const legacy = resolve('artifacts',name);
  const evidence = resolve('artifacts','evidence');
  mkdirSync(legacy,{recursive:true});
  mkdirSync(evidence,{recursive:true});
  const view = join(evidence,name);
  if (!existsSync(view)) {
    try { symlinkSync(legacy,view,process.platform==='win32'?'junction':'dir'); }
    catch (error) { if (error.code!=='EEXIST') throw error; }
  }
  return legacy;
}
