// Additive N13-05 examples; prior type fixtures remain unchanged.
export const PHYSICS_ASSEMBLY_TYPE_FIXTURE = `
export function checkAssemblies(ctx: import('@aigame/sdk').GameContext) {
  // @ts-expect-error Explicit selection remains optional.
  ctx.commandPhysicsAssemblies({version:'physics-assemblies/1',dimension:'3d',commands:[]});
  if(ctx.commandPhysicsAssemblies && ctx.getPhysicsAssemblyMode && ctx.destroyPhysicsAssembly) {
    const mode:'driven'|'simulated'=ctx.getPhysicsAssemblyMode('ragdoll:actor');void mode;
    ctx.commandPhysicsAssemblies({version:'physics-assemblies/1',dimension:'3d',commands:[{kind:'mode',assembly:'ragdoll:actor',mode:'simulated'}]});
    ctx.commandPhysicsAssemblies({version:'physics-assemblies/1',dimension:'3d',commands:[{kind:'drive',assembly:'ragdoll:actor',poses:[{body:'bone:head',position:[0,1,0],rotation:[0,0,0,1]}]}]});
    ctx.destroyPhysicsAssembly('soft:tetrahedron');
    // @ts-expect-error No 2D assembly contract.
    ctx.commandPhysicsAssemblies({version:'physics-assemblies/1',dimension:'2d',commands:[]});
    // @ts-expect-error No implicit version selection.
    ctx.commandPhysicsAssemblies({dimension:'3d',commands:[]});
    // @ts-expect-error No partial blended mode.
    ctx.commandPhysicsAssemblies({version:'physics-assemblies/1',dimension:'3d',commands:[{kind:'mode',assembly:'ragdoll:actor',mode:'blended'}]});
    // @ts-expect-error No backend handles.
    ctx.getPhysicsAssemblyMode(12);
  }
}
`;
