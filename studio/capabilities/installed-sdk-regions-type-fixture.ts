// Additive regional topology types; historical fixtures remain unchanged.
export const NAVIGATION_REGIONS_TYPE_FIXTURE=`
export function checkRegionGraph(ctx:import('@aigame/sdk').GameContext){
 // @ts-expect-error Explicit selection remains optional.
 ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:1,changes:[]});
 if(ctx.updateNavigationRegions&&ctx.readNavigationRegions){
  const r=ctx.readNavigationRegions();const n:number=r.availableRegions;void n;
  ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:r.revision,changes:[{op:'availability',id:'region:one',available:false},{op:'move_portal',id:'portal:one',position:[1,0,0]}]});
  // @ts-expect-error No arbitrary region creation.
  ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:1,changes:[{op:'add_region',id:'region:x'}]});
  // @ts-expect-error No 2D point or backend handle.
  ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:1,changes:[{op:'move_portal',id:42,position:[1,2]}]});
  // @ts-expect-error Mandatory revision.
  ctx.updateNavigationRegions({version:'navigation-region-update/1',changes:[]});
 }
}
`;
