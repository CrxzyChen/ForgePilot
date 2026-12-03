import fs from 'node:fs';
import { resolve, sep } from 'node:path';

if (resolve(process.argv[1] ?? '') === resolve('studio/server/engine-mcp-server.ts')) {
  const project = process.env.AIGAME_R17_STRINGIFY_PROJECT;
  const log = process.env.AIGAME_R17_STRINGIFY_LOG;
  if (!project || !log || !resolve(project).startsWith(resolve('artifacts/engine-functional/r17-review-serialization') + sep))
    throw Error('Missing owned stringify observer scope');
  const original = JSON.stringify;
  const isChange = value => value && typeof value === 'object' &&
    typeof value.id === 'string' && value.id.startsWith('changeset:') &&
    Array.isArray(value.files) && Array.isArray(value.operations);
  JSON.stringify = function(...args) {
    const encoded = Reflect.apply(original, JSON, args);
    const value = args[0];
    const kind = isChange(value) ? 'body' :
      value?.jsonrpc === '2.0' && isChange(value.result?.structuredContent) ? 'frame' : undefined;
    if (kind) fs.appendFileSync(log, original({kind,pid:process.pid,changeId:kind==='body'?value.id:value.result.structuredContent.id,requestId:kind==='frame'?value.id:null,bytes:Buffer.byteLength(encoded)})+'\n');
    return encoded;
  };
}
