import type {createControllerProjectFixture} from './controller-project-fixture.ts';
/** Proposed compiled input for internal Player construction, never a normal build bypass. */
export function controllerPlayerFixture(f:ReturnType<typeof createControllerProjectFixture>){
  return {schemaVersion:'3.0.0',sdkVersion:'game-sdk/2',kind:'ai-game-studio/player-package',
    project:{id:'fixture:r15-controller-player',name:'Controller Player',version:'1'},scene:f.definition.scene,
    runtime:{tickRate:60,memoryBytes:256*1024*1024,stackBytes:1024*1024,native:{version:'native-player/13',
      program:f.definition.command,resources:f.definition.resources,rendering:f.definition.rendering,
      controller:{version:'native-controller-player/1',catalog:f.definition.controllerResources}}},inputActions:[],audioBuses:[]};
}
