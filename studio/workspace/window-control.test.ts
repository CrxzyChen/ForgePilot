import assert from 'node:assert/strict';
import {test} from 'node:test';
import {NativePreviewService} from './native-preview-service.ts';
await test('Studio rejects unsupported window counts before creating a process',()=>{
 for(const windowCount of [0,9,1.5,NaN])assert.throws(()=>new NativePreviewService({windowCount,projectRoot:'unused',executable:'unused'}),/原生游戏预览/);
});

import Ajv from 'ajv';
import {readFileSync} from 'node:fs';
await test('window-control/1 schema rejects malformed and unknown requests',()=>{
 const validate=new Ajv({strict:false}).compile(JSON.parse(readFileSync('schemas/window-control-v1.json','utf8')));
 const r={version:'window-control/1',window:1,command:{kind:'text',phase:'preedit',text:'中文',range:[0,6]}};
 assert(validate(r));
 for(const value of [{...r,version:'window-control/2'},{...r,window:-1},{...r,command:{kind:'unknown'}},{...r,command:{kind:'text-focus',rect:[0,0,-1,5]}},{...r,command:{kind:'resize',size:[0,1]}}])assert(!validate(value));
});
