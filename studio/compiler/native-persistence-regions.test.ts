import {Ajv2020} from 'ajv/dist/2020.js';
import schema from '../../schemas/native-persistence-regions.schema.json' with {type:'json'};
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compileNativePersistenceRegions as compile} from './native-persistence-regions.ts';
void test('partition admission validates source ownership, dependencies and explicit backend',()=>{
  const source={version:'native-persistence-regions/1',regions:[{id:'region:a',roots:['object:a'],requires:['region:b']},{id:'region:b',roots:['object:b'],requires:['region:a']}]};
  const validate=new Ajv2020({strict:true,allErrors:true}).compile(schema);
  assert(validate(source));assert(!validate({...source,version:'native-persistence-regions/0'}));
  assert(!validate({...source,regions:Array.from({length:257},()=>source.regions[0])}));
  assert.deepEqual(compile(source,'game-project/10',['object:a','object:b'],true),source);
  assert.equal(compile(undefined,'game-project/10',[],false),undefined);
  for(const [v,version,objects,physical] of [
    [source,'game-project/9',['object:a','object:b'],true],
    [source,'game-project/10',['object:a'],true],
    [source,'game-project/10',['object:a','object:b'],false],
    [{...source,regions:[...source.regions,source.regions[0]]},'game-project/10',['object:a','object:b'],true],
    [{...source,regions:[{id:'region:a',roots:['object:a'],requires:['absent:region']}]},'game-project/10',['object:a'],true],
  ] as const) assert.throws(()=>compile(v,version,objects,physical),/Partition persistence/);
});
