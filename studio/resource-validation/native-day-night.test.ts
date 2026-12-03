import assert from "node:assert/strict";
import test from "node:test";
import { selectedDayNight } from "./native-day-night.ts";
import { DAY_NIGHT_DESCRIPTOR, NIGHT_LIGHT_DESCRIPTOR } from "../contracts/native-day-night.ts";
import { nativeBuiltinComponents } from "../compiler/native-project-contract.ts";
const component = (schema: typeof DAY_NIGHT_DESCRIPTOR | typeof NIGHT_LIGHT_DESCRIPTOR) => ({
  id: "neutral:settings", type:schema.type, enabled:true,
  data:Object.fromEntries(schema.fields.map(f=>[f.name,f.default])),
});
const owner={id:"neutral:sun",type:"render:directional-light",enabled:true,data:{}};
await test("day/night descriptors require selected Project10 and preserve explicit limits",()=>{
  assert.equal(nativeBuiltinComponents([DAY_NIGHT_DESCRIPTOR.type,NIGHT_LIGHT_DESCRIPTOR.type],"game-project/10").length,2);
  assert.throws(()=>nativeBuiltinComponents([DAY_NIGHT_DESCRIPTOR.type],"game-project/9"));
  assert.deepEqual(selectedDayNight({components:[owner,component(DAY_NIGHT_DESCRIPTOR)]}),{day:true,night:false});
  for(const [key,value] of [["startHour",24],["periodTicks",3600.5],["anchorTick",2**53],["version","native-day-night/2"],["extra",1]] as const){const c=component(DAY_NIGHT_DESCRIPTOR);c.data[key]=value;assert.throws(()=>selectedDayNight({components:[owner,c]}));}
});
await test("owners, disabled malformed settings and competing environment sources reject",()=>{
  const c=component(DAY_NIGHT_DESCRIPTOR);
  assert.throws(()=>selectedDayNight({components:[c]}));
  assert.throws(()=>selectedDayNight({components:[owner,c,{id:"neutral:image",type:"render:environment",enabled:true,data:{}}]}));
  c.enabled=false;c.data.version="wrong";assert.throws(()=>selectedDayNight({components:[owner,c]}));
  assert.throws(()=>selectedDayNight({components:[owner,component(NIGHT_LIGHT_DESCRIPTOR)]}));
  assert.deepEqual(selectedDayNight({components:[{...owner,type:"render:point-light"},component(NIGHT_LIGHT_DESCRIPTOR)]}),{day:false,night:true});
});
