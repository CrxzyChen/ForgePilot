/** Cold compiler pins. This catalog is not a runtime or host acceptance receipt. */
export type NativeControllerResourceCatalog = {
  version: 'native-controller-resources/1'|'native-controller-resources/2';
  controllerPath: string;
  controllerHash: string;
  basePath: string;
  baseHash: string;
  poseSourceHash: string;
  constraintHash: string;
  morphHash: string;
  parts: Array<{
    resource: string;
    sourceHash: string;
    skinId: string;
    animationPath: string;
    animationHash: string;
    firstCorner: number;
    cornerCount: 384|1536;
  }>;
};
