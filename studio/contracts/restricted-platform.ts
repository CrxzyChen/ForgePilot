/** Internal build preflight; not Game SDK or a vendor SDK license. */
export const RESTRICTED_REQUEST_BYTES = 4096;
export const RESTRICTED_PLATFORM_REQUEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['version', 'kind', 'port', 'mode'],
  properties: {
    version: { type: 'string', const: 'restricted-platform-request/1' },
    kind: { type: 'string', enum: ['console', 'embedded'] },
    port: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9.-]{0,63}(?![\\s\\S])' },
    mode: { type: 'string', enum: ['interactive', 'headless'] },
  },
} as const;
export type RestrictedPlatformRequest = {
  version: 'restricted-platform-request/1';
  kind: 'console' | 'embedded';
  port: string;
  mode: 'interactive' | 'headless';
};
export type RestrictedPlatformReport = {
  version: 'restricted-platform-report/1';
  request: RestrictedPlatformRequest;
  compiledHost: { os: string; arch: string };
  admission: 'REJECTED';
  reason: 'RESTRICTED_PORT_NOT_IMPLEMENTED';
  prerequisites: { port: 'NOT_IMPLEMENTED'; sdkLicense: 'NOT_PROVIDED'; toolchain: 'NOT_PROVIDED'; device: 'NOT_PROVIDED' };
  qualification: { ordinary: 'NOT_RUN'; performance: 'NOT_QUALIFIED'; devices: 'NOT_QUALIFIED'; certification: 'NOT_RUN'; distribution: 'NOT_RUN' };
  runtimeCreated: false;
};
