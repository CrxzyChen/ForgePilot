import { createDirectionalProject } from './directional-project-fixture.ts';
/** Fresh source, ordinary installed material descriptor and SDK commands. */
export function createMaterialProject(
  parent: string,
  name = 'material-source',
) {
  const fixture = createDirectionalProject(parent, name);
  fixture.scene.objects
    .find((o) => o.id === 'fixture:mesh')!
    .components.find((c) => c.type === 'render:material')!.data.color =
    '#e08040';
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put(
    'scripts/light.ts',
    `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===1)ctx.writeField('fixture:mesh','instance:material','/mode','toon');
 if(ctx.tick===2){ctx.writeField('fixture:mesh','instance:material','/mode','pbr');ctx.writeField('fixture:mesh','instance:material','/metallic',.9);ctx.writeField('fixture:mesh','instance:material','/roughness',.2);}
 if(ctx.tick===3){ctx.writeField('fixture:mesh','instance:material','/metallic',0);ctx.writeField('fixture:mesh','instance:material','/roughness',.9);}
 if(ctx.tick===4)ctx.writeField('fixture:mesh','instance:material','/color','#4080ff');
 if(ctx.tick===5){try{ctx.writeField('fixture:mesh','instance:material','/metallic',2);}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({metalRejected:true});return;}throw e;}throw Error('material range bypass');}
 if(ctx.tick===6){ctx.writeField('fixture:mesh','instance:material','/doubleSided',true);ctx.writeField('fixture:mesh','instance:transform3d','/scale/x',-.4);}
 if(ctx.tick===7)ctx.setComponentEnabled('fixture:mesh','instance:material',false);
 if(ctx.tick===8)ctx.setComponentEnabled('fixture:mesh','instance:material',true);
 if(ctx.tick===9)ctx.writeField('fixture:mesh','instance:material','/texture','');
 if(ctx.tick===10){try{ctx.writeField('fixture:mesh','instance:material','/texture','image:undeclared');}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({...(ctx.getState() as Record<string,boolean>),resourceRejected:true});return;}throw e;}throw Error('resource catalog bypass');}
 }});`,
  );
  return fixture;
}
