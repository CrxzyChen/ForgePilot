import {useLayoutEffect,useMemo,useSyncExternalStore} from 'react';
import type {SourceHandoff} from '../../../../contracts/source-handoff.ts';
import type {DocumentSession} from './document-session.ts';
import type {EditorBuffer} from './editor-save-state.ts';
import type {SourceSaveResult} from './source-handoff.ts';
import {SourceHandoffUI} from './source-handoff-ui.ts';

export function useSourceHandoff(session:DocumentSession,root:string,
 save:(path:string,buffer:EditorBuffer)=>Promise<SourceSaveResult>){
 const owner=useMemo(()=>new SourceHandoffUI(session,root),[session,root]);
 const {prompt,pending}=useSyncExternalStore(owner.subscribe,owner.getSnapshot,owner.getSnapshot);
 useLayoutEffect(()=>{owner.activate();return owner.retire;},[owner]);
 async function run<T>(action:string,dispatch:(source:SourceHandoff)=>Promise<T>){
  try{return await owner.run(action,save,dispatch);}
  catch(error){
   if(error instanceof Error&&error.message==='SOURCE_HANDOFF_CANCELLED')return;
      const messages: Record<string, string> = {
        SOURCE_HANDOFF_CHANGED: '等待期间文档发生了变化。新修改已保留，请重新确认要运行或构建的版本。',
        SOURCE_HANDOFF_VALIDATION: '模型校验未成功，未开始运行或构建。请修复后重试。',
        SOURCE_HANDOFF_SAVE_REJECTED: '保存未完成，未开始运行或构建。请检查文档后重试。',
        SOURCE_HANDOFF_SAVE_PENDING: '文件正在保存，暂时无法确认磁盘版本。请等待保存完成后重试。',
        SOURCE_HANDOFF_TIMEOUT: '等待保存或校验超过一分钟，已取消本次交接。草稿保留，请检查任务状态。',
        SOURCE_HANDOFF_LIMIT: '打开的文档超过本次交接上限（256 个）。请先关闭部分文档。',
      };
      if (error instanceof Error && messages[error.message])
        throw Error(`${error.message}: ${messages[error.message]}`);
      throw error;
  }
 }
 return {run,prompt,pending,choose:owner.choose,cancel:owner.cancel};
}
