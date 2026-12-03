// Public result contracts captured during P55, then owned and reviewed here.
// Implementation return values must satisfy these DTOs; no runtime imports.
import type { AnimationProjectDependencies, AnimationMeshDependency, AnimationSourcePreview } from './animation-results.ts';
import type { JsonSchemaDocument as AnimationJsonSchema } from './json.ts';
import type { ModelMaterial } from '../material-source.ts';

export interface AnimationCommandResults {
  'animation.blend_tree.sample': AnimationBlendTreeSampleResult;
  'animation.bone_lod.inspect': AnimationBoneLodInspectResult;
  'animation.bone_lod.preview': AnimationBoneLodPreviewResult;
  'animation.bone_lod.read': AnimationBoneLodReadResult;
  'animation.clip.trim_preview': AnimationClipTrimPreviewResult;
  'animation.compress.preview': AnimationCompressPreviewResult;
  'animation.constraints.preview': AnimationConstraintsPreviewResult;
  'animation.constraints.sample': AnimationConstraintsSampleResult;
  'animation.dependencies': AnimationDependenciesResult;
  'animation.events.preview': AnimationEventsPreviewResult;
  'animation.events.query': AnimationEventsQueryResult;
  'animation.keys.preview': AnimationSourcePreview;
  'animation.layer_stack.edit_preview': AnimationLayerStackEditPreviewResult;
  'animation.layer_stack.preview': AnimationLayerStackEditPreviewResult;
  'animation.layer_stack.sample': AnimationLayerStackSampleResult;
  'animation.lod.preview': AnimationLodPreviewResult;
  'animation.lod.read': AnimationLodReadResult;
  'animation.lod.sample': AnimationLodSampleResult;
  'animation.machine.edit_preview': AnimationMachineEditPreviewResult;
  'animation.machine.preview': AnimationMachineEditPreviewResult;
  'animation.machine.sample': AnimationMachineSampleResult;
  'animation.morph.migrate_preview': AnimationMorphMigratePreviewResult;
  'animation.morph.preview': AnimationMorphPreviewResult;
  'animation.morph.retarget.preview': AnimationMorphRetargetPreviewResult;
  'animation.morph.retarget.sample': AnimationMorphRetargetSampleResult;
  'animation.morph.sample': AnimationMorphSampleResult;
  'animation.preview': AnimationPreviewResult;
  'animation.query': AnimationQueryResult;
  'animation.retarget.preview': AnimationRetargetPreviewResult;
  'animation.retarget.sample': AnimationRetargetSampleResult;
  'animation.root_motion.query': AnimationRootMotionQueryResult;
  'animation.sample': AnimationSampleResult;
  'animation.sample_batch': AnimationSampleBatchResult;
  'animation.skeleton.edit_preview': AnimationSkeletonEditPreviewResult;
  'animation.skeleton.references': AnimationSkeletonReferencesResult;
  'animation.sockets.preview': AnimationSocketsPreviewResult;
  'animation.sockets.sample': AnimationSocketsSampleResult;
  'animation.validate': AnimationValidateResult | AnimationValidateResult2;
  'animation.weights.auto_preview': AnimationWeightsAutoPreviewResult;
  'animation.weights.brush_preview': AnimationWeightsBrushPreviewResult;
  'animation.weights.edit_preview': AnimationWeightsEditPreviewResult;
  'animation.weights.mirror_pairs': AnimationWeightsMirrorPairsResult;
  'animation.import.inspect': AnimationImportInspectResult;
  'animation.import.query': AnimationImportQueryResult;
  'animation.import.preview_reimport': AnimationImportPreviewReimportResult;
  'animation.describe': {
    schema: AnimationJsonSchema;
    sourceSchemas: Record<string, AnimationJsonSchema>;
    capability: {
      contractVersion: string;
      sourceVersions: Array<string>;
      status: string;
      capabilityRevision: string;
      eventDispatchPolicy: {
        interval: string;
        phase: string;
        stateMachine: string;
        activation: string;
        layers: string;
      };
      discoveryTool: string;
      supported: Array<string>;
      unavailable: Array<string>;
      limitations: Array<string>;
      writeWorkflow: Array<string>;
    };
    instanceSchema: AnimationJsonSchema;
    machineSchema: AnimationJsonSchema;
    machineStateSchema: AnimationJsonSchema;
    blendTreeSchema: AnimationJsonSchema;
    layerStackSchema: AnimationJsonSchema;
    socketSchema: AnimationJsonSchema;
    retargetSchema: AnimationJsonSchema;
    morphSchema: AnimationJsonSchema;
    morphRetargetSchema: AnimationJsonSchema;
    eventSchema: AnimationJsonSchema;
    eventPayloadSchema: AnimationJsonSchema;
    commands: Record<string, AnimationJsonSchema>;
    invocation: {
      readTools: Array<string>;
      proposalTools: Array<string>;
      changeSetOperations: Array<string>;
      note: string;
    };
    limits: {
      workspaceReadBytes: number;
      bytes: number;
      totalKeys: 1000000;
      totalVertices: 1000000;
      totalBones: 16384;
      normalizedTolerance: 0.00001;
    };
    scope: string;
  };
}

