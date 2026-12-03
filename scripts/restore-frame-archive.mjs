import { resolve } from 'node:path';
import { restoreFrames } from './engine/frame-archive.mjs';

const [archive, destination] = process.argv.slice(2);
if (!archive || !destination || process.argv.length !== 4) {
  throw Error('Usage: node scripts/restore-frame-archive.mjs ARCHIVE NEW_DIRECTORY');
}
console.log(JSON.stringify({frames: await restoreFrames(resolve(archive), resolve(destination)), destination: resolve(destination)}));
