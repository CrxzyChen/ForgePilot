import type { MaterialWater } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Versioned, native-renderer water surface. Distances are asset-root XZ meters. */


export function validateMaterialWater(
  value: unknown,
): asserts value is MaterialWater {
  const w = value as MaterialWater;
  const number = (n: unknown, min: number, max: number) =>
    typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
  const vector = (v: unknown, length: number, min: number, max: number) =>
    Array.isArray(v) &&
    v.length === length &&
    v.every((n) => number(n, min, max));
  if (
    !w ||
    typeof w !== "object" ||
    Array.isArray(w) ||
    Object.keys(w).some(
      (key) =>
        ![
          "version",
          "skyTexture",
          "waveScale",
          "waveSpeed",
          "waveStrength",
          "shoreNormal",
          "shoreOffset",
          "foamWidth",
          "foamStrength",
          "deepColor",
          "shallowColor",
          "reflectionStrength",
          "surfaceY",
          "refractionStrength",
          "absorptionDistance",
          "sceneReflectionStrength",
        ].includes(key),
    ) ||
    ![1, 2, 3].includes(w.version) ||
    (w.version === 1 &&
      [
        "surfaceY",
        "refractionStrength",
        "absorptionDistance",
        "sceneReflectionStrength",
      ].some((k) => k in w)) ||
    (w.version >= 2 &&
      (!number(w.surfaceY, -100000, 100000) ||
        !number(w.refractionStrength, 0, 1) ||
        !number(w.absorptionDistance, 0.1, 100) ||
        !number(w.sceneReflectionStrength, 0, 1))) ||
    !w.skyTexture ||
    typeof w.skyTexture !== "object" ||
    Object.keys(w.skyTexture).length !== 1 ||
    typeof w.skyTexture.resourceId !== "string" ||
    w.skyTexture.resourceId.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(w.skyTexture.resourceId) ||
    !number(w.waveScale, 0.1, 100) ||
    !number(w.waveSpeed, 0, 10) ||
    !number(w.waveStrength, 0, 1) ||
    !vector(w.shoreNormal, 2, -1, 1) ||
    Math.abs(Math.hypot(...w.shoreNormal) - 1) > 0.0001 ||
    !number(w.shoreOffset, -100000, 100000) ||
    !number(w.foamWidth, 0.1, 100) ||
    !number(w.foamStrength, 0, 1) ||
    !number(w.reflectionStrength, 0, 1) ||
    !vector(w.deepColor, 3, 0, 1) ||
    !vector(w.shallowColor, 3, 0, 1)
  ) {
    throw new ModelDocumentError(
      "MATERIAL_WATER_INVALID",
      "/material/water",
      "Expected water version 1, 2 or 3, a sky image, finite bounded parameters and a unit shore normal.",
    );
  }
}

export function validateWaterSurface(material: {
  water?: MaterialWater;
  pbr?: { metallic: number };
  alphaMode?: string;
  baseColor: number[];
  toon?: unknown;
  outline?: unknown;
  normalTexture?: unknown;
  metallicRoughnessTexture?: unknown;
  emissiveTexture?: unknown;
  emissiveFactor?: number[];
}) {
  if (material.water === undefined) return;
  validateMaterialWater(material.water);
  if (
    material.pbr?.metallic !== 0 ||
    (material.alphaMode ?? "OPAQUE") !== "OPAQUE" ||
    !Array.isArray(material.baseColor) ||
    material.baseColor[3] !== 1 ||
    material.toon ||
    material.outline ||
    material.normalTexture ||
    material.metallicRoughnessTexture ||
    material.emissiveTexture ||
    material.emissiveFactor?.some((n) => n !== 0)
  )
    throw new ModelDocumentError(
      "MATERIAL_WATER_COMBINATION",
      "/material",
      "Water requires opaque nonmetal PBR without Toon, outline, emission or normal/metallic-roughness maps.",
    );
}
