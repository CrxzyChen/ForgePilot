/** File-safe settings owned by one semantic directional-light component.
 * Matrix/texture handles are derived; this contract does not expose them. */
export type DirectionalShadowSettings = {
  version: 1;
  center: [number, number, number];
  radius: number;
  resolution: 256 | 512 | 1024 | 2048;
  /** World-space meters, not normalized depth units. */
  bias: number;
};
export const DIRECTIONAL_SHADOW_SETTINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['version', 'center', 'radius', 'resolution', 'bias'],
  properties: {
    version: { const: 1 },
    center: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: { type: 'number', minimum: -1e6, maximum: 1e6 },
    },
    radius: { type: 'number', minimum: 0.001, maximum: 1e5 },
    resolution: { enum: [256, 512, 1024, 2048] },
    bias: { type: 'number', minimum: 0, maximum: 0.05 },
  },
} as const;