type AnimationBlendTreeSampleResult = {
  sourceHash: string;
  treeHash: string;
  simulationTick: number;
  poses: Array<{
    id: string;
    kind: 'bone' | 'node';
    pose: AnimationPose;
  }>;
  palettes: Array<{
    skinId: string;
    bones: Array<{
      boneId: string;
      matrix: AnimationMatrix;
    }>;
  }>;
  scope: string;
};

type AnimationPose = {
  translation: AnimationVector3;
  rotation: AnimationQuaternion;
  scale: AnimationVector3;
};

type AnimationVector3 = [number, number, number];

type AnimationQuaternion = [number, number, number, number];

type AnimationMatrix = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

type AnimationBoneLodInspectResult = {
  scope: string;
  derivedSource?: undefined | AnimationSource;
  accepted: boolean;
  maxPositionError: number;
  maxMeasuredError: number;
  reduction: {
    skeletonId: string;
    retainedBoneIds: Array<string>;
    removedBoneIds: Array<string>;
    removedTrackIds: Array<string>;
    remap: {
      [key: string]: string;
    };
    beforeBindings: number;
    afterBindings: number;
    beforeInfluences: number;
    afterInfluences: number;
  };
  reports: Array<{
    skinId: string;
    restError: number;
    clips: Array<{
      maxError: number;
      rmsError: number;
      worstVertexId: null | string;
      worstTick: null | number;
      vertexSamples: number;
      ticks: Array<number>;
      scope: string;
      clipId: string;
    }>;
  }>;
  guards: Array<{
    path: string;
    sha256: string;
  }>;
};

type AnimationSource = {
  schemaVersion: '1.0.0' | '1.1.0' | '1.2.0' | '1.3.0';
  animationId: string;
  ticksPerSecond: number;
  nodes: Array<AnimationNode>;
  skeletons: Array<AnimationSkeleton>;
  skins: Array<AnimationSkin>;
  meshes?: undefined | Array<AnimationMeshBinding>;
  clips: Array<AnimationClip>;
};

type AnimationNode = {
  id: string;
  parentId: null | string;
  pose: AnimationPose;
};

type AnimationSkeleton = {
  id: string;
  bones: Array<AnimationNode>;
};

type AnimationSkin = {
  bindingMode?: undefined | 'rest-pose' | 'mesh-to-joint';
  id: string;
  skeletonId: string;
  meshResourceId: string;
  meshPartId: string;
  bindMatrix: AnimationMatrix;
  bindings: Array<{
    boneId: string;
    inverseBindMatrix: AnimationMatrix;
  }>;
  vertices: Array<{
    vertexId: string;
    influences: Array<{
      boneId: string;
      weight: number;
    }>;
  }>;
};

type AnimationMeshBinding = {
  id: string;
  nodeId: string;
  meshResourceId: string;
  meshPartId: string;
  bindMatrix: AnimationMatrix;
  vertexIds: Array<string>;
};

type AnimationClip = {
  id: string;
  durationTicks: number;
  tracks: Array<AnimationTrack>;
};

type AnimationTrack = {
  id: string;
  target: {
    kind: 'bone' | 'node';
    id: string;
  };
  path: 'translation' | 'rotation' | 'scale';
  interpolation: 'STEP' | 'LINEAR' | 'CUBICSPLINE';
  keys: Array<AnimationKey>;
};

type AnimationKey = {
  id: string;
  tick: number;
  value: AnimationVector3 | AnimationQuaternion;
  inTangent?: undefined | AnimationVector3 | AnimationQuaternion;
  outTangent?: undefined | AnimationVector3 | AnimationQuaternion;
};

type AnimationBoneLodPreviewResult = {
  path: string;
  prior: null | string;
  content: string;
  guards: Array<{
    path: string;
    source: string;
    hash: string;
  }>;
  report: {
    scope: string;
    derivedSource?: undefined | AnimationSource;
    accepted: boolean;
    maxPositionError: number;
    maxMeasuredError: number;
    reduction: {
      skeletonId: string;
      retainedBoneIds: Array<string>;
      removedBoneIds: Array<string>;
      removedTrackIds: Array<string>;
      remap: {
        [key: string]: string;
      };
      beforeBindings: number;
      afterBindings: number;
      beforeInfluences: number;
      afterInfluences: number;
    };
    reports: Array<{
      skinId: string;
      restError: number;
      clips: Array<{
        maxError: number;
        rmsError: number;
        worstVertexId: null | string;
        worstTick: null | number;
        vertexSamples: number;
        ticks: Array<number>;
        scope: string;
        clipId: string;
      }>;
    }>;
    guards: Array<{
      path: string;
      sha256: string;
    }>;
  };
  operations: Array<{
    command: string;
    input: {
      resourcePath: string;
      expectedResourceHash: null | string;
      id: string;
      inspection: {
        path: string;
        expectedSourceHash: string;
        skeletonId: string;
        keepBoneIds: Array<string>;
        maxPositionError: number;
        sampleStepTicks: number;
      };
    };
  }>;
  scope: string;
};

