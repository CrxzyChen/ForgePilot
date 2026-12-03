/** Editable source dependencies, addressed by semantic IDs and revision hashes. */
export type AnimationMeshDependency = {
  resourceId: string;
  partId: string;
  sourcePath: string;
  sourceHash: string;
  vertexCount: number;
};

export type AnimationProjectDependencies = {
  meshes: Array<AnimationMeshDependency & { skinId: string }>;
  nodeMeshes?: Array<AnimationMeshDependency & { meshBindingId: string }>;
  guards: Array<{ path: string; sha256: string }>;
  scope: string;
};

/** A proposal only: applying these operations still requires the ChangeSet path. */
export type AnimationSourcePreview = {
  path: string;
  baseHash: string | null;
  valid: true;
  dependencies: AnimationProjectDependencies | { meshes: []; guards: [] };
  operations: Array<
    | {
        command: 'project.file.write';
        input: { path: string; content: string; baseHash: string };
      }
    | {
        command: 'project.file.create';
        input: { path: string; content: string };
      }
  >;
  scope: string;
};
