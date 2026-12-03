import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const namespace = 'aigame-authoring-tests-v1';
type Owner = {
  version: 1;
  directory: string;
  ownerPid: number;
  workerPid: number | null;
  guardPid: number | null;
};
const live = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    return true; // Permission errors or ambiguous identity never authorize removal.
  }
};
const validPid = (pid: unknown): pid is number =>
  Number.isSafeInteger(pid) && Number(pid) > 0;

async function directory(parent: string) {
  const base = join(await realpath(parent), namespace);
  await mkdir(base, { recursive: true, mode: 0o700 });
  if ((await lstat(base)).isSymbolicLink() || (await realpath(base)) !== base)
    throw new Error('Authoring scratch namespace must be a real directory.');
  return base;
}

async function inspect(
  base: string,
  name: string,
): Promise<{ root: string; owner: Owner } | undefined> {
  if (!/^run-[A-Za-z0-9]+$/u.test(name)) return;
  const root = resolve(base, name);
  try {
    const stat = await lstat(root);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (await realpath(root)) !== root
    )
      return;
    const marker = join(root, '.ownership.json');
    const metadata = await lstat(marker);
    if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > 1024)
      return;
    const owner = JSON.parse(await readFile(marker, 'utf8')) as Owner;
    if (
      owner.version !== 1 ||
      owner.directory !== name ||
      !validPid(owner.ownerPid) ||
      (owner.workerPid !== null && !validPid(owner.workerPid)) ||
      (owner.guardPid !== null &&
        (!validPid(owner.guardPid) || owner.workerPid === null)) ||
      Object.keys(owner).sort().join(',') !==
        'directory,guardPid,ownerPid,version,workerPid'
    )
      return;
    return { root, owner };
  } catch {
    return;
  } // Unreadable, missing or malformed records are retained.
}

/** Domain-owned recovery; never reclaim unknown directories or live/ambiguous identities. */
export async function recoverAuthoringTestScratch(parent = tmpdir()) {
  const base = await directory(parent);
  const removed: string[] = [];
  const retained: string[] = [];
  for (const entry of await readdir(base, { withFileTypes: true })) {
    const inspected = await inspect(base, entry.name);
    if (
      !inspected ||
      [
        inspected.owner.ownerPid,
        inspected.owner.workerPid,
        inspected.owner.guardPid,
      ].some((pid) => pid !== null && live(pid))
    ) {
      retained.push(entry.name);
      continue;
    }
    // Stable ownership is published before run/execute IPC, so unrecorded children
    // have no permission to populate this directory. A recorded guard must exit first.
    await rm(inspected.root, {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 50,
    });
    removed.push(inspected.root);
  }
  return { base, removed, retained };
}

export async function createAuthoringTestScratch(parent = tmpdir()) {
  const recovery = await recoverAuthoringTestScratch(parent);
  const root = await mkdtemp(join(recovery.base, 'run-'));
  const owner: Owner = {
    version: 1,
    directory: basename(root),
    ownerPid: process.pid,
    workerPid: null,
    guardPid: null,
  };
  const persist = async () => {
    const pending = join(root, '.ownership.pending');
    await writeFile(pending, JSON.stringify(owner), { mode: 0o600 });
    await rename(pending, join(root, '.ownership.json'));
  };
  await persist();
  return {
    root,
    recovery,
    async recordWorker(pid: number) {
      if (!validPid(pid) || owner.workerPid !== null)
        throw new Error('Invalid authoring worker ownership transition.');
      owner.workerPid = pid;
      await persist();
    },
    async recordGuard(pid: number) {
      if (!validPid(pid) || owner.workerPid === null || owner.guardPid !== null)
        throw new Error('Invalid authoring guard ownership transition.');
      owner.guardPid = pid;
      await persist();
    },
    async remove() {
      const inspected = await inspect(recovery.base, basename(root));
      if (
        !inspected ||
        JSON.stringify(inspected.owner) !== JSON.stringify(owner)
      )
        throw new Error(
          'Authoring scratch ownership changed; retaining directory.',
        );
      if (
        [owner.workerPid, owner.guardPid].some(
          (pid) => pid !== null && live(pid),
        )
      )
        throw new Error('Authoring child still alive; retaining scratch.');
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 20,
        retryDelay: 50,
      });
    },
  };
}
