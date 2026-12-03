/// <reference types="vite/client" />
import React from 'react';
import {captureDiffContexts,inspectDiffContexts,contextSnapshot} from './r17-diff-context-observer.ts';
import {captureDiffModels,inspectDiffModels} from './r17-diff-model-observer.ts';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
// @ts-expect-error Installed Monaco private registry is inspected only by this probe.
import {CommandsRegistry} from 'monaco-editor/esm/vs/platform/commands/common/commands';
// @ts-expect-error Installed Monaco private service is inspected only by this probe.
import {StandaloneServices} from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices';
// @ts-expect-error Installed Monaco private service token has no declarations.
import {IKeybindingService} from 'monaco-editor/esm/vs/platform/keybinding/common/keybinding';
import {SourceEditor,DiffEditor} from '../../studio/electron/renderer/SourceEditor.tsx';
import '../../studio/electron/renderer/styles.css';
const root=createRoot(document.getElementById('root')!),saves=[0,0],noop=()=>{};
const preferences={viewMode:'side-by-side' as const,ignoreTrimWhitespace:false,wordWrap:false,hideUnchangedRegions:false,contextLineCount:3 as const};
const before=Array.from({length:30},(_,i)=>'neutral line '+i).join('\n');
const after=before.replace('line 3','line three').replace('line 22','line twenty two');
const settle=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
const snapshot=()=>({contexts:contextSnapshot(),diffEditors:monaco.editor.getDiffEditors().map(e=>({id:e.getId(),connected:e.getContainerDomNode().isConnected})),domListenerContainers:Reflect.get(StandaloneServices.get(IKeybindingService),'_domNodeListeners').map((e:{domNode:HTMLElement})=>({connected:e.domNode.isConnected})),commands:CommandsRegistry.getCommands().size,bindings:Reflect.get(StandaloneServices.get(IKeybindingService),'_dynamicKeybindings').length,editors:monaco.editor.getEditors().length,models:monaco.editor.getModels().length,saves:[...saves],hunks:[...document.querySelectorAll('.diff-hunk-navigation output')].map(e=>e.textContent),styles:document.querySelectorAll('style').length});
const source=(i:number)=><SourceEditor key={'source-'+i} path={'neutral-'+i+'.txt'} source={'source '+i} dirty={false} onSave={()=>saves[i]++} onChange={noop} onDiagnostics={noop}/>;
const diff=(i:number,revision:number)=><DiffEditor key={'diff-'+i} path={'review-'+i+'.txt'} before={before} after={after+('\nrevision '+revision)} source="changeset" originalLabel="变更前" modifiedLabel="变更后" preferences={preferences} onPreferencesChange={noop}/>;
async function mount(kind:string,revision=0){flushSync(()=>root.render(<div style={{display:'flex',height:'850px',width:'1400px'}}>{[0,1].slice(0,kind.endsWith('pair')?2:1).map(i=><div key={i} style={{width:kind.endsWith('pair')?'50%':'100%',height:'100%'}}>{kind.startsWith('source')?source(i):diff(i,revision)}</div>)}</div>));await settle();captureDiffModels();captureDiffContexts();return snapshot();}
async function clear(){flushSync(()=>root.render(null));await settle();return snapshot();}
Object.assign(window,{lifetimeProbe:{inspectDiffModels,inspectDiffContexts,snapshot,mount,clear,async keepSecondDiff(){flushSync(()=>root.render(<div style={{display:'flex',height:'850px',width:'1400px'}}>{[1].map(i=><div key={i} style={{width:'50%',height:'100%'}}>{diff(i,0)}</div>)}</div>));await settle();return snapshot();},point(index:number){const e=monaco.editor.getEditors()[index],r=e.getDomNode()!.getBoundingClientRect();return{x:Math.round(r.left+100),y:Math.round(r.top+10)};},async repeat(){
 await mount('source');await clear();const baseline=snapshot(),rows=[];
 for(let i=0;i<20;i++){await mount('source');const sourceMounted=snapshot();await clear();const sourceClosed=snapshot();await mount('diff',i);const diffMounted=snapshot();await mount('diff',i+1);const diffReplaced=snapshot();await clear();rows.push({iteration:i,sourceMounted,sourceClosed,diffMounted,diffReplaced,closed:snapshot(),modelLifetimes:inspectDiffModels(),contextOwners:inspectDiffContexts()});}
 return{baseline,rows,final:snapshot(),modelLifetimes:inspectDiffModels()};
},async focus(index:number){const e=monaco.editor.getEditors()[index];if(!e)throw Error('Missing editor');e.setPosition({lineNumber:1,column:1});e.focus();await settle();return{id:e.getId(),uri:e.getModel()?.uri.toString(),hasTextFocus:e.hasTextFocus()};}}});

