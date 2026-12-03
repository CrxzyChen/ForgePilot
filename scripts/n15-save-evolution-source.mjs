import {readFileSync} from 'node:fs';
import {join} from 'node:path';
/** Authored release changes, consumed by the real Studio source-edit transaction. */
export function saveEvolutionSource(root,edition,report){
 const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')),files={},put=(p,v)=>files[p]=typeof v==='string'?v:JSON.stringify(v,null,2)+'\n';
 const manifests=[...new Set(['scripts/runtime.json',...Object.values(read('scripts/scenes.json').scenes).map(s=>s.manifest)])];
 const policy={version:'native-save-evolution/1',release:'complete-character-budget-acceptance:release-'+edition,mode:'progress-resume/1',accepts:[]};
 if(edition===2){
  if(report?.version!=='native-save-compatibility-report/1'||report.release!=='complete-character-budget-acceptance:release-1')throw Error('Actual first-release build identity required');
  const old=path=>({op:'old',path}),item=path=>({op:'item',path}),literal=value=>({op:'literal',value});
  const value={op:'record',fields:{coins:old(['coins']),stage:old(['stage']),chapter:literal(2),
   bag:{op:'array',from:['inventory'],item:{op:'record',fields:{id:item(['id']),amount:item(['quantity']),equipped:item(['equipped'])}}},
   quests:{op:'array',from:['quests'],item:{op:'record',fields:{id:item(['id']),done:item(['done']),goals:item(['goals']),rewarded:literal(false)}}}}};
  policy.accepts=report.identities.map(from=>({from,target_scene:'fixture:recovered',value}));
 }
 for(const path of manifests){const m=read(path);m.save_evolution=policy;
  if(edition===2){if(m.game_flow.schema!=='game:structured-progress/2')throw Error('Expected saved V1 schema');
   m.game_flow.schema='complete-character-budget-acceptance:progress/3';const f=m.game_flow.fields;f.bag=f.inventory;delete f.inventory;const fields=f.bag.shape.items.fields;fields.amount=fields.quantity;delete fields.quantity;
   f.quests.shape.items.fields.rewarded={kind:'boolean'};f.chapter={shape:{kind:'number'},default:0,carry_on_restart:true};
  }put(path,m);
 }
 const game=read('project.aigame.json');game.version=edition+'.0.0';put('project.aigame.json',game);
 if(edition===2){let source=readFileSync(join(root,'scripts/save-recovery.ts'),'utf8').replaceAll('inventory','bag').replaceAll('quantity','amount').replace('coins:number;stage:number;','coins:number;stage:number;chapter:number;').replace('done:boolean;goals:number[]','done:boolean;rewarded:boolean;goals:number[]').replace('done:i%2===0,goals:','done:i%2===0,rewarded:false,goals:');
  source=source.replace("  if(progressAction===10)",`  if(progressAction===11){check(s,64,32);if(s.chapter!==2||s.quests.some(q=>q.rewarded!==false))throw Error('Upgrade fields differ');state.pending=ctx.requestSave('progress-v2');}
  if(progressAction===12)ctx.requestLoad('progress-v2');
  if(progressAction===13){check(s,64,32);if(s.chapter!==2)throw Error('New-process upgrade state differs');state.pending=ctx.requestSave('progress-v2-exit');}
  if(progressAction===15){if(!(state as any).migrationRejected||s.bag.length!==0||s.quests.length!==0||s.chapter!==0)throw Error('Failed migration changed progress or produced no rejection receipt');state.pending=ctx.requestSave('rejected');}
  if(progressAction===16)(state as any).pendingReject=ctx.requestLoad('progress');
  if(progressAction===10)`);
  source=source.replace("'Inventory '+progress.bag.length","'Bag '+progress.bag.length");put('scripts/save-recovery.ts',source);
  source=source.replace(' const pressed=',` if((state as any).pendingReject){const r=ctx.takePersistenceResult((state as any).pendingReject);if(r){if(r.outcome.status!=='failed'||!JSON.stringify(r).includes('NATIVE_SAVE_MIGRATION_PATH'))throw Error('Unexpected migration rejection');(state as any).migrationRejected=true;delete (state as any).pendingReject;}}
 const pressed=`);put('scripts/save-recovery.ts',source);
 }
 return files;
}
export function evolutionTape(phase){
 const actions={v1:[1,2,6],upgrade:[9,11],retry:[9,11],reopen:[12,13],rejected:[16,15]}[phase];if(!actions)throw Error('Unknown upgrade phase');
 return {version:'native-input-replay/1',events:actions.flatMap((value,i)=>[{atMs:2000+i*4000,action:'input:progress',value},{atMs:4500+i*4000,action:'input:progress',value:0}])};
}
export function savePayload(path){const v=JSON.parse(readFileSync(path,'utf8'));return typeof v.payload==='string'?JSON.parse(v.payload):v;}
export function assertEvolvedProgress(assert,payload,edition){
 assert.equal(payload.version,'native-player-save/7');const p=payload.compatibility;assert.equal(p.identity.release,'complete-character-budget-acceptance:release-'+edition);
 const s=p.progress.values;const items=edition===1?s.inventory:s.bag;assert.equal(items.length,64);assert.equal(s.quests.length,32);
 for(let i=0;i<64;i++)assert.deepEqual(items[i],edition===1?{id:'item:'+i,quantity:i+1,equipped:i===0}:{id:'item:'+i,amount:i+1,equipped:i===0});
 for(let i=0;i<32;i++)assert.deepEqual(s.quests[i],{id:'quest:'+i,done:i%2===0,goals:[1,2,3,4],...(edition===2?{rewarded:false}:{})});
 if(edition===2){assert.equal(s.chapter,2);assert.equal(p.identity.scene_key,'fixture:recovered');assert.equal(p.progress.definition.schema,'complete-character-budget-acceptance:progress/3');}
}
