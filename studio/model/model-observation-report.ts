import type { ModelBuildArtifact } from './model-build.ts';

/** Geometry facts, not an automatic judgment of artistic or gameplay suitability. */
export function modelObservationReport(artifact: ModelBuildArtifact) {
  const diagnostics: Array<{
    code: string;
    severity: 'error' | 'warning';
    partId: string;
    message: string;
  }> = [];
  const parts = artifact.geometry.meshes.map((mesh) => {
    const finite = mesh.positions.every(Number.isFinite);
    const validIndices =
      mesh.indices.length % 3 === 0 &&
      mesh.positions.length % 3 === 0 &&
      mesh.indices.every(
        (index) =>
          Number.isInteger(index) &&
          index >= 0 &&
          index * 3 + 2 < mesh.positions.length,
      );
    if (!finite || !validIndices)
      diagnostics.push({
        code: 'MODEL_OBSERVATION_GEOMETRY_INVALID',
        severity: 'error',
        partId: mesh.partId,
        message: 'Nonfinite positions or invalid triangle indices.',
      });
    let degenerateTriangles = 0;
    if (finite && validIndices) {
      for (let triangle = 0; triangle < mesh.indices.length; triangle += 3) {
        const a = mesh.indices[triangle]! * 3,
          b = mesh.indices[triangle + 1]! * 3,
          c = mesh.indices[triangle + 2]! * 3;
        const ab = [0, 1, 2].map(
          (axis) => mesh.positions[b + axis]! - mesh.positions[a + axis]!,
        );
        const ac = [0, 1, 2].map(
          (axis) => mesh.positions[c + axis]! - mesh.positions[a + axis]!,
        );
        const area = Math.hypot(
          ab[1]! * ac[2]! - ab[2]! * ac[1]!,
          ab[2]! * ac[0]! - ab[0]! * ac[2]!,
          ab[0]! * ac[1]! - ab[1]! * ac[0]!,
        );
        if (area === 0) degenerateTriangles++;
      }
    }
    if (degenerateTriangles)
      diagnostics.push({
        code: 'MODEL_OBSERVATION_DEGENERATE_TRIANGLES',
        severity: 'warning',
        partId: mesh.partId,
        message: `${degenerateTriangles} exact zero-area triangles.`,
      });
    return {
      partId: mesh.partId,
      sourcePartId: mesh.sourcePartId,
      materialId: mesh.materialId,
      vertexCount: mesh.positions.length / 3,
      triangleCount: mesh.indices.length / 3,
      bounds: structuredClone(mesh.bounds),
      sizeMeters: mesh.bounds.max.map(
        (value, axis) => value - mesh.bounds.min[axis]!,
      ),
      finitePositions: finite,
      validIndices,
      degenerateTriangles,
    };
  });
  return {
    version: 'forgepilot-model-quality/1',
    sourceHash: artifact.sourceHash,
    modelId: artifact.modelId,
    bounds: structuredClone(artifact.geometry.bounds),
    partCount: parts.length,
    triangleCount: parts.reduce((sum, part) => sum + part.triangleCount, 0),
    materialCount: artifact.geometry.materials.length,
    parts,
    diagnostics,
    notEvaluated: [
      'art-direction',
      'gameplay-fit',
      'collision-fit',
      'watertightness',
      'self-intersection',
    ],
  };
}