type AnimationBoneLodReadResult = {
  path: string;
  hash: string;
  resource: {
    schemaVersion: '1.0.0';
    id: string;
    inspection: {
      path: string;
      expectedSourceHash: string;
      skeletonId: string;
      keepBoneIds: Array<string>;
      maxPositionError: number;
      sampleStepTicks: number;
    };
    guards: Array<{
      path: string;
      sha256: string;
    }>;
  };
  report: {
    scope: string;
    derivedSource?: undefined | AnimationSource;
    accepted: boolean;
    maxPositionError: number;
    maxMeasuredError: number;
    reduction: {
      skeletonId: string;
      retainedBoneIds: Array<string>;
      removedBoneIds: Array<string>;
      removedTrackIds: Array<string>;
      remap: {
        [key: string]: string;
      };
      beforeBindings: number;
      afterBindings: number;
      beforeInfluences: number;
      afterInfluences: number;
    };
    reports: Array<{
      skinId: string;
      restError: number;
      clips: Array<{
        maxError: number;
        rmsError: number;
        worstVertexId: null | string;
        worstTick: null | number;
        vertexSamples: number;
        ticks: Array<number>;
        scope: string;
        clipId: string;
      }>;
    }>;
    guards: Array<{
      path: string;
      sha256: string;
    }>;
  };
};

type AnimationClipTrimPreviewResult = {
  trim: {
    startTick: number;
    endTick: number;
    rotationToleranceRadians: number;
    reports: Array<{
      trackId: string;
      interpolation: string;
      outputKeys: number;
      maxMeasuredAngularError: number;
    }>;
    samples: number;
    scope: string;
  };
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationCompressPreviewResult = {
  compressionReport: {
    schemaVersion: string;
    algorithm: string;
    options: {
      translationError: number;
      rotationErrorRadians: number;
      scaleError: number;
      sampleStepTicks: number;
    };
    inputBytes: number;
    outputBytes: number;
    workUnits: number;
    tracks: Array<{
      guarantee: string;
      continuousErrorUpperBound?: undefined | number;
      clipId: string;
      trackId: string;
      path: 'translation' | 'rotation' | 'scale';
      inputKeys: number;
      outputKeys: number;
      removedKeyIds: Array<string>;
      maxError: number;
      worstTick: number;
      tolerance: number;
      sampleCount: number;
    }>;
    limitations: Array<string>;
  };
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationConstraintsPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  operations: Array<{
    command: string;
    input: {
      path: string;
      expectedSourceHash: string;
      constraintPath: string;
      expectedConstraintHash: null | string;
      constraints: AnimationConstraintSet;
    };
  }>;
  scope: string;
};

type AnimationConstraintSet = {
  schemaVersion: '1.0.0';
  id: string;
  animationId: string;
  constraints: Array<AnimationConstraint>;
};

type AnimationConstraint = TwoBoneIkConstraint & {
  id: string;
  kind: 'two-bone-ik';
  skeletonId: string;
  enabled: boolean;
};

type TwoBoneIkConstraint = {
  rootBoneId: string;
  jointBoneId: string;
  tipBoneId: string;
  target: AnimationVector3;
  pole: AnimationVector3;
  minBend: number;
  maxBend: number;
  weight: number;
};

type AnimationConstraintsSampleResult = {
  sourceHash: string;
  constraintHash: string;
  simulationTick: number;
  sample: {
    poses: Array<{
      pose: AnimationPose;
      id: string;
      kind: 'bone' | 'node';
    }>;
    clipId: string;
    sourceTick: number;
  };
  reports: Array<{
    id: string;
    residual: number;
    actualTip: [number, number, number];
    clamped: boolean;
    planeFallback: boolean;
  }>;
  scope: string;
};

type AnimationDependenciesResult = {
  meshes: Array<
    AnimationMeshDependency & {
      skinId: string;
    }
  >;
  nodeMeshes?:
    | undefined
    | Array<
        AnimationMeshDependency & {
          meshBindingId: string;
        }
      >;
  guards: Array<{
    path: string;
    sha256: string;
  }>;
  scope: string;
  path: string;
  sourceHash: string;
};

type AnimationEventsPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  operations: Array<{
    command: string;
    input: {
      path: string;
      expectedSourceHash: string;
      eventPath: string;
      expectedEventHash: null | string;
      events: AnimationEventSet;
    };
  }>;
  scope: string;
};

type AnimationEventSet = {
  schemaVersion: '1.0.0';
  id: string;
  markers: Array<AnimationEventMarker>;
};

type AnimationEventMarker = {
  id: string;
  clipId: string;
  tick: number;
  payload: {
    [key: string]: null | string | number | false | true;
  };
};

type AnimationEventsQueryResult = {
  sourceHash: string;
  eventHash: string;
  eventSetId: string;
  fromTick: number;
  toTick: number;
  events: Array<AnimationEventOccurrence>;
  scope: string;
};

type AnimationEventOccurrence = {
  eventId: string;
  instanceId: string;
  clipId: string;
  cycle: number;
  clipTick: number;
  simulationTick: number;
  payload: {
    [key: string]: null | string | number | false | true;
  };
};

type AnimationLayerStackEditPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  operations: Array<{
    command: string;
    input: {
      path: string;
      expectedSourceHash: string;
      stackPath: string;
      expectedStackHash: null | string;
      stack: AnimationLayerStack;
    };
  }>;
  scope: string;
};

type AnimationLayerStack = {
  schemaVersion: '1.0.0';
  id: string;
  baseTreeId: string;
  trees: Array<AnimationBlendTree>;
  layers: Array<
    | ({
        id: string;
        treeId: string;
        weight:
          | number
          | {
              parameterId: string;
            };
        mask: AnimationPoseMask;
      } & {
        mode: 'override';
      })
    | ({
        id: string;
        treeId: string;
        weight:
          | number
          | {
              parameterId: string;
            };
        mask: AnimationPoseMask;
      } & {
        mode: 'additive';
        referenceTreeId: null | string;
      })
  >;
};

type AnimationBlendTree = {
  schemaVersion: '1.0.0';
  id: string;
  rootId: string;
  nodes: Array<
    | {
        id: string;
        kind: 'clip';
        playback: AnimationInstance;
      }
    | {
        id: string;
        kind: 'blend1d';
        parameterId: string;
        children: Array<{
          threshold: number;
          nodeId: string;
        }>;
      }
  >;
};

type AnimationInstance = {
  schemaVersion: '1.0.0';
  instanceId: string;
  animationId: string;
  clipId: string;
  simulationTicksPerSecond: number;
  anchorTick: number;
  positionTick: number;
  speed: {
    numerator: number;
    denominator: number;
  };
  playing: boolean;
  loop: boolean;
};

type AnimationPoseMask = null | Array<{
  id: string;
  kind: 'bone' | 'node';
  weight: number;
}>;

type AnimationLayerStackSampleResult = {
  scope: string;
  poses: Array<{
    id: string;
    kind: 'bone' | 'node';
    pose: AnimationPose;
  }>;
  palettes: Array<{
    skinId: string;
    bones: Array<{
      boneId: string;
      matrix: AnimationMatrix;
    }>;
  }>;
  sourceHash: string;
  stackHash: string;
  simulationTick: number;
};

type AnimationLodPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  guards: Array<{
    path: string;
    source: string;
    hash: string;
  }>;
  operations: Array<{
    command: string;
    input: {
      path: string;
      expectedSourceHash: string;
      lodPath: string;
      expectedLodHash: null | string;
      policy: AnimationLodPolicy;
    };
  }>;
  scope: string;
};

type AnimationLodPolicy = {
  schemaVersion: '1.0.0';
  id: string;
  levels: Array<{
    id: string;
    minimumDistance: number;
    sampleEveryTicks: number;
  }>;
};

type AnimationLodReadResult = {
  path: string;
  hash: string;
  policy: AnimationLodPolicy;
};

type AnimationLodSampleResult = {
  exactSourceTick: number;
  sample: AnimationSample;
  errorReport: {
    translation: {
      error: number;
      targetId: null | string;
    };
    rotationRadians: {
      error: number;
      targetId: null | string;
    };
    scale: {
      error: number;
      targetId: null | string;
    };
    worldOrigin: {
      error: number;
      targetId: null | string;
    };
  };
  scope: string;
  policyId: string;
  level: {
    id: string;
    minimumDistance: number;
    sampleEveryTicks: number;
  };
  simulationTick: number;
  sampledSimulationTick: number;
  heldTicks: number;
  path: string;
  sourceHash: string;
};

type AnimationSample = {
  clipId: string;
  sourceTick: number;
  poses: Array<{
    id: string;
    kind: 'bone' | 'node';
    pose: AnimationPose;
  }>;
};

type AnimationMachineEditPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  operations: Array<{
    command: string;
    input: {
      path: string;
      expectedSourceHash: string;
      machinePath: string;
      expectedMachineHash: null | string;
      machine: AnimationMachine;
    };
  }>;
  scope: string;
};

type AnimationMachine = {
  schemaVersion: '1.0.0';
  id: string;
  entryStateId: string;
  parameters: Array<{
    id: string;
    default: number | false | true;
  }>;
  states: Array<{
    id: string;
    clipId: string;
    loop: boolean;
  }>;
  transitions: Array<{
    id: string;
    from: string;
    to: string;
    priority: number;
    durationTicks: number;
    conditions: Array<{
      parameterId: string;
      operator: 'eq' | 'gt' | 'lt';
      value: number | false | true;
    }>;
  }>;
};

type AnimationMachineSampleResult = {
  checkpoint: {
    sourceHash: string;
    machineHash: string;
    state: AnimationMachineState;
  };
  poses: Array<{
    id: string;
    kind: 'bone' | 'node';
    pose: AnimationPose;
  }>;
  palettes: Array<{
    skinId: string;
    bones: Array<{
      boneId: string;
      matrix: AnimationMatrix;
    }>;
  }>;
  scope: string;
};

type AnimationMachineState = {
  schemaVersion: '1.0.0';
  machineId: string;
  instanceId: string;
  tick: number;
  stateId: string;
  parameters: {
    [key: string]: number | false | true;
  };
  playback: AnimationInstance;
  transition: null | {
    id: string;
    blend: AnimationCrossfade;
  };
};

