import { sceneExposureZones } from '../resource-validation/scene-exposure-zones.ts';
import {
  selectedReflectionProbes,
  validateReflectionProbeSelection,
} from '../resource-validation/native-reflection-probes.ts';
import {
  selectedCameraExposure,
  validateCameraExposureSelection,
} from '../resource-validation/native-camera-exposure.ts';
import { selectedDayNight } from '../resource-validation/native-day-night.ts';
import {
  selectedLightProbes,
  validateLightProbeSelection,
} from '../resource-validation/native-light-probes.ts';
import { selectedEnvironmentVisibility } from '../resource-validation/native-environment-visibility.ts';
import { selectedSpatialLighting } from '../resource-validation/native-spatial-lighting.ts';
import {
  selectedMeshVariants,
  selectedWaterInteraction,
} from '../resource-validation/native-scene-interaction.ts';
import { selectedBurst3D } from '../resource-validation/native-burst3d.ts';
import { selectedParticleMedium } from '../resource-validation/native-particle-medium.ts';
import { selectedEnvironment } from '../resource-validation/native-environment.ts';
import { selectedCameraImaging } from '../resource-validation/native-camera-imaging.ts';
import { native3dComponents } from '../resource-validation/native-render3d.ts';
import { selectedNativeMeshLod } from '../resource-validation/native-mesh-lod-policy.ts';
import { NativeWorldProjection } from './native-world-projection.ts';
import { NativeRenderProjection } from './native-render-projection.ts';
import { ProjectError } from '../contracts/project.ts';
import type { NativeRenderedDefinition as Definition } from '../contracts/native-render-project.ts';
import { copyNativeControllerResourceCatalog } from '../resource-validation/native-controller-render.ts';

export function validatePlayerPresentation(definition: Definition) {
  const full=definition.command.animation?.version==='native-animation-clocks/7';
  if(full!==Boolean(definition.controllerResources)||full&&definition.rendering?.version!=='native-scene-render/1')
    throw new ProjectError('NATIVE_CONTROLLER_PLAYER_SELECTION_REQUIRED','Full controller presentation requires exact source, resources and selected rendering.');
  if(full)copyNativeControllerResourceCatalog(definition.controllerResources);
  const resources = new Map(definition.resources.map((r) => [r.id, r]));
  validateLightProbeSelection(definition.scene, definition.resources, definition.rendering);
  validateReflectionProbeSelection(definition.scene, definition.resources, definition.rendering);
  validateCameraExposureSelection(definition.scene, definition.rendering);
  sceneExposureZones(definition.scene);
  if(definition.rendering) for(const object of definition.scene.objects) {selectedLightProbes(object,resources); selectedReflectionProbes(object,resources); selectedCameraExposure(object);}
  if (definition.rendering) for (const object of definition.scene.objects) {selectedMeshVariants(object,resources);selectedWaterInteraction(object);selectedNativeMeshLod(object, resources);selectedBurst3D(object);selectedParticleMedium(object);selectedCameraImaging(object);selectedSpatialLighting(object);selectedEnvironmentVisibility(object);selectedEnvironment(object,resources);selectedDayNight(object); }
  if (definition.scene.space === 'mixed') {
    if (definition.command.spatial !== 'mixed-spatial-snapshots/1')
      throw new ProjectError(
        'NATIVE_RENDER_UNSUPPORTED',
        'Mixed presentation requires explicit /8.',
      );
    for (const object of definition.scene.objects)
      native3dComponents(
        {
          ...object,
          components: object.components.filter(
            (c) =>
              c.type !== 'render:shape2d' &&
              c.type !== 'render:camera2d' &&
              !(
                definition.rendering &&
                [
                  'render:sprite2d',
                  'render:point-light',
                  'render:directional-light',
                  'render:mesh-lod', 'render:stream-cell', 'render:burst3d', 'render:environment-visibility', 'render:spatial-lighting', 'render:camera-imaging', 'render:day-night', 'render:night-light', 'render:weather', 'render:light-probes', 'render:reflection-probes', 'render:camera-exposure', 'render:exposure-zone', 'render:environment', 'render:particle-medium', 'render:mesh-variants', 'render:water-interaction',
                ].includes(c.type)
              ),
          ),
        },
        resources,
      );
    const command = definition.command;
    const world = new NativeWorldProjection({
      tick: 0,
      objects: command.objects,
      components: command.components.filter(
        ([, c]) =>
          ![
            'render:camera3d',
            'render:mesh3d',
            'render:material',
            ...(definition.rendering
              ? ['render:point-light', 'render:directional-light', 'render:mesh-lod', 'render:stream-cell', 'render:burst3d', 'render:environment-visibility', 'render:spatial-lighting', 'render:camera-imaging', 'render:day-night', 'render:night-light', 'render:weather', 'render:light-probes', 'render:reflection-probes', 'render:camera-exposure', 'render:exposure-zone', 'render:environment', 'render:particle-medium', 'render:mesh-variants', 'render:water-interaction']
              : []),
          ].includes(c.component_type!),
      ),
    });
    // Admission validates both spaces independently; live mixed projection gets
    // its authoritative affine transforms only after the native session opens.
    const render = new NativeRenderProjection(
      { ...definition.scene, space: '2d' },
      world,
      definition.resources,
      definition.rendering,
    );
    if (render.error)
      throw new ProjectError(render.error.code, render.error.message);
    return;
  }
  if (definition.scene.space === '3d') {
    if (definition.command.spatial !== 'bounds3d-snapshot/1')
      throw new ProjectError(
        'NATIVE_RENDER_UNSUPPORTED',
        '3D presentation requires explicit /7',
      );
    for (const object of definition.scene.objects)
      native3dComponents(
        definition.rendering
          ? {
              ...object,
              components: object.components.filter(
                (c) =>
                  !['render:point-light', 'render:directional-light', 'render:mesh-lod', 'render:stream-cell', 'render:burst3d', 'render:environment-visibility', 'render:spatial-lighting', 'render:camera-imaging', 'render:day-night', 'render:night-light', 'render:weather', 'render:light-probes', 'render:reflection-probes', 'render:camera-exposure', 'render:exposure-zone', 'render:environment', 'render:particle-medium', 'render:mesh-variants', 'render:water-interaction'].includes(
                    c.type,
                  ),
              ),
            }
          : object,
        resources,
      );
  } else {
    const world = new NativeWorldProjection({
      tick: 0,
      objects: definition.command.objects,
      components: definition.command.components,
    });
    const render = new NativeRenderProjection(
      definition.scene,
      world,
      definition.resources,
      definition.rendering,
    );
    if (render.error)
      throw new ProjectError(render.error.code, render.error.message);
  }
}
