import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

/** Called only by the endpoint winner, before any task connection is released. */
export async function recoverComputeScratch(
  endpoint: string,
  storageDirectory: string,
) {
  const identity = createHash('sha256').update(endpoint).digest('hex');
  const base = await realpath(storageDirectory);
  const root = resolve(base, `fp-compute-${identity.slice(0, 24)}`);
  const within = relative(base, root);
  if (!within || within.startsWith('..') || isAbsolute(within))
    throw Error('Invalid compute scratch boundary');
  await mkdir(root, { recursive: true, mode: 0o700 });
  if ((await lstat(root)).isSymbolicLink() || (await realpath(root)) !== root)
    throw Error('Compute scratch root must be a real owned directory');
  const owner = join(root, '.owner.json');
  const expected = JSON.stringify({ version: 1, endpointHash: identity });
  try {
    const stat = await lstat(owner);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > 256 ||
      (await readFile(owner, 'utf8')) !== expected
    )
      throw Error('Compute scratch ownership mismatch');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const entries = await readdir(root);
    const pending = join(root, '.owner.pending');
    if (entries.length === 1 && entries[0] === '.owner.pending') {
      const stat = await lstat(pending);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.size > 256 ||
        !expected.startsWith(await readFile(pending, 'utf8'))
      )
        throw Error('Invalid interrupted scratch ownership record');
    } else if (entries.length)
      throw Error('Refusing to claim a non-empty scratch directory');
    await writeFile(pending, expected, {
      flag: entries.length ? 'w' : 'wx',
      mode: 0o600,
    });
    await rename(pending, owner);
  }
  const removed: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.name === '.owner.json') continue;
    // Only the service's preview allocator uses this namespace. Unknown content
    // is retained and blocks startup, rather than being treated as disposable.
    if (
      !/^aigame-changeset-preview-[A-Za-z0-9_-]+$/u.test(entry.name) ||
      !entry.isDirectory() ||
      entry.isSymbolicLink()
    )
      throw Error('Unexpected content in compute scratch directory');
    const target = resolve(root, entry.name);
    const child = relative(root, target);
    if (
      !child ||
      child.startsWith('..') ||
      isAbsolute(child) ||
      (await realpath(target)) !== target
    )
      throw Error('Compute scratch cleanup escaped its owner directory');
    await rm(target, {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 50,
    });
    removed.push(entry.name);
  }
  return { root, removed };
}
