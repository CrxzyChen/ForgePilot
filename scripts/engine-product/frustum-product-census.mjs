/** Diagnostic token-identity count only; never stores matrices or times calls. */
export function createFrustumProductCensus() {
  let enabled=false,frames=0,misses=0,unique=0,repeated=0,overflow=0,maxPairs=0;
  let owners=new WeakMap();
  return {
    begin(owner){if(enabled){owners.set(owner,{pairs:new WeakMap(),count:0});frames++;}},
    miss(owner,projection,model){
      if(!enabled)return;
      let row=owners.get(owner);
      if(!row){row={pairs:new WeakMap(),count:0};owners.set(owner,row);frames++;}
      misses++;
      const models=row.pairs.get(projection);
      if(models?.has(model)){repeated++;return;}
      if(row.count>=8192){overflow++;return;}
      const set=models??new WeakSet();set.add(model);row.pairs.set(projection,set);
      row.count++;unique++;maxPairs=Math.max(maxPairs,row.count);
    },
    finish(owner){owners.delete(owner);},
    start(){if(enabled)throw Error('FRUSTUM_CENSUS_ACTIVE');enabled=true;owners=new WeakMap();frames=misses=unique=repeated=overflow=maxPairs=0;},
    end(){if(!enabled)throw Error('FRUSTUM_CENSUS_INACTIVE');enabled=false;owners=new WeakMap();return{version:'n08-frustum-product-census/1',frames,misses,unique,repeated,overflow,maxPairs,retired:true};},
  };
}