type AnimationCrossfade = {
  schemaVersion: '1.0.0';
  from: AnimationInstance;
  to: AnimationInstance;
  startTick: number;
  durationTicks: number;
};

type AnimationMorphMigratePreviewResult = {
  valid: boolean;
  path: string;
  removedTargetIds: Array<string>;
  targetMap: {
    [key: string]: null | string;
  };
  referenceRevision: string;
  references: Array<{
    path: string;
    pointer: string;
    id: string;
  }>;
  files: Array<{
    path: string;
    prior: null | string;
    content: string;
  }>;
  operations: Array<{
    command: string;
    input: {
      targetMap: {
        [key: string]: null | string;
      };
      expectedReferenceRevision: string;
    };
  }>;
  scope: string;
};

type AnimationMorphPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  guards: Array<{
    path: string;
    source: string;
    hash: string;
  }>;
  operations: Array<{
    command: string;
    input: {
      sourcePath: string;
      modelPath: string;
      morphPath: string;
      skinId?: undefined | string;
      meshBindingId?: undefined | string;
      expectedSourceHash: string;
      expectedModelHash: string;
      expectedMorphHash: null | string;
      morph?: undefined | AnimationMorphSet;
      state?: undefined | AnimationInstance;
      simulationTick?: undefined | number;
    };
  }>;
  scope: string;
};

type AnimationMorphSet = {
  schemaVersion: '1.0.0';
  id: string;
  animationId: string;
  meshResourceId: string;
  meshPartId: string;
  meshSourceHash: string;
  targets: Array<{
    id: string;
    name: string;
    defaultWeight: number;
    deltas: Array<{
      vertexId: string;
      position: AnimationVector3;
      normal?: undefined | AnimationVector3;
      tangent?: undefined | AnimationVector3;
    }>;
  }>;
  tracks: Array<{
    id: string;
    clipId: string;
    targetId: string;
    interpolation: 'STEP' | 'LINEAR' | 'CUBICSPLINE';
    keys: Array<{
      id: string;
      tick: number;
      value: number;
      inTangent?: undefined | number;
      outTangent?: undefined | number;
    }>;
  }>;
};

type AnimationMorphRetargetPreviewResult = {
  path: string;
  prior: null | string;
  baseHash: null | string;
  content: string;
  valid: boolean;
  guards: Array<{
    path: string;
    source: string;
    hash: string;
  }>;
  operations: Array<{
    command: string;
    input: {
      source: {
        sourcePath: string;
        modelPath: string;
        morphPath: string;
        skinId: string;
        expectedSourceHash: string;
        expectedModelHash: string;
        expectedMorphHash: string;
      };
      target: {
        sourcePath: string;
        modelPath: string;
        morphPath: string;
        skinId: string;
        expectedSourceHash: string;
        expectedModelHash: string;
        expectedMorphHash: string;
      };
      profilePath: string;
      expectedProfileHash: null | string;
      profile?: undefined | AnimationMorphRetargetProfile;
      state?: undefined | AnimationInstance;
      simulationTick?: undefined | number;
    };
  }>;
  scope: string;
};

type AnimationMorphRetargetProfile = {
  schemaVersion: '1.0.0';
  id: string;
  sourceMorphId: string;
  targetMorphId: string;
  mapping: Array<{
    sourceTargetId: string;
    targetTargetId: string;
    scale: number;
    bias: number;
  }>;
};

type AnimationMorphRetargetSampleResult = {
  sourceTick: number;
  sourceWeights: {
    [key: string]: number;
  };
  weights: {
    [key: string]: number;
  };
  scope: string;
};

type AnimationMorphSampleResult = {
  vertices: Array<MorphVertex>;
  scope: string;
  sourceTick: number;
  weights: {
    [key: string]: number;
  };
  sourceHash: string;
  modelHash: string;
  morphHash: string;
  simulationTick: undefined | number;
};

type MorphVertex = {
  id: string;
  position: AnimationVector3;
  normal?: undefined | AnimationVector3;
  tangent?: undefined | [number, number, number, number];
};

type AnimationPreviewResult = {
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationQueryResult = {
  source: AnimationSource;
  path: string;
  sourceHash: string;
};

type AnimationRetargetPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  operations: Array<{
    command: string;
    input: {
      sourcePath: string;
      targetPath: string;
      profilePath: string;
      expectedSourceHash: string;
      expectedTargetHash: string;
      expectedProfileHash: null | string;
      profile: AnimationRetargetProfile;
    };
  }>;
  scope: string;
};

type AnimationRetargetProfile = {
  schemaVersion: '1.0.0';
  id: string;
  sourceAnimationId: string;
  targetAnimationId: string;
  sourceSkeletonId: string;
  targetSkeletonId: string;
  mapping: Array<AnimationRetargetMapping>;
};

type AnimationRetargetMapping = {
  sourceBoneId: string;
  targetBoneId: string;
  translationScale: number;
};

