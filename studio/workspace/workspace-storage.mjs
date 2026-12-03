import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Anchor storage to the host module, including when bundled into a Studio worker.
// Opening a game project must never select a different scratch or cleanup root.
function findWorkspace() {
  let dir = typeof __dirname === 'string' ? __dirname : dirname(fileURLToPath(import.meta.url));
  while (dirname(dir) !== dir) {
    if (existsSync(join(dir, 'scripts/build-kernel.mjs')) && existsSync(join(dir, 'Cargo.toml')) &&
        existsSync(join(dir, 'package.json')) &&
        JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === 'ai-game-kernel-workspace') {
      return realpathSync.native(dir);
    }
    dir = dirname(dir);
  }
}

export const sourceWorkspace = findWorkspace();
const hostRoot = sourceWorkspace ?? join(homedir(), '.ai-game-studio');
export const disposableRoot = join(hostRoot, '.local', 'disposable');

function ownedDirectory(path) {
  const info = lstatSync(path, {throwIfNoEntry: false});
  if (info && (!info.isDirectory() || info.isSymbolicLink())) throw Error('Unexpected storage directory: ' + path);
  if (!info) mkdirSync(path, {recursive: true, mode: 0o700});
  if (relative(realpathSync.native(hostRoot), realpathSync.native(path)) !== relative(hostRoot, path)) {
    throw Error('Storage directory redirected: ' + path);
  }
  return path;
}

export function scratchDirectory(group) {
  if (!/^[a-z][a-z0-9-]*$/u.test(group)) throw Error('Invalid scratch directory');
  ownedDirectory(join(hostRoot, '.local'));
  ownedDirectory(disposableRoot);
  return ownedDirectory(join(disposableRoot, group));
}

function processAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}

// Publish before inspecting peers. A concurrent reader and cleaner cannot
// both pass. Unique names allow dead owners to be retired independently.
function enterStorage(kind) {
  ownedDirectory(hostRoot);
  ownedDirectory(join(hostRoot, '.local'));
  const activity = ownedDirectory(join(hostRoot, '.local', 'storage-activity'));
  const own = join(activity, kind + '-' + process.pid + '-' + randomUUID());
  writeFileSync(own, '', {flag: 'wx'});
  const leave = () => rmSync(own, {force: true});
  try {
    for (const name of readdirSync(activity)) {
      const match = /^(use|clean)-(\d+)-[a-f0-9-]+$/u.exec(name);
      const entry = join(activity, name);
      if (!match || entry === own || (kind === 'use' && match[1] === 'use')) continue;
      if (!processAlive(Number(match[2]))) { rmSync(entry, {force: true}); continue; }
      if (existsSync(entry)) throw Error('工作区正被构建、测试或清理任务使用，请在任务结束后重试。');
    }
    return leave;
  } catch (error) { leave(); throw error; }
}

export function holdWorkspaceScratch() { return enterStorage('use'); }

export function createScratch(group, prefix = 'run-') {
  if (!/^[a-z][a-z-]*-$/u.test(prefix)) throw Error('Invalid scratch prefix');
  const leave = holdWorkspaceScratch();
  try {
    return mkdtempSync(join(scratchDirectory(group), prefix + 'p' + process.pid + 'x'));
  } finally { leave(); }
}

export function removeScratch(directory, group) {
  if (dirname(resolve(directory)) !== scratchDirectory(group) || !/^run-[a-zA-Z0-9]+$/u.test(basename(directory))) {
    throw Error('Unexpected scratch location: ' + directory);
  }
  if (!existsSync(directory)) return;
  ownedDirectory(directory);
  rmSync(directory, {recursive: true, force: true, maxRetries: 3});
}

export async function clearWorkspaceScratch() {
  const leave = enterStorage('clean');
  try {
    if (!lstatSync(disposableRoot, {throwIfNoEntry: false})) return {cleared: false};
    ownedDirectory(disposableRoot);
    const groups = await readdir(disposableRoot, {withFileTypes: true});
    for (const group of groups) {
      if (!group.isDirectory() || group.isSymbolicLink()) continue;
      const members = await readdir(join(disposableRoot, group.name), {withFileTypes: true});
      for (const member of members) {
        const owner = /-p(\d+)x[A-Za-z0-9]{6}$/u.exec(member.name);
        if (member.isDirectory() && owner && processAlive(Number(owner[1]))) {
          throw Error('构建、预览或测试还在使用临时文件，请结束任务后再清理。');
        }
      }
    }
    await rm(disposableRoot, {recursive: true, force: true, maxRetries: 3});
    return {cleared: true};
  } finally { leave(); }
}
