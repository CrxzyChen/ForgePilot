// N12-08 additive examples; all historical fixtures remain unchanged.
export const NAVIGATION_TYPE_FIXTURE = `
export function checkNavigation(ctx:import('@aigame/sdk').GameContext){
  // @ts-expect-error The 2D capability must be selected.
  ctx.navigate2d({agent:'agent:a',target:[1,2]});
  // @ts-expect-error Selected entry points are read-only.
  ctx.navigate2d = () => {};
  if(ctx.navigate2d){
    ctx.navigate2d({agent:'agent:a',target:[1,2]});
    // @ts-expect-error 2D has no public hidden height.
    ctx.navigate2d({agent:'agent:a',target:[1,0,2]});
    // @ts-expect-error Native handles are not semantic agent IDs.
    ctx.navigate2d({agent:7,target:[1,2]});
  }
  if(ctx.readNavigationAvoidance){const work=ctx.readNavigationAvoidance('agent:a');if(work){const saturated:boolean=work.saturated;void saturated;
    // @ts-expect-error Native query state does not cross the SDK.
    void work.handle;
  }}
  ctx.updateNavigationObstacles2d?.({expectedRevision:1,changes:[{op:'upsert',obstacle:{id:'obstacle:a',min:[0,0],max:[1,1]}}]});
}
`;
