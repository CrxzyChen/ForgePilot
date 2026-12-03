import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\s+/gu,'');
const registry='studio/compiler/content-extensions.ts', decoder='studio/resource-validation/qoi.ts', composition='studio/compiler/builtin-content-extensions.ts', source='studio/asset-library/source-import.ts';
const rules=[
 ['abi',registry,"v.abi!=='content-image-import/1'"],
 ['permission',registry,'!value.permissions.every(p=>grants.includes(p))'],
 ['license',registry,"!['Apache-2.0','MIT','BSD-3-Clause'].includes(value.license)"],
 ['symbol',registry,'!Object.hasOwn(symbols,value.symbol)'],
 ['version',registry,'entry.manifest.revision!==selection.revision'],
 ['generation',registry,'entry.token!==token'],
 ['input-budget',registry,'bytes.length>CONTENT_IMPORT_LIMITS.inputBytes'],
 ['output-budget',registry,'output.rgba.byteLength>CONTENT_IMPORT_LIMITS.decodedBytes'],
 ['late-result',registry,'constoutput=entry.decode!(source);this.#entry(token);'],
 ['unload',registry,'entry.decode=undefined;'],
 ['busy',registry,"if(this.#calling)returnfail('CONTENT_EXTENSION_BUSY');"],
 ['dimensions',decoder,'pixels*4>CONTENT_IMPORT_LIMITS.decodedBytes'],
 ['colorspace',decoder,"if(input[13]!==0)reject('CONTENT_QOI_COLORSPACE_UNSUPPORTED');"],
 ['trailing',decoder,'if(pos!==end)reject();'],
 ['retirement',composition,'finally{registry.retire();}'],
 ['ordinary-pin',source,'importBuiltinQoi(source.bytes,input.extension)'],
 ['ordinary-inspector',source,'inspectModelImage(source.bytes,source.mime,inspector);'],
 ['ordinary-provenance',source,'captured.content.provenance.push(extensionReceipt)'],
];
export function validateExtensionBoundaries(get=read){
 for(const[n,p,s]of rules)assert(clean(get(p)).includes(s),'extensions-'+n);
 for(const p of [registry,decoder,composition])assert(!/\b(?:eval\s*\(|import\s*\(|new\s+Function\s*\(|require\s*\(|node:(?:fs|net|child_process|vm)|WebAssembly\.)/u.test(get(p)),'extensions executable/device boundary '+p);
 return {owner:'trusted Compiler cold importer',input:'selected bounded bytes',output:'immutable PNG content',runtime:'existing Resources/Rendering',untrustedPluginSandbox:false};
}
export function extensionControls(){
 const rows:string[]=[];for(const[n,p,s]of rules){assert.throws(()=>validateExtensionBoundaries(f=>f===p?clean(read(f)).replaceAll(s,'REMOVED_EXTENSION_GUARD'):read(f)));rows.push('extensions-'+n);}
 for(const[p,s]of [[registry,"import('untrusted.js')"],[decoder,"import fs from 'node:fs';"],[composition,'new Function(code);']]){assert.throws(()=>validateExtensionBoundaries(f=>read(f)+(f===p?s:'')));rows.push('extensions-forbidden-'+p);}
 return rows;
}
