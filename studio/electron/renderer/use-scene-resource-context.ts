import {useEffect,useMemo,useState} from 'react';
import type {SceneDocument} from '../../contracts/scene-documents.ts';
import type {SceneResourceContext} from '../../contracts/scene-resource-context.ts';
import {verifySceneResourceContext} from './scene-resource-context.ts';

export function useSceneResourceContext(root:string,path:string|undefined,scene:SceneDocument|undefined,refresh:number) {
  const sceneText=useMemo(()=>scene?JSON.stringify(scene):'',[scene]);
  const key=useMemo(()=>path&&sceneText?JSON.stringify([root,path,sceneText,refresh]):'',[root,path,sceneText,refresh]);
  const[state,setState]=useState<{key:string;data?:SceneResourceContext;error?:string}>({key:''});
  useEffect(()=>{
    let active=true;
    void(async()=>{
      await Promise.resolve();if(!active)return;setState({key});if(!key||!path)return;
      const result=await window.aiGameStudio.workspace.sceneResourceContext(path,root);
      if(!active)return;if(!result.ok)throw Error(result.error.code+': '+result.error.message);
      const data=await verifySceneResourceContext(result.value,path,sceneText,()=>active);
      if(active&&data)setState({key,data});
    })().catch(reason=>{if(active)setState({key,error:String(reason)});});
    return()=>{active=false;};
  },[key,path,root,sceneText]);
  if(!key)return{status:'idle' as const,data:null,error:undefined};
  if(state.key!==key||(!state.data&&!state.error))return{status:'loading' as const,data:null,error:undefined};
  if(state.error)return{status:'error' as const,data:null,error:state.error};
  return{status:'ready' as const,data:state.data!,error:undefined};
}
