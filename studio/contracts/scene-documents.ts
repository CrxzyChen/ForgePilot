export type SceneComponentDocument = {
  id: string;
  type: string;
  enabled: boolean;
  data: Record<string, unknown>;
};

export type SceneObjectDocument = {
  id: string;
  name: string;
  enabled: boolean;
  visible?: boolean;
  locked?: boolean;
  parentId: string | null;
  order: number;
  prefab?: string;
  components: SceneComponentDocument[];
};

export type SceneDocument = {
  schemaVersion: '2.0.0-alpha.1';
  id: string;
  name: string;
  space: '2d' | '3d' | 'ui' | 'mixed';
  objects: SceneObjectDocument[];
};

export type PrefabDocument = {
  schemaVersion: '2.0.0-alpha.1';
  id: string;
  name: string;
  objects: SceneObjectDocument[];
  rootObjectIds: string[];
};
