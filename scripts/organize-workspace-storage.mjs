// One-volume migration. Old acceptance paths remain usable during subsequent runs.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, linkSync, lstatSync, mkdirSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { sourceWorkspace } from '../studio/workspace/workspace-storage.mjs';

const root = sourceWorkspace;
if (!root || realpathSync.native(process.cwd()) !== root) throw Error('Run at workspace root.');
const entries = [], releases = [], exceptions = [];
const rel = p => relative(root, p).split(sep).join('/');
const info = p => lstatSync(p, {throwIfNoEntry:false});
function local(path) {
  const absolute = resolve(root,path), diff = relative(root,absolute);
  if (!diff || diff.startsWith('..') || isAbsolute(diff)) throw Error('Outside workspace: ' + path);
  return absolute;
}

// These exact old caches are reproducible. Nothing from an unknown .tmp run
// or a package-verification receipt is admitted to the disposable directory.
for (const [from,to] of [['tsconfig.tsbuildinfo','typescript/workspace.tsbuildinfo'],
  ['.ruff_cache','ruff'],['node_modules/.cache/jiti','legacy-jiti']]) {
  const old=local(from), dest=local('.local/disposable/'+to);
  if (!info(old) || info(old).isSymbolicLink()) continue;
  if (realpathSync.native(old)!==old) throw Error('Redirected cache: '+old);
  parent(dest);
  const target=info(dest)?local('.local/disposable/imported-'+randomUUID()):dest;
  renameSync(old,target);
  entries.push({category:'rebuildable-cache',original:from,location:rel(target)});
}

// Old native test runners discover test executables below target/PROFILE/deps.
// Cargo keeps final binaries under target and now writes deps to build_directory.
const cargo = JSON.parse(execFileSync('cargo',['metadata','--format-version','1','--no-deps','--offline'],
  {cwd:root,encoding:'utf8',maxBuffer:16*1024*1024}));
const build = resolve(cargo.build_directory);
if (!build.startsWith(local('.local/disposable/cargo')+sep)) throw Error('Unexpected Cargo build directory: '+build);
for (const profile of ['debug','release']) {
  const target=join(build,profile,'deps'), old=local('target/'+profile+'/deps');
  mkdirSync(target,{recursive:true});
  if (!info(old) || info(old).isSymbolicLink()) alias(target,old);
}
function parent(path) {
  const dir = dirname(path);
  mkdirSync(dir, {recursive:true});
  if (relative(root, realpathSync.native(dir)) !== relative(root,dir)) throw Error('Redirected parent: '+dir);
}
function alias(target, path) {
  const existing = info(path);
  if (existing) {
    if (realpathSync.native(path) !== realpathSync.native(target)) throw Error('Storage name collision: '+path);
    return;
  }
  parent(path);
  symlinkSync(target,path,process.platform === 'win32' ? 'junction' : 'dir');
}

function historicalView(source, destination) {
  if (!existsSync(source)) { exceptions.push({path:rel(source),reason:'pre-existing unresolved link'}); return; }
  const physical = realpathSync.native(source);
  // A handful of old entries already point to a different disk or a
  // separately managed project. Index them without importing their contents.
  const location = relative(root,physical);
  if (!location || location.startsWith('..') || isAbsolute(location) || destination.startsWith(physical+sep)) return;
  if (statSync(physical).isDirectory()) alias(physical,destination);
  else {
    parent(destination);
    if (!info(destination)) linkSync(physical,destination);
    const a=statSync(physical,{bigint:true}), b=statSync(destination,{bigint:true});
    if (a.ino!==b.ino || a.dev!==b.dev) throw Error('Evidence name collision: '+destination);
  }
  return rel(destination);
}
function legacyKind(name,isDirectory) {
  if (isDirectory) {
    if (/backup|relocated|cleanup|recovery|retired/u.test(name)) return 'recovery';
    if (/^dewbrook|^vivo|emulator|android/u.test(name)) return 'device-and-game-runs';
    if (/studio-windows|packag|release|build/u.test(name)) return 'build-runs';
    return 'test-runs';
  }
  const ext=extname(name).toLowerCase();
  if (['.py','.mjs','.cjs','.js','.ts','.ps1','.cmd','.sh'].includes(ext)) return 'test-tools';
  if (['.png','.jpg','.jpeg','.mp4','.webm','.wav'].includes(ext)) return 'captures';
  if (['.apk','.zip','.7z','.tar','.gz','.exe'].includes(ext)) return 'historical-packages';
  return 'records-and-inputs';
}

// Prepare the compatibility link before the same-volume rename. An interrupted
// move with a published destination and a missing old name can be resumed.
function relocate(from, to, category) {
  const old = local(from), dest = local(to);
  if (!info(old) && !info(dest)) return;
  parent(old); parent(dest);
  if (!info(dest)) {
    if (!info(old)?.isDirectory() || realpathSync.native(old) !== old) throw Error('Unexpected source: '+old);
    const pending = old + '.storage-link-pending';
    if (!info(pending)) symlinkSync(dest,pending,process.platform === 'win32' ? 'junction' : 'dir');
    if (!info(pending).isSymbolicLink()) throw Error('Unexpected pending link: '+pending);
    try {
      renameSync(old,dest);
      try { renameSync(pending,old); }
      catch (error) { renameSync(dest,old); throw error; }
    } finally { if (info(pending)?.isSymbolicLink()) rmSync(pending); }
  } else if (!info(old)) {
    alias(dest,old);
  }
  if (!info(dest).isDirectory() || realpathSync.native(old) !== dest || realpathSync.native(dest) !== dest) {
    throw Error('Migration identity check failed: '+old);
  }
  entries.push({category, original:from, location:to});
}

