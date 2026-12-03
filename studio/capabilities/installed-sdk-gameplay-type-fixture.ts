/** Existing gameplay contracts; retain every historical positive and negative fixture. */
export const GAMEPLAY_TYPE_FIXTURE=`
export function checkSelectedGameplay(ctx:import('@aigame/sdk').GameContext){
 // @ts-expect-error No implicit gameplay selection.
 ctx.getGameState();
 // @ts-expect-error No implicit pause selection.
 ctx.setGamePaused(true);
 if(ctx.getGameState&&ctx.setGameState&&ctx.requestGameFlow){
  const legacy:Readonly<Record<string,boolean|number|string>>=ctx.getGameState();void legacy;
  ctx.setGameState({score:1,complete:false,name:'hero'});
  const inventory=ctx.getGameState<{inventory:readonly {id:string;count:number}[]}>();
  const count:number=inventory.inventory[0].count;void count;
  ctx.setGameState({inventory:[{id:'item:potion',count:2}],quests:[{id:'quest:first',complete:true}]});
  ctx.requestGameFlow('scene:next','continue');
  // @ts-expect-error Progress excludes null.
  ctx.setGameState({score:null});
  // @ts-expect-error Progress excludes executable state.
  ctx.setGameState({callback:()=>1});
  // @ts-expect-error Returned progress is readonly.
  inventory.inventory[0]={id:'x',count:1};
  // @ts-expect-error No implicit arbitrary handoff mode.
  ctx.requestGameFlow('scene:next','resume');
 }
 if(ctx.getGamePause&&ctx.setGamePaused){
  const pause=ctx.getGamePause();
  const version:'native-game-pause/1'|'native-game-pause/2'=pause.version;void version;
  const paused:boolean=pause.paused;void paused;ctx.setGamePaused(false);
  // @ts-expect-error No nonboolean pause request.
  ctx.setGamePaused(1);
 }
 if(ctx.behavior){
  const version:'native-object-behavior/1'|'native-object-behavior/2'|'native-object-behavior/3'=ctx.behavior.version;void version;
  if(ctx.behavior.version!=='native-object-behavior/1'&&ctx.behavior.origin){const prefab:import('@aigame/sdk').SemanticId=ctx.behavior.origin.prefab;void prefab;
   // @ts-expect-error Runtime owns immutable behavior identity.
   ctx.behavior.origin.instance='instance:other';
  }
 }
}
`;
