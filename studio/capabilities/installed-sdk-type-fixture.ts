// Shared by source and installed contract verification.
export const SDK_CONTRACT_TYPE_FIXTURE = `import type {GameContext, SemanticId} from '@aigame/sdk';
export function check(ctx: GameContext) {
  // @ts-expect-error Audio selection is optional.
  ctx.readAudio('voice:a');
  if(ctx.readAudio && ctx.controlAudio) {
    const frame:number=ctx.readAudio('voice:a').frame; void frame;
    ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});
    // @ts-expect-error Unsupported device operation.
    ctx.controlAudio({voice:'voice:a',control:{op:'device'}});
  }
  // @ts-expect-error Animation selection is optional.
  ctx.readAnimation('animation-instance:actor');
  if(ctx.readAnimation && ctx.controlAnimation) {
    const state=ctx.readAnimation('animation-instance:actor');
    const tick:number=state.absoluteTick; void tick;
    ctx.controlAnimation({instance:'animation-instance:actor',control:{op:'seek',position_tick:10}});
    // @ts-expect-error Unsupported direct pose operation.
    ctx.controlAnimation({instance:'animation-instance:actor',control:{op:'pose'}});
  }
  if(ctx.querySpatialSnapshot) {
    const mixed=ctx.querySpatialSnapshot({space:'2d',kind:'nearest',point:[0,0,0],radius:1,limit:1});
    const space:'2d'|'3d'=mixed.space;void space;
    // @ts-expect-error Unknown mixed dimension.
    ctx.querySpatialSnapshot({space:'mixed',kind:'nearest',point:[0,0,0],radius:1,limit:1});
    const single=ctx.querySpatialSnapshot({kind:'nearest',point:[0,0,0],radius:1,limit:1});
    // @ts-expect-error Single-space overload has no echoed dimension.
    single.space;
  }
  // @ts-expect-error Character capability is optional.
  ctx.moveCharacter({body:'fixture:body',translation:[0,0,0]});
  if(ctx.moveCharacter && ctx.readCharacterMovement) {
    ctx.moveCharacter({body:'fixture:body',translation:[0,0,0],maxSlopeAngleDegrees:45});
    // @ts-expect-error Character translation is three-dimensional.
    ctx.moveCharacter({body:'fixture:body',translation:[0,0]});
    const result=ctx.readCharacterMovement('fixture:body');
    if(result){const grounded:boolean=result.grounded; const contacts:SemanticId[]=result.collisions; void grounded; void contacts;}
  }
  // @ts-expect-error Physics capability is optional.
  ctx.commandPhysics({dimension:'2d',commands:[]});
  // @ts-expect-error selected physics must be checked
  ctx.destroyPhysicsObject('fixture:body');
  // @ts-expect-error selected prefab catalog must be checked
  ctx.instantiatePhysicsPrefab({prefab:'asset:body',instance:'fixture:new',translation:[0,0]});
  if(ctx.instantiatePhysicsPrefab) {
    ctx.instantiatePhysicsPrefab({prefab:'asset:body',instance:'fixture:new',translation:[0,0,0]});
    // @ts-expect-error translation has two or three axes
    ctx.instantiatePhysicsPrefab({prefab:'asset:body',instance:'fixture:new',translation:[0]});
  }
  if(ctx.destroyPhysicsObject) {
    ctx.destroyPhysicsObject('fixture:body');
    // @ts-expect-error semantic ID is a string
    ctx.destroyPhysicsObject(5);
  }
  if(ctx.commandPhysics) {
    ctx.commandPhysics({dimension:'2d',commands:[{kind:'velocity',body:'fixture:body',value:[1,0]}]});
    // @ts-expect-error Wrong dimension vector.
    ctx.commandPhysics({dimension:'3d',commands:[{kind:'impulse',body:'fixture:body',value:[1,0]}]});
    // @ts-expect-error Unsupported direct pose mutation.
    ctx.commandPhysics({dimension:'2d',commands:[{kind:'pose',body:'fixture:body',value:[1,0]}]});
  }
  // @ts-expect-error Physics capability is optional.
  ctx.queryPhysicsSnapshot({kind:'ray',dimension:'2d',origin:[0,0],direction:[1,0],distance:10,limit:1});
  if(ctx.queryPhysicsSnapshot) {
    const ray=ctx.queryPhysicsSnapshot({kind:'ray',dimension:'2d',origin:[0,0],direction:[1,0],distance:10,limit:1});
    const distance:number=ray.hits[0].distance; void distance;
    // @ts-expect-error Wrong dimension vector.
    ctx.queryPhysicsSnapshot({kind:'ray',dimension:'2d',origin:[0,0,0],direction:[1,0],distance:10,limit:1});
    const overlap=ctx.queryPhysicsSnapshot({kind:'overlap',dimension:'3d',position:[0,0,0],shape:{kind:'ball',radius:1},limit:1});
    // @ts-expect-error Overlap has no ray distance.
    overlap.hits[0].distance;
  }
  // @ts-expect-error Capability may be absent without explicit selection.
  ctx.requestSave('campaign');
  if (!ctx.requestSave || !ctx.requestLoad || !ctx.takePersistenceResult) return;
  const id: SemanticId = ctx.requestSave('campaign');
  const result=ctx.takePersistenceResult(id);
  if(result?.outcome.status === 'failed') { const code: string=result.outcome.code; void code; }
  if(result?.outcome.status === 'saved') { const tick: number=result.outcome.tick; void tick; }
  // @ts-expect-error Slot names are strings, not host filesystem options.
  ctx.requestLoad({path:'C:/save.json'});
}
`;
