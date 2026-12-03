import type { MaterialPbr } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function validateMaterialPbr(
  value: unknown,
  path = '/material/pbr',
): asserts value is MaterialPbr {
  const row = value as MaterialPbr;
  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    Object.keys(row).some((k) => !['metallic', 'roughness'].includes(k)) ||
    ![row.metallic, row.roughness].every(
      (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1,
    )
  )
    throw new ModelDocumentError(
      'MATERIAL_PBR_INVALID',
      path,
      'Expected metallic and roughness in [0,1].',
    );
}
/** Linear-light GGX / height-correlated Smith / Schlick. Keep native WGSL in sync. */
export const PBR_GLSL = `
vec3 pbrDirect(vec3 base, float metal, float roughness, vec3 n, vec3 v, vec3 l) {
  float nl=max(dot(n,l),0.0), nv=max(dot(n,v),0.0);
  if(nl<=0.0 || nv<=0.0) return vec3(0.0);
  vec3 h=(l+v)/max(length(l+v),0.000001);
  float nh=clamp(dot(n,h),0.0,1.0), vh=clamp(dot(v,h),0.0,1.0);
  float a=max(roughness*roughness,0.002), a2=a*a;
  float denominator=nh*nh*(a2-1.0)+1.0;
  float distribution=a2/(3.141592653589793*denominator*denominator);
  float visibility=0.5/max(nl*sqrt(nv*nv*(1.0-a2)+a2)+nv*sqrt(nl*nl*(1.0-a2)+a2),0.000001);
  vec3 f0=mix(vec3(0.04),base,metal);
  vec3 fresnel=f0+(1.0-f0)*pow(1.0-vh,5.0);
  return ((1.0-fresnel)*base*(1.0-metal)/3.141592653589793+fresnel*distribution*visibility)*nl;
}
`;
