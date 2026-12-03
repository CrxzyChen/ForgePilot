import type {NativePreviewStatus} from '../../contracts/native-preview.ts';
export function NativePreviewProblems({preview,open}:{preview:NativePreviewStatus|null;open:(path:string,line?:number,column?:number)=>void}){
 if(!preview?.error)return null;
 return <section className="native-preview-problems" aria-label="原生预览错误">
  <p>{preview.error} · Tick {preview.tick} · {preview.owner??'会话未建立'}</p>
  <code title={preview.projectRevision??''}>来源 {preview.projectRevision??'UNAVAILABLE'}</code>
  {preview.diagnostics?.status==='COMPLETE'?preview.diagnostics.rows.map((r,i)=><button key={i} disabled={!r.file} onClick={()=>open(r.file,r.locationStatus==='AVAILABLE'?r.line:undefined,r.locationStatus==='AVAILABLE'?r.column:undefined)}>
    {r.file||'文件不可得'}{r.locationStatus==='AVAILABLE'?`:${r.line}:${r.column}`:' · 位置不可得（UNAVAILABLE）'} — {r.code} · {r.message}
  </button>):<p>源码位置不可得（UNAVAILABLE）{preview.diagnostics?` · ${preview.diagnostics.status}`:''}；未推断行号。</p>}
 </section>;
}
