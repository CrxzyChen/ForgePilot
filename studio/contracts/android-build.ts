export type AndroidTool = 'androidSdk' | 'javaHome' | 'nativeBuildReceipt';
export type AndroidOrientation = 'landscape' | 'portrait' | 'unspecified';
export const localFixedStepPacing = 'local-fixed-step/1' as const;
export const androidFixedStepClockFile = 'fixed-step-clock.json';
export function validatePresentationFps(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 1000)
    throw Error('MOBILE_PRESENTATION_FPS_INVALID');
  return value;
}
export const androidStartupFile = 'startup-region.json';
export function validateStartupRadius(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 10000)
    throw Error('Android startupRadiusMeters 须大于 0 且不超过 10000 米。');
  return value;
}
export type AndroidSdkVersions = { minSdk: number; targetSdk: number; compileSdk: number };
export const androidSdkLevels = [
  {api:26, version:'8.0'}, {api:27, version:'8.1'}, {api:28, version:'9'},
  {api:29, version:'10'},
  {api:30, version:'11'}, {api:31, version:'12'}, {api:32, version:'12L'}, {api:33, version:'13'},
  {api:34, version:'14'}, {api:35, version:'15'}, {api:36, version:'16'},
] as const;
export const androidPlayerMinimumSdk = androidSdkLevels[0].api;
// The Activity compiles against WindowInsetsController. Its API 30 calls are
// guarded on older systems, so the build SDK and device floors differ.
export const androidMinimumCompileSdk = 30;
export const androidVulkanMinimumSdk = 29;
export const androidMaximumCompileSdk = androidSdkLevels[androidSdkLevels.length - 1].api;
export const defaultAndroidSdkVersions: Readonly<AndroidSdkVersions> = Object.freeze({
  minSdk: 30,
  targetSdk: androidMaximumCompileSdk,
  compileSdk: androidMaximumCompileSdk,
});

export function resolveAndroidSdkVersions(input: Partial<AndroidSdkVersions> = {}): AndroidSdkVersions {
  const compileSdk = input.compileSdk === undefined ? defaultAndroidSdkVersions.compileSdk : input.compileSdk;
  const versions = {
    minSdk: input.minSdk === undefined ? defaultAndroidSdkVersions.minSdk : input.minSdk,
    targetSdk: input.targetSdk === undefined ? compileSdk : input.targetSdk,
    compileSdk,
  };
  for (const [name, level] of Object.entries(versions)) {
    const minimum = name === 'compileSdk' ? androidMinimumCompileSdk : androidPlayerMinimumSdk;
    if (!Number.isInteger(level) || level < minimum || level > androidMaximumCompileSdk) {
      throw Error(`Android ${name} 须为 API ${minimum} 至 ${androidMaximumCompileSdk} 之间的整数。`);
    }
  }
  if (versions.minSdk > versions.targetSdk || versions.targetSdk > compileSdk) {
    throw Error('Android SDK 版本须满足 minSdk ≤ targetSdk ≤ compileSdk。');
  }
  return versions;
}

/** Keep the encoded model images and generate identical mip chains in the Player's resource worker. */
export const embeddedModelImages = 'embedded-model-images/1' as const;

export type AndroidApp = Partial<AndroidSdkVersions> & {
  textureDelivery?: typeof embeddedModelImages;
  applicationId: string;
  label: string;
  orientation: AndroidOrientation;
  immersive?: boolean;
  presentationFps?: number;
  clockPacing?: typeof localFixedStepPacing;
  startupRadiusMeters?: number;
};
export type AndroidBuildStatus = {
  app: AndroidApp;
  tools: Record<AndroidTool, { path: string; missing: string[] }>;
  sdkPackages: {id: string; missing: string[]}[];
  sdkManagerAvailable: boolean;
  configHash: string | null;
  latest?: AndroidBuildResult | null;
};
export type AndroidBuildResult = {
  buildId: string;
  projectRevision: string;
  artifact: string;
  sha256: string;
  bytes: number;
  applicationId: string;
  signing: string;
  sdkVersions?: AndroidSdkVersions;
};
