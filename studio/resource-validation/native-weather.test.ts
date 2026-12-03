import assert from 'node:assert/strict';
import test from 'node:test';
import {WEATHER_DESCRIPTOR} from '../contracts/native-weather.ts';
import {nativeBuiltinComponents} from '../compiler/native-project-contract.ts';
import {selectedWeather} from './native-weather.ts';
const make=()=>({id:'neutral:weather',type:'render:weather',enabled:true,data:Object.fromEntries(WEATHER_DESCRIPTOR.fields.map(f=>[f.name,f.default])) as Record<string,unknown>});
const owner={id:'neutral:day',type:'render:day-night',enabled:true,data:{}};
await test('weather requires Project10 and a matching active day owner',()=>{
  assert.equal(nativeBuiltinComponents(['render:weather'],'game-project/10').length,1);
  assert.throws(()=>nativeBuiltinComponents(['render:weather'],'game-project/9'));
  assert(selectedWeather({components:[owner,make()]}));
  assert.throws(()=>selectedWeather({components:[make()]}));
  assert.throws(()=>selectedWeather({components:[{...owner,enabled:false},make()]}));
  assert.throws(()=>selectedWeather({components:[owner,make(),{...make(),id:'neutral:second'}]}));
});
await test('weather exact schema, fractional integer fields and disabled malformed settings reject',()=>{
  for(const [key,value] of [['mode','snow'],['version','bad'],['periodTicks',3600.5],['anchorTick',2**53],['startPhase',1],['seed',1.5],['dropCount',4097],['windZ',9],['intensity',NaN],['extra',true]] as const){
    const c=make();c.enabled=false;c.data[key]=value;assert.throws(()=>selectedWeather({components:[owner,c]}),key);
  }
  const c=make();c.enabled=false;assert.equal(selectedWeather({components:[owner,c]}),false);
});
