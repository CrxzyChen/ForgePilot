import {Ajv2020} from 'ajv/dist/2020.js';
import {deferredSchemaValidator} from '../resource-validation/deferred-schema-validator.ts';
import schema from '../../schemas/native-navigation-regional-source.schema.json' with {type:'json'};
import type {NativeCompiledPhysics,NativeNavigationSource} from '../contracts/compiled-project.ts';
import {ProjectError} from '../contracts/project.ts';
const validate=deferredSchemaValidator(()=>new Ajv2020({strict:true,allErrors:true}).compile(schema));
export function compileRegionalNavigation(value:unknown,physics:NativeCompiledPhysics['physics']|undefined,projectVersion:unknown,common:(source:Exclude<NativeNavigationSource,{version:'native-navigation/3'}>,physics:NativeCompiledPhysics['physics']|undefined)=>NativeNavigationSource):NativeNavigationSource{
 if(!validate.validate(value))throw new ProjectError('NATIVE_NAVIGATION_REGIONAL',JSON.stringify(validate.validate.errors));
 if(!['game-project/7','game-project/8','game-project/9','game-project/10'].includes(String(projectVersion))||physics?.world.dimension!=='3d')throw new ProjectError('NATIVE_NAVIGATION_REGIONAL','Explicit supported manifest and 3D Physics required.');
 const source=structuredClone(value) as Extract<NativeNavigationSource,{version:'native-navigation/4'}>;
 source.regions.regions.sort((a,b)=>a.id.localeCompare(b.id));source.regions.portals.sort((a,b)=>a.id.localeCompare(b.id));source.agents.sort((a,b)=>a.id.localeCompare(b.id));
 return common(source,physics);
}