const sdk = '.tmp/dewbrook-android';
relocate(sdk+'/sdk','.local/toolchains/android-sdk','toolchain');
relocate(sdk+'/rust','.local/toolchains/android-rust','toolchain');
relocate('.tmp/android-sdk-selection/isolated-api-30-sdk','.local/toolchains/android-sdk-selection-api30','toolchain');
// These are emulator homes, including on-device saves. The old AVD ini
// absolute paths continue to resolve through the compatibility links.
const deviceParents = ['android16-repair','dewbrook-emulator','dewbrook-emulator/arm',
  'dewbrook-emulator/arm30','dewbrook-emulator/legacy','dewbrook-avd-repair29','harbor-android-tour',
  'dewbrook-legacy-qa/api26','dewbrook-legacy-qa/api29','dewbrook-legacy-qa/modern-api36'];
for (const group of deviceParents) {
  const dir = local('.tmp/'+group);
  if (!info(dir)) continue;
  for (const e of readdirSync(dir,{withFileTypes:true})) {
    if (/^(avds|user)(?:[0-9]+|-google[0-9]+)?$/u.test(e.name)) {
      relocate('.tmp/'+group+'/'+e.name,'.local/devices/'+group+'/'+e.name,'device');
    }
  }
}

// Historical receipts and replay code sometimes explicitly reject redirects.
// Keep their real paths. Provide a categorized directory view without recopying.
for (const name of ['engine-functional','engine-product','r10-architecture']) {
  const legacy = local('artifacts/'+name);
  if (info(legacy)?.isDirectory()) alias(legacy,local('artifacts/evidence/'+name));
}
const history = local('artifacts/evidence/local-history');
mkdirSync(history,{recursive:true});
const oldLocal = local('.tmp');
if (info(oldLocal)) for (const e of readdirSync(oldLocal,{withFileTypes:true})) {
  const source=join(oldLocal,e.name);
  const view=historicalView(source,join(history,e.name));
  entries.push({category:legacyKind(e.name,e.isDirectory()),original:rel(source),location:view??rel(source)});
}
async function sha(path) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
const studios=local('artifacts/studio-windows');
if (info(studios)) for (const name of readdirSync(studios).filter(n=>n.endsWith('.zip'))) {
  const file=join(studios,name), checksum=file+'.sha256';
  if (!existsSync(checksum)) {exceptions.push({path:rel(file),reason:'no published checksum'});continue;}
  const expected=readFileSync(checksum,'utf8').replace(/^\uFEFF/u,'').trim().split(/\s+/u)[0].toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(expected) || await sha(file)!==expected) {
    exceptions.push({path:rel(file),reason:'checksum could not be confirmed'});continue;
  }
  const dest=local('artifacts/releases/studio/'+expected+'/'+name);
  parent(dest);
  if (!existsSync(dest)) linkSync(file,dest);
  const a=statSync(file,{bigint:true}), b=statSync(dest,{bigint:true});
  if (a.ino!==b.ino || a.dev!==b.dev) throw Error('Unexpected release file: '+dest);
  const initialAlias=local('artifacts/releases/studio/'+name);
  if (info(initialAlias)?.isFile()) {
    const prev=statSync(initialAlias,{bigint:true});
    if (prev.ino===b.ino && prev.dev===b.dev) rmSync(initialAlias);
  }
  if (!existsSync(dest+'.sha256')) writeFileSync(dest+'.sha256',expected+'  '+name+'\n',{flag:'wx'});
  releases.push({original:rel(file),location:rel(dest),sha256:expected});
}
for (const e of readdirSync(local('artifacts'),{withFileTypes:true})) {
  if (['evidence','releases'].includes(e.name)) continue;
  const source=local('artifacts/'+e.name);
  const category=legacyKind(e.name,e.isDirectory());
  const view=['engine-functional','engine-product','r10-architecture'].includes(e.name)
    ? 'artifacts/evidence/'+e.name
    : historicalView(source,local('artifacts/evidence/legacy/'+category+'/'+e.name));
  entries.push({category,original:rel(source),location:view??rel(source)});
}
function save(path, value) {
  const dest=local(path); parent(dest);
  const pending=dest+'.'+randomUUID();
  writeFileSync(pending,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  renameSync(pending,dest);
}
save('artifacts/evidence/storage-index.json',{version:1,entries,exceptions,releaseCatalog:'artifacts/releases/index.json'});
save('artifacts/releases/index.json',{version:1,releases});
console.log(JSON.stringify({classified:entries.length,relocated:entries.filter(e=>['toolchain','device'].includes(e.category)).length,
  releases:releases.length,exceptions:exceptions.length}));
