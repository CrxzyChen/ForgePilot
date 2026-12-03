// Additive N12-07 examples; the historical fixture remains byte-identical.
export const PHYSICS_JOINT_TYPE_FIXTURE = `
export function checkJoints(ctx: import('@aigame/sdk').GameContext) {
  // @ts-expect-error Joint selection is optional.
  ctx.commandPhysicsJoints({version:'physics-joints/1',dimension:'2d',commands:[]});
  if (ctx.commandPhysicsJoints && ctx.isPhysicsJointConnected) {
    const connected: boolean = ctx.isPhysicsJointConnected('joint:door'); void connected;
    ctx.commandPhysicsJoints({version:'physics-joints/1',dimension:'3d',commands:[{joint:'joint:door',connected:false}]});
    // @ts-expect-error An explicit command version is required.
    ctx.commandPhysicsJoints({dimension:'2d',commands:[]});
    // @ts-expect-error No backend handle crosses the SDK.
    ctx.isPhysicsJointConnected(5);
    // @ts-expect-error Motor control is not in the supported subset.
    ctx.commandPhysicsJoints({version:'physics-joints/1',dimension:'2d',commands:[{joint:'joint:door',motor:1}]});
  }
}
`;
