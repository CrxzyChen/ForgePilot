import fs from 'node:fs';
import { resolve } from 'node:path';
import { observePackageReads } from './package-read-observation.mjs';
const destination = process.env.R17_PACKAGE_READ_LOG;
const frame = resolve(process.env.R17_PACKAGE_FRAME), receipt = resolve(process.env.R17_PACKAGE_RECEIPT);
if (!destination) throw Error('Missing private read observer destination');
observePackageReads([frame, receipt], ({ path, bytes }) =>
  fs.appendFileSync(destination, JSON.stringify({ kind: path === frame ? 'frame' : 'receipt', path, bytes, pid: process.pid }) + '\n'));
