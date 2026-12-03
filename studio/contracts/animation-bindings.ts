export type AnimationMatrix = [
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

export type AnimationLodBinding = {
  schemaVersion: '1.0.0';
  lodPath: string;
  lodHash: string;
  sourceHash: string;
};

export type AnimationBoneLodBinding = {
  schemaVersion: '1.0.0';
  resourcePath: string;
  resourceHash: string;
  minimumDistance: number;
};

export type AnimationRootMotionBinding = {
  schemaVersion: '1.0.0';
  sourceHash: string;
  target: AnimationRootMotionTarget;
};

export type AnimationRootMotionTarget = { kind: 'bone' | 'node'; id: string };

export type AnimationConstraintBinding = {
  schemaVersion: '1.0.0';
  sourceHash: string;
  constraintPath: string;
  constraintHash: string;
  overrides: AnimationConstraintOverride[];
};

export type AnimationConstraintOverride = {
  id: string;
  target: AnimationVector3;
  pole: AnimationVector3;
  weight: number;
  enabled: boolean;
};

export type AnimationVector3 = [number, number, number];

export type AnimationMorphBinding = {
  schemaVersion: '1.0.0';
  morphPath: string;
  morphHash: string;
  sourceHash: string;
  modelHash: string;
  weights: Record<string, number>;
};

export type AnimationMorphRetargetBinding = Omit<
  AnimationMorphBinding,
  'schemaVersion'
> & {
  schemaVersion: '1.1.0';
  retarget: {
    sourcePath: string;
    sourceHash: string;
    skinId: string;
    modelPath: string;
    modelHash: string;
    morphPath: string;
    morphHash: string;
    profilePath: string;
    profileHash: string;
  };
};

export type AnimationNodeBinding = {
  schemaVersion: '1.5.0';
  descriptorPath: null;
  sourcePath: string;
  meshBindingId: string;
  state: AnimationInstance;
  machine?: never;
  skinId?: never;
};

export type AnimationInstance = {
  schemaVersion: '1.0.0';
  instanceId: string;
  animationId: string;
  clipId: string;
  simulationTicksPerSecond: number;
  anchorTick: number;
  positionTick: number;
  speed: { numerator: number; denominator: number };
  playing: boolean;
  loop: boolean;
};

export type AnimationNodeLayerBinding = {
  schemaVersion: '1.6.0';
  descriptorPath: null;
  sourcePath: string;
  meshBindingId: string;
  machine?: never;
  skinId?: never;
  layerStack: {
    path: string;
    sourceHash: string;
    stackHash: string;
    state: AnimationLayerInstance;
  };
};

export type AnimationLayerInstance = {
  schemaVersion: '1.0.0';
  instanceId: string;
  stackId: string;
  tick: number;
  parameters: Record<string, number>;
  playbacks: Record<string, AnimationInstance>;
};

export type AnimationNodeMachineBinding = {
  schemaVersion: '1.7.0';
  descriptorPath: null;
  sourcePath: string;
  meshBindingId: string;
  skinId?: never;
  machine: {
    path: string;
    sourceHash: string;
    machineHash: string;
    state: AnimationMachineState;
  };
};

export type AnimationMachineState = {
  schemaVersion: '1.0.0';
  machineId: string;
  instanceId: string;
  tick: number;
  stateId: string;
  parameters: Record<string, number | boolean>;
  playback: AnimationInstance;
  transition: { id: string; blend: AnimationCrossfade } | null;
};

export type AnimationCrossfade = {
  schemaVersion: '1.0.0';
  from: AnimationInstance;
  to: AnimationInstance;
  startTick: number;
  durationTicks: number;
};

export type AnimationSceneBinding = {
  sourcePath: string;
  skinId: string;
  state: AnimationInstance;
  machine?: {
    path: string;
    checkpoint: {
      sourceHash: string;
      machineHash: string;
      state: AnimationMachineState;
    };
  };
} & (
  | { schemaVersion: '1.0.0' | '1.1.0'; descriptorPath: string }
  | { schemaVersion: '1.3.0'; descriptorPath: null; machine?: never }
  | {
      schemaVersion: '1.8.0';
      descriptorPath: null;
      sourceHash: string;
      machine?: never;
    }
  | {
      schemaVersion: '1.9.0';
      descriptorPath: null;
      sourceHash: string;
      machine?: never;
    }
  | {
      schemaVersion: '1.4.0';
      descriptorPath: null;
      machine?: never;
      retarget: AnimationRetargetBinding['retarget'];
    }
);

export type AnimationRetargetBinding = {
  machine?: never;
  schemaVersion: '1.4.0';
  descriptorPath: null;
  sourcePath: string;
  skinId: string;
  state: AnimationInstance;
  retarget: {
    sourcePath: string;
    sourceHash: string;
    targetHash: string;
    profilePath: string;
    profileHash: string;
  };
};

export type AnimationLayerBinding = {
  schemaVersion: '1.2.0';
  descriptorPath: string;
  sourcePath: string;
  skinId: string;
  layerStack: {
    path: string;
    sourceHash: string;
    stackHash: string;
    state: AnimationLayerInstance;
  };
};
