/** Local presentation choice; never part of a project revision or a save. */
export const RENDER_QUALITY_TIERS = ['low', 'medium', 'high'] as const;
export type RenderQuality = (typeof RENDER_QUALITY_TIERS)[number];
export function isRenderQuality(value: unknown): value is RenderQuality {
  return value === 'low' || value === 'medium' || value === 'high';
}