type AnimationRetargetSampleResult = {
  sourceHash: string;
  targetHash: string;
  profileHash: string;
  simulationTick: number;
  sample: {
    profileId: string;
    sourceClipId: string;
    sourceTick: number;
    targetSkeletonId: string;
    mapped: number;
    unmappedTargetBones: Array<string>;
    poses: Array<{
      id: string;
      kind: 'bone';
      pose: AnimationPose;
    }>;
  };
  scope: string;
};

type AnimationRootMotionQueryResult = {
  sourceHash: string;
  target: AnimationRootMotionTarget;
  fromTick: number;
  toTick: number;
  delta: AnimationRootMotionDelta;
  scope: string;
};

type AnimationRootMotionTarget = {
  kind: 'bone' | 'node';
  id: string;
};

type AnimationRootMotionDelta = {
  translation: AnimationVector3;
  rotation: AnimationQuaternion;
};

type AnimationSampleResult = {
  sample: AnimationSample;
  nodeMatrices: Array<{
    id: string;
    matrix: AnimationMatrix;
  }>;
  skeletons: Array<{
    id: string;
    bones: Array<{
      id: string;
      matrix: AnimationMatrix;
    }>;
  }>;
  skins: Array<{
    id: string;
    bones: Array<{
      id: string;
      matrix: AnimationMatrix;
    }>;
  }>;
  path: string;
  sourceHash: string;
};

type AnimationSampleBatchResult = {
  samples: Array<{
    clipId: string;
    sourceTick: number;
    poses: Array<{
      id: string;
      kind: 'bone' | 'node';
      pose: AnimationPose;
    }>;
    instanceId: string;
  }>;
  stats: {
    instances: number;
    uniqueSamples: number;
    reusedSamples: number;
    poseEntries: number;
  };
  scope: string;
  path: string;
  sourceHash: string;
};

