import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import ts from 'typescript';

const [editorPath,output]=process.argv.slice(2);assert(editorPath&&output);
const editor=readFileSync(editorPath,'utf8');
const embedded=/const sdkTypes = `([\s\S]*?)`;/u.exec(editor);
const sdk=embedded?.[1]??readFileSync('sdk/game-sdk/game-sdk.d.ts','utf8');
if(!embedded)assert(editor.includes("import sdkTypes from '../../../sdk/game-sdk/game-sdk.d.ts?raw'"));
mkdirSync(output,{recursive:true});
const files={'sdk.d.ts':sdk,'game.ts':`import {defineSystem,type GameProgressRecord} from '@aigame/sdk';
export const game=defineSystem({onFixedUpdate(ctx){
 const old=ctx.getState();ctx.setState(old);
 const progress=ctx.getGameState!<GameProgressRecord>();ctx.setGameState!(progress);
}});`};
for(const[p,s]of Object.entries(files))writeFileSync(join(output,p),s);
function diagnostics(){const p=ts.createProgram(Object.keys(files).map(p=>resolve(output,p)),{strict:true,noEmit:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,types:[],skipLibCheck:true});return ts.getPreEmitDiagnostics(p).map(d=>({code:d.code,message:ts.flattenDiagnosticMessageText(d.messageText,'\n')}));}
const valid=diagnostics();
writeFileSync(join(output,'game.ts'),files['game.ts'].replace('ctx.setState(old);','ctx.setState(old);ctx.executeArbitraryCode();'));
const invalid=diagnostics();
const result={status:valid.length===0&&invalid.length===1&&invalid[0].code===2339?'PASS':'FAIL',canonical:!embedded,valid,invalid};
writeFileSync(join(output,'result.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));assert.equal(result.status,'PASS');
