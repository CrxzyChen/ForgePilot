export const scriptDebugSource=`import {defineSystem} from '@aigame/sdk';
export const debugSystem=defineSystem({onFixedUpdate(ctx){
 let n=1;
 const opaque=new Proxy({}, {get(){throw Error('OBSERVER_SIDE_EFFECT');}});
 const text='hello';
 n++;
 ctx.setState({n,ticks:((ctx.getState()??{}) as {ticks?:number}).ticks??0});
}});
`;
