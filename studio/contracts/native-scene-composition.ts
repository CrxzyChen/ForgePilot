export type NativeSceneComposition = {
  version: 'native-scene-composition/1';
  definitions: string[];
};
export type NativeObjectBehaviors = {
  version: 'native-object-behavior/1';
  bindings: Array<{ system: string; object: string }>;
} | {
  version: 'native-object-behavior/2';
  bindings: Array<{ system: string; object: string; state: string }>;
} | {
  version: 'native-object-behavior/3';
  templates: Array<{ id: string; system: string; prefab: string; object: string; state: string; writable: string[] }>;
};
