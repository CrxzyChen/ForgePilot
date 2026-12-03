import {assertJsonReturnBudget} from './json-return-budget.ts';
export type NativePreviewDiagnostics = {
  version:'native-preview-diagnostics/1';
  status:'COMPLETE'|'OMITTED_OVER_BUDGET'|'OMITTED_INVALID';
  rows:ReadonlyArray<Readonly<{code:string;message:string;file:string;line:number;column:number;locationStatus:'AVAILABLE'|'UNAVAILABLE'}>>;
};
export function copyNativePreviewDiagnostics(value:unknown):NativePreviewDiagnostics {
  const fail=():never=>{throw Error('NATIVE_PREVIEW_DIAGNOSTICS');};
  assertJsonReturnBudget(value,4096,{exceeded:fail,invalid:fail});
  const v=value as NativePreviewDiagnostics;
  if(!v||Object.keys(v).sort().join(',')!=='rows,status,version'||v.version!=='native-preview-diagnostics/1'||!['COMPLETE','OMITTED_OVER_BUDGET','OMITTED_INVALID'].includes(v.status)||!Array.isArray(v.rows)||v.rows.length>16||(v.status!=='COMPLETE'&&v.rows.length!==0))return fail();
  for(const row of v.rows)if(!row||Object.keys(row).sort().join(',')!=='code,column,file,line,locationStatus,message'||typeof row.code!=='string'||typeof row.message!=='string'||typeof row.file!=='string'||!['AVAILABLE','UNAVAILABLE'].includes(row.locationStatus)||!Number.isSafeInteger(row.line)||!Number.isSafeInteger(row.column)||(row.locationStatus==='AVAILABLE'?(row.line<1||row.column<1):(row.line!==0||row.column!==0)))return fail();
  return Object.freeze({...v,rows:Object.freeze(v.rows.map(r=>Object.freeze({...r})))});
}