type AnimationSkeletonEditPreviewResult = {
  removedIds: Array<string>;
  removedReferences: null | {
    documents: Array<{
      path: string;
      sha256: string;
    }>;
    references: Array<{
      path: string;
      pointer: string;
      id: string;
    }>;
    diagnostics: Array<{
      path: string;
      message: string;
    }>;
    complete: boolean;
    revision: string;
    scope: string;
  };
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationSkeletonReferencesResult = {
  documents: Array<{
    path: string;
    sha256: string;
  }>;
  references: Array<{
    path: string;
    pointer: string;
    id: string;
  }>;
  diagnostics: Array<{
    path: string;
    message: string;
  }>;
  complete: boolean;
  revision: string;
  scope: string;
  ids: Array<string>;
  path: string;
  sourceHash: string;
};

type AnimationSocketsPreviewResult = {
  path: string;
  baseHash: null | string;
  prior: null | string;
  content: string;
  valid: boolean;
  operations: Array<{
    command: string;
    input: {
      path: string;
      expectedSourceHash: string;
      socketPath: string;
      expectedSocketHash: null | string;
      sockets: AnimationSocketSet;
    };
  }>;
  scope: string;
};

type AnimationSocketSet = {
  schemaVersion: '1.0.0';
  id: string;
  sockets: Array<AnimationSocket>;
};

type AnimationSocket = {
  id: string;
  skeletonId: string;
  boneId: string;
  offset: AnimationMatrix;
};

type AnimationSocketsSampleResult = {
  sourceHash: string;
  socketHash: string;
  stackHash: null | string;
  machineHash: null | string;
  simulationTick: number;
  socketSetId: string;
  sockets: Array<{
    id: string;
    matrix: AnimationMatrix;
  }>;
  space: string;
  scope: string;
};

type AnimationValidateResult = {
  path: string;
  sourceHash: string;
  valid: boolean;
  diagnostics: Array<AnimationDiagnostic>;
};

type AnimationDiagnostic = {
  code: string;
  path: string;
  message: string;
};

type AnimationValidateResult2 = {
  valid: boolean;
  diagnostics: Array<never>;
  scope: string;
  path: string;
  sourceHash: string;
};

type AnimationWeightsAutoPreviewResult = {
  weightReports: Array<{
    vertexId: string;
    nearestDistance: number;
    removedWeightFraction: number;
  }>;
  method: string;
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationWeightsBrushPreviewResult = {
  weightReports: Array<{
    vertexId: string;
    requestedWeight: number;
    resultingWeight: number;
    removedWeightFraction: number;
  }>;
  brushScope: string;
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationWeightsEditPreviewResult = {
  weightReports: Array<{
    vertexId: string;
    removedBoneIds: Array<string>;
    removedWeightFraction: number;
  }>;
  path: string;
  baseHash: null | string;
  valid: true;
  dependencies:
    | AnimationProjectDependencies
    | {
        meshes: [];
        guards: [];
      };
  operations: Array<
    | {
        command: 'project.file.write';
        input: {
          path: string;
          content: string;
          baseHash: string;
        };
      }
    | {
        command: 'project.file.create';
        input: {
          path: string;
          content: string;
        };
      }
  >;
  scope: string;
};

type AnimationWeightsMirrorPairsResult = {
  vertexMap: Array<{
    fromVertexId: string;
    toVertexId: string;
  }>;
  unmatched: Array<string>;
  ambiguous: Array<{
    vertexId: string;
    candidates: Array<string>;
  }>;
  complete: boolean;
  scope: string;
  skinId: string;
  plane: {
    axis: 'x' | 'y' | 'z';
    offset: number;
    tolerance: number;
    direction: 'positive-to-negative' | 'negative-to-positive';
  };
  dependencies: AnimationProjectDependencies;
  path: string;
  sourceHash: string;
};

type AnimationImportInspectResult = {
  surface?: import('../model-surface.ts').ModelSurfaceReport;
  status: 'prepared';
  modelPath: string;
  animationPath: string;
  morphResources: Array<
    | {
        meshResourceId: string;
        meshPartId: string;
        skinId: string;
        id: string;
        path: string;
        sha256: string;
      }
    | {
        meshResourceId: string;
        meshPartId: string;
        meshBindingId: string;
        id: string;
        path: string;
        sha256: string;
      }
  >;
  resourceId: string;
  descriptorPath: string;
  descriptorHash: string;
  dependencies: AnimationProjectDependencies;
  geometryArtifact: string;
  runtimeAnimation: boolean;
  operations: Array<{
    command: string;
    input: {
      expectedSourceHash: string;
    };
  }>;
};

type AnimationImportQueryResult = {
  descriptorPath: string;
  descriptorHash: string;
  descriptor:
    | {
        source: {
          path: string;
          sha256: string;
          bytes: number;
        };
        dependencies: Array<{
          path: string;
          sha256: string;
          bytes: number;
          sourcePath: string;
        }>;
        mapping: {
          path: string;
          sha256: string;
          bytes: number;
        };
        animation: {
          path: string;
          sha256: string;
          bytes: number;
        };
        snapshotHash: string;
        parts: ReadonlyArray<AnimationGlbPartMapping>;
        schemaVersion: string;
        kind: string;
        importId: string;
        animationId: string;
        ticksPerSecond: number;
        missingNormals: 'reject' | 'generate-flat';
      }
    | {
        source: {
          path: string;
          sha256: string;
          bytes: number;
        };
        dependencies: Array<{
          path: string;
          sha256: string;
          bytes: number;
          sourcePath: string;
        }>;
        mapping: {
          path: string;
          sha256: string;
          bytes: number;
        };
        animation: {
          path: string;
          sha256: string;
          bytes: number;
        };
        snapshotHash: string;
        meshResourceId: undefined | string;
        schemaVersion: string;
        kind: string;
        importId: string;
        animationId: string;
        ticksPerSecond: number;
        missingNormals: 'reject' | 'generate-flat';
      };
  mapping: null | AnimationIdentityMapping;
  source: AnimationSource;
  conversions: Array<string>;
  scope: string;
};

type AnimationGlbPartMapping =
  | ({
      nodeIndex: number;
      primitiveIndex: number;
      meshResourceId: string;
      meshPartId: string;
      vertexIds: ReadonlyArray<string>;
      morphTargets?:
        | undefined
        | ReadonlyArray<{
            id: string;
            name: string;
          }>;
    } & {
      skinId: string;
      meshBindingId?: undefined;
    })
  | ({
      nodeIndex: number;
      primitiveIndex: number;
      meshResourceId: string;
      meshPartId: string;
      vertexIds: ReadonlyArray<string>;
      morphTargets?:
        | undefined
        | ReadonlyArray<{
            id: string;
            name: string;
          }>;
    } & {
      meshBindingId: string;
      skinId?: undefined;
    });

type AnimationIdentityMapping = {
  schemaVersion: '1.0.0';
  importId: string;
  sourceHash: string;
  entries: Array<
    AnimationIdentityCandidate & {
      id: string;
    }
  >;
};

type AnimationIdentityCandidate = {
  kind:
    | 'node'
    | 'clip'
    | 'morph-target'
    | 'skeleton'
    | 'skin'
    | 'mesh-binding'
    | 'vertex'
    | 'part'
    | 'material';
  sourceKey: string;
  fingerprint: string;
};

type AnimationImportPreviewReimportResult = {
  status: string;
  descriptorPath: string;
  expectedDescriptorHash: string;
  sourceHash: string;
  identity: {
    mapping: null | AnimationIdentityMapping;
    conflicts: Array<{
      sourceKey: string;
      reason: string;
      previousIds: Array<string>;
    }>;
    removedIds: Array<string>;
  };
  retainedIds: Array<string>;
  changedIds: Array<string>;
  addedIds: Array<string>;
  source: null | AnimationSource;
  liveSource: {
    path: string;
    hash: string;
  };
  liveMerge:
    | null
    | {
        source: AnimationSource;
        conflicts: Array<{
          path: string;
          reason: string;
        }>;
        diagnostics: Array<never>;
      }
    | {
        source: null;
        conflicts: Array<{
          path: string;
          reason: string;
        }>;
        diagnostics: Array<AnimationDiagnostic>;
      };
  liveModel: {
    path: string;
    hash: string;
  };
  modelMerge:
    | null
    | {
        model: ModelRecipe;
        conflicts: Array<{
          path: string;
          reason: string;
        }>;
        diagnostics: Array<never>;
      }
    | {
        model: null;
        conflicts: Array<{
          path: string;
          reason: string;
        }>;
        diagnostics: Array<{
          message: string;
        }>;
      };
  morphMerge: null | {
    resources: null | {
      [key: string]: AnimationMorphSet;
    };
    live: Array<{
      path: string;
      hash: null | string;
    }>;
    conflicts: Array<{
      path: string;
      reason: string;
    }>;
    removedPaths: Array<string>;
  };
  removedReferences: null | {
    documents: Array<{
      path: string;
      sha256: string;
    }>;
    references: Array<{
      path: string;
      pointer: string;
      id: string;
    }>;
    diagnostics: Array<{
      path: string;
      message: string;
    }>;
    complete: boolean;
    revision: string;
    scope: string;
  };
  modelLimitations: Array<string>;
  conversions: Array<string>;
  canApply: boolean;
  commitCommand: string;
  commitGuards: {
    expectedLiveSourceHash: string;
    expectedLiveModelHash: string;
    expectedManifestHash: string;
    expectedMorphHashes?:
      | undefined
      | {
          [key: string]: null | string;
        };
  };
  scope: string;
};

type ModelRecipe = {
  schemaVersion: '1.0.0' | '1.1.0' | '1.2.0';
  generatorVersion: 'forgepilot-static-1' | 'forgepilot-static-2' | 'forgepilot-static-3';
  modelId: string;
  name: string;
  units: 'meters';
  origin?:
    | undefined
    | {
        kind: 'independent-copy';
        modelId: string;
        path: string;
        sourceHash: string;
      };
  coordinateSystem: 'right-handed-y-up';
  parameters: Array<{
    id: string;
    value: Scalar;
  }>;
  parts: Array<ModelPart>;
  materials: Array<ModelMaterial>;
};

type Scalar =
  | number
  | {
      parameter: string;
    }
  | {
      op: 'add' | 'subtract' | 'multiply' | 'divide';
      left: Scalar;
      right: Scalar;
    };

type ModelPart = {
  id: string;
  name: string;
  parentId: null | string;
  materialId: string;
  geometry: Geometry;
  transform: {
    translation: Scalar3;
    rotation: [number, number, number, number];
    scale: Scalar3;
  };
  array?:
    | undefined
    | {
        instanceIds: Array<string>;
        step: Scalar3;
      };
};

type Geometry =
  | SweepGeometry
  | LoftGeometry
  | {
      kind: 'box';
      size: Scalar3;
    }
  | {
      kind: 'plane';
      size: [Scalar, Scalar];
    }
  | {
      kind: 'sphere';
      radius: Scalar;
      segments: number;
      rings: number;
      shading?: undefined | 'flat' | 'smooth';
    }
  | {
      kind: 'cylinder';
      radius: Scalar;
      height: Scalar;
      segments: number;
    }
  | {
      kind: 'extrusion';
      outline: Array<[number, number]>;
      depth: Scalar;
    }
  | {
      kind: 'controlMesh';
      mesh: ControlMesh;
      shading?: undefined | 'flat' | 'smooth';
      subdivision?: undefined | number;
      creaseEdges?: undefined | Array<string>;
      uv?: undefined | ControlUv;
      frames?: undefined | ControlFrames;
    };

type SweepGeometry = {
  kind: 'sweep';
  path: Array<{
    id: string;
    position: Vector3;
    scale: [number, number];
    roll: number;
  }>;
  profile: Array<{
    id: string;
    position: [number, number];
  }>;
  up: Vector3;
  interpolation: 'linear' | 'catmull-rom';
  steps: number;
  caps: boolean;
  thickness?: undefined | number;
  uvMapping?:
    | undefined
    | {
        seamPointId: string;
        scale: [number, number];
        offset: [number, number];
      };
};

type Vector3 = [number, number, number];

type LoftGeometry = {
  kind: 'loft';
  sections: Array<{
    id: string;
    points: Array<{
      id: string;
      position: Vector3;
    }>;
  }>;
  interpolation: 'linear' | 'catmull-rom';
  steps: number;
  caps: boolean;
  thickness?: undefined | number;
  profileSampling?:
    | undefined
    | {
        interpolation: 'linear' | 'catmull-rom';
        steps: number;
      };
  uvMapping?:
    | undefined
    | {
        seamPointId: string;
        scale: [number, number];
        offset: [number, number];
      };
};

type Scalar3 = [Scalar, Scalar, Scalar];

type ControlMesh = {
  schemaVersion: '1.0.0';
  vertices: Array<{
    id: string;
    position: Vector3;
  }>;
  edges: Array<{
    id: string;
    vertices: [string, string];
  }>;
  faces: Array<{
    id: string;
    vertices: Array<string>;
    edges: Array<string>;
  }>;
};

type ControlUv = Array<{
  faceId: string;
  corners: Array<{
    vertexId: string;
    uv: [number, number];
  }>;
}>;

type ControlFrames = {
  schemaVersion: '1.0.0';
  meshHash: string;
  faces: Array<{
    faceId: string;
    corners: Array<{
      vertexId: string;
      normal: [number, number, number];
      tangent?: undefined | [number, number, number, number];
    }>;
  }>;
};

