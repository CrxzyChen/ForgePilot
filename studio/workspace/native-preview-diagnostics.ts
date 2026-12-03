import {copyNativePreviewDiagnostics,type NativePreviewDiagnostics} from '../contracts/native-preview-diagnostics.ts';
import {nativeRuntimeCompileDiagnostics} from './native-runtime-compile-diagnostics.ts';
/** Failure-only projection. No stderr parsing or invented source locations. */
export function previewCompileDiagnostics(error:unknown):NativePreviewDiagnostics|undefined {
  const source=nativeRuntimeCompileDiagnostics(error,0);if(!source)return undefined;
  const omitted=(status:NativePreviewDiagnostics['status'])=>copyNativePreviewDiagnostics({version:'native-preview-diagnostics/1',status,rows:[]});
  if(source.some(r=>r.diagnosticsStatus==='OMITTED_INVALID'))return omitted('OMITTED_INVALID');
  if(source.length>16||source.some(r=>r.diagnosticsStatus==='OMITTED_OVER_BUDGET'))return omitted('OMITTED_OVER_BUDGET');
  try{return copyNativePreviewDiagnostics({version:'native-preview-diagnostics/1',status:'COMPLETE',rows:source.map(r=>({code:r.code,message:r.message,file:r.file,line:r.line,column:r.column,locationStatus:r.locationStatus??'UNAVAILABLE'}))});}
  catch{return omitted('OMITTED_OVER_BUDGET');}
}
