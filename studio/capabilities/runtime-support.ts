import { inspectGamePause } from '../compiler/native-game-pause.ts';
import { admitBehaviorEnvironment, inspectNativeActivity } from '../compiler/native-activity.ts';
import { compileGameFlow } from '../compiler/native-game-flow.ts';
import { parseNetworkDefinition } from '../compiler/network-session.ts';
import { parseEngineCapabilityRequirements } from '../compiler/engine-capabilities.ts';
import {parseRenderingFeatures,admitRenderingFeatureComponents} from '../resource-validation/rendering-features.ts';
import { inspectSceneComposition, inspectObjectBehaviors } from '../compiler/native-scene-composition.ts';
import { nativeProjectPresentationSelection } from '../compiler/native-project-presentation-selection.ts';
import { usesNativeUiDocument2 } from '../compiler/native-ui-catalog.ts';
import { nativeNavigationSelection } from '../compiler/native-navigation.ts';
import { nativeAnimationSelection } from '../compiler/native-animation.ts';
import { nativePhysicsPrefabSelection } from '../compiler/native-physics-prefabs.ts';
import { NATIVE_RENDER3D_TYPES } from '../resource-validation/native-render3d.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import {
  nativeScenePhysics,
  nativePhysicsTypes,
  type NativeScenePhysics,
} from '../compiler/native-scene-physics.ts';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import {
  nativeBuiltinTypes,
  NATIVE_3D_SPATIAL_TYPES,
} from '../compiler/native-runtime-selection.ts';

export type ComponentRuntimeSupport = {
  contract: 'component-runtime-support/1';
  backend: 'game-runtime';
  manifestVersion: string | null;
  state:
    | 'available'
    | 'not-selected'
    | 'unsupported'
    | 'unverified'
    | 'invalid-configuration';
  scope:
    | 'data-and-2d-presentation'
    | 'data-and-spatial-3d'
    | 'data-and-3d-presentation'
    | 'initial-scene-physics'
    | 'data'
    | 'authoring-only'
    | 'unverified';
  limitations: string[];
  qualification: 'NOT_EVALUATED';
};

/** Discovery checks selection only; loading/validation remains the runtime's job. */
export function inspectGameRuntimeSelection(root: string, candidateSource?: string) {
  let version: string | null = null;
  let registry: string | undefined;
  let scene: string | undefined;
  const selected = new Set<string>();
  let problem: string | undefined;
  let physics: NativeScenePhysics | undefined;
  let sceneComposition: string | undefined;
  let gameFlow: string | undefined;
  let gamePause: string | undefined;
  let behaviors: string | undefined;
  let physicsPrefabs: 'native-physics-prefabs/1' | undefined;
  let navigation: 'native-scene-navigation/1' | 'native-scene-navigation/2' | 'native-scene-navigation/3' | undefined;
  let audio: 'native-scene-audio/1' | 'native-scene-audio/2' | 'native-scene-audio/3' | 'native-scene-audio/4' | undefined;
  let network: 'network-session/1' | undefined;
  let uiState = false;
  let animation:
    | 'native-scene-animation/1'
    | 'native-scene-animation/2'
    | 'native-scene-animation/3'
    | undefined;
  let persistence:
    | 'native-persistence-mailbox/1'
    | 'native-persistence-mailbox/2'
    | undefined;
  const path = join(root, 'scripts/runtime.json');
  try {
    if (candidateSource !== undefined && Buffer.byteLength(candidateSource, 'utf8') > 1024 * 1024)
      throw Error('Game manifest exceeds 1MiB.');
    const source = candidateSource ?? (() => {
    if (!existsSync(path))
      throw Error('Game manifest is missing; restore it before execution.');
    const canonicalRoot = realpathSync(root);
    const target = realpathSync(path);
    const within = relative(canonicalRoot, target);
    if (
      isAbsolute(within) ||
      within === '..' ||
      within.startsWith('../') ||
      within.startsWith('..\\')
    )
      throw Error('Game manifest escapes the project root.');
    if (!statSync(target).isFile() || statSync(target).size > 1024 * 1024)
      throw Error('Game manifest exceeds 1MiB.');
    const bytes = readFileSync(target);
    if (bytes.length > 1024 * 1024) throw Error('Game manifest exceeds 1MiB.');
      return bytes.toString('utf8');
    })();
    const manifest = JSON.parse(source);
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest))
      throw Error('Invalid native manifest.');
    registry = typeof manifest.registry === 'string' ? manifest.registry : undefined;
    scene = typeof manifest.scene === 'string' ? manifest.scene : undefined;
    if (Object.hasOwn(manifest, 'persistence')) {
      if (
        ![
          'native-persistence-mailbox/1',
          'native-persistence-mailbox/2',
        ].includes(manifest.persistence)
      )
        throw Error('Unsupported native persistence capability.');
      persistence = manifest.persistence;
    }
    version = typeof manifest.version === 'string' ? manifest.version : null;
    if (
      ![
        'game-project/2',
        'game-project/3',
        'game-project/4',
        'game-project/5',
        'game-project/6',
        'game-project/7',
        'game-project/8',
        'game-project/9',
        'game-project/10',
      ].includes(version ?? '')
    )
      throw Error('Unsupported native manifest version.');
    gamePause = inspectGamePause(manifest.game_pause,Array.isArray(manifest.systems)?manifest.systems:[],manifest.input_actions)?.version;
    if(gamePause && ([manifest.activity,manifest.persistence_regions,manifest.physics_residency,manifest.network].some(v=>v!==undefined)||(gamePause==='native-game-pause/1'&&manifest.animation?.version==='native-scene-animation/3')))throw Error('Unsupported game pause combination.');
    gameFlow = compileGameFlow(manifest.game_flow, manifest.persistence, Array.isArray(manifest.systems) ? manifest.systems : [])?.version;
    sceneComposition = inspectSceneComposition(manifest.scene_composition, version, manifest.persistence_regions)?.version;
    const systems = Array.isArray(manifest.systems) ? manifest.systems : [];
    const behaviorSelection = inspectObjectBehaviors(manifest.behaviors, version, systems);
    const activity = inspectNativeActivity(manifest.activity, version, systems, behaviorSelection);
    admitBehaviorEnvironment(behaviorSelection, activity, manifest);
    behaviors = behaviorSelection?.version;
    const rendering = parseNativeRenderSelection(manifest.rendering, version);
    if ((version === 'game-project/9' || version === 'game-project/10') && !rendering)
      throw Error('Project /9 requires explicit rendering selection.');
    const selectedNetwork = Object.hasOwn(manifest, 'network')
      ? parseNetworkDefinition(manifest.network, version, manifest.systems, parseEngineCapabilityRequirements(manifest.capabilities))
      : undefined;
    network = selectedNetwork?.version;
    const presentation = nativeProjectPresentationSelection(version, manifest.ui, manifest.audio, manifest.renderingFeatures, selectedNetwork);
    audio = presentation.audio?.version;
    uiState = presentation.ui?.version === 'native-ui-catalog/4' || usesNativeUiDocument2(presentation.ui?.version);
    if (
      uiState &&
      ![
        'game-project/5',
        'game-project/6',
        'game-project/7',
        'game-project/8',
        'game-project/9',
        'game-project/10',
      ].includes(version ?? '')
    )
      throw Error('UI state requires game-project/5 through /8.');
    const builtins = manifest.builtin_components;
    admitRenderingFeatureComponents(manifest.renderingFeatures===undefined?undefined:parseRenderingFeatures(manifest.renderingFeatures,version),Array.isArray(builtins)?builtins:[]);
    const animationSelection = nativeAnimationSelection(
      manifest.animation,
      version,
    );
    if (animationSelection)
      animation = 'controllers' in animationSelection
        ? 'native-scene-animation/3'
        : animationSelection.skins
        ? 'native-scene-animation/2'
        : 'native-scene-animation/1';
    physics = nativeScenePhysics(manifest.physics, version);
    navigation = nativeNavigationSelection(
      manifest.navigation,
      version,
      physics,
    )?.version;
    physicsPrefabs = nativePhysicsPrefabSelection(
      manifest.physics_prefabs,
      physics,
    );
    if (version === 'game-project/2') {
      if (builtins !== undefined)
        throw Error('Builtin declarations require game-project/3 or later.');
    } else {
      if (
        !Array.isArray(builtins) ||
        new Set(builtins).size !== builtins.length ||
        builtins.some(
          (t) =>
            typeof t !== 'string' ||
            !nativeBuiltinTypes(version, physics).includes(t),
        )
      )
        throw Error('Invalid or unsupported native builtin selection.');
      for (const type of builtins) selected.add(type);
      if(selected.has('render:reflection-probes') && rendering?.localReflections !== 'native-reflection-probes/1') throw Error('Reflection probes require explicit project10 localReflections selection.');
      if(['render:camera-exposure','render:exposure-zone'].some(t=>selected.has(t)) && rendering?.cameraExposure !== 'native-camera-exposure/1') throw Error('Auto exposure requires explicit project10 cameraExposure selection.');
      if(selected.has('render:light-probes') && rendering?.lightProbes !== 'native-light-probes/1')
        throw Error('Light probes require explicit project10 native-light-probes/1 rendering selection.');
    }
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  return {
    version,
    registry,
    scene,
    selected,
    problem,
    persistence,
    physics,
    physicsPrefabs,
    sceneComposition,
    gameFlow,
    gamePause,
    behaviors,
    navigation,
    animation,
    audio,
    uiState,
    network,
  };
}

export function componentRuntimeSupport(
  root: string,
): (type: string, builtin?: boolean) => ComponentRuntimeSupport {
  const { version, selected, problem, physics, audio, uiState, animation } =
    inspectGameRuntimeSelection(root);
  return (type, builtin = false) => {
    const base = {
      contract: 'component-runtime-support/1' as const,
      backend: 'game-runtime' as const,
      manifestVersion: version,
      qualification: 'NOT_EVALUATED' as const,
    };
    if (problem)
      return {
        ...base,
        state: 'invalid-configuration',
        scope: 'authoring-only',
        limitations: [problem],
      };
    if (type === 'animation:clock')
      return {
        ...base,
        state: animation ? 'available' : 'not-selected',
        scope: animation ? 'data' : 'authoring-only',
        limitations: [
          'Select native-scene-animation/1 in project /5 through /9, /2 in /7 through /9 for static skins, or pinned /3 in /9 for full controllers. Bind each clock key to one declared instance and catalog. Engine schemas cannot be overridden.',
          'readAnimation observes committed fixed-Tick clock state; controlAnimation needs bound-component write permission. Ordinary component writes cannot bypass clock ownership. Generated component IDs must be reflected in catalog bindings and system permissions.',
          'Selection does not validate clips, resources or skin bindings. This descriptor does not establish advanced blending, events, root motion, GPU or performance qualification.',
        ],
      };
    if ([
      'animation:event-cursor', 'animation:controller', 'animation:root-state',
      'animation:action-state', 'animation:parameters', 'animation:deformation-parameters',
    ].includes(type))
      return {
        ...base,
        state: animation === 'native-scene-animation/3' ? 'available' : 'not-selected',
        scope: animation === 'native-scene-animation/3' ? 'data' : 'authoring-only',
        limitations: [
          'Pinned native-scene-animation/3 in project /9 installs controller schemas. Ordinary permission-checked writes may target parameters and deformation-parameters only; cursor/controller/root/action states are engine-owned.',
          'Locomotion, upper-body action, ordered markers, physical root intent, declared IK/retarget/morph and semantic sockets use the selected controller resource closure. Renderer handles and palettes are private. Discovery does not validate source or certify host delivery/performance.',
        ],
      };
    if (type === 'ui:state')
      return {
        ...base,
        state: uiState ? 'available' : 'not-selected',
        scope: uiState ? 'data' : 'authoring-only',
        limitations: [
          'Select native-ui-catalog/4 in game-project/5 through /9, or catalog5 or catalog6 with document2 in project10. Bind each ui:state component key to UI nodes with maxTextBytes reservations; the compiler owns this schema, so do not add it to builtin_components or custom descriptors.',
          'Ordinary writeField/writeBatch requires component write permission; text, visible and enabled follow committed Tick state, rollback and saves. Catalog/node identities and text budgets remain source-owned.',
          'Selection only: referenced documents, bindings and text budgets require runtime validation. This does not certify GPU layout, input, installed delivery or performance.',
        ],
      };
    if (['audio:bus', 'audio:listener', 'audio:emitter'].includes(type))
      return {
        ...base,
        state: (audio === 'native-scene-audio/2' || (audio === 'native-scene-audio/3' || audio === 'native-scene-audio/4')) ? 'available' : 'not-selected',
        scope: (audio === 'native-scene-audio/2' || (audio === 'native-scene-audio/3' || audio === 'native-scene-audio/4')) ? 'data' : 'authoring-only',
        limitations: [
          'Select audio2/bindings2 or audio3/bindings3 in project10. Audio3 selects bus/2 routing/filter/mute/solo/bypass and listener/2 equal-power stereo; native Audio Server output is required. Schemas, source keys and capacities must match the scene.',
          'Permission-checked writeField/writeBatch updates committed scalar state. The master bus applies once; spatial voices require their admitted listener/emitter. Selection alone does not prove audible output or performance.',
        ],
      };
    if (type === 'audio:voice')
      return {
        ...base,
        state: audio ? 'available' : 'not-selected',
        scope: audio ? 'data' : 'authoring-only',
        limitations: [
          'Select audio1 in project6–9 or audio2 in project10 with a project-relative JSON source; do not put audio:voice in builtin_components or custom descriptors.',
          'Bind every voice ID to its scene object/component key, an audio resource clip and a declared bus. Initial anchorTick, positionUnits and playSequence must be zero; volume is 0..1.',
          'Runtime state is engine-owned. controlAudio requires the bound component in system writable; readAudio observes committed fixed-Tick intent. Game Studio and Player consume that intent; resources and affected host playback must be validated separately.',
          'Selection is not scene validation, signal-output or performance qualification. Audio2 selects bound bus/listener/emitter controls; voice allocation remains source-bound.',
        ],
      };
    if (!nativeBuiltinTypes(version, physics).includes(type))
      return {
        ...base,
        state: builtin ? 'unsupported' : 'unverified',
        scope: 'authoring-only',
        limitations: [
          builtin
            ? 'This engine component has no installed native consumer.'
            : 'Custom data requires the selected native registry schema; authoring registration does not provide engine behavior.',
        ],
      };
    if (!selected.has(type))
      return {
        ...base,
        state: 'not-selected',
        scope: 'authoring-only',
        limitations: ['This builtin is not selected by the native manifest.'],
      };
    if (nativePhysicsTypes(physics).includes(type))
      return {
        ...base,
        state: 'available',
        scope: 'initial-scene-physics',
        limitations: [
          'Explicit native-scene-physics/1: enabled root bodies, one matching collider and transform; box/circle in 2D, box/sphere/local-Y capsule in 3D. Capsule size is total outer size with equal scaled X/Z diameter and positive straight segment. Positive scale, bounded local offset, declared collision layers and fixed/dynamic/velocity-kinematic motion.',
          'native-scene-physics/3 additionally selects bounded compound parts and cold fixed/hinge/distance joints. commandPhysicsJoints requires both endpoints; isPhysicsJointConnected reads committed Server state. Joint prefabs/streamed endpoints, motors, nested compounds and compound query shapes are unsupported. Existing primitive queries can hit compound bodies.',
          'native-scene-physics/4 explicitly adds 3D spherical/spring joints, whole rigid-bone ragdolls and nodal spring soft lattices. Physics Server owns modes/constraints; one System must own every member transform. commandPhysicsAssemblies queues whole-group mode or pose intents; getPhysicsAssemblyMode observes committed state; destroyPhysicsAssembly retires childless member objects atomically. Complete solver save /4. No skinned retargeting, cloth surface, FEM, vehicles, streamed groups or physical prefab selection.',
          'Scene compilation owns physical components and bound transforms. Generic guest add/spawn/prefab creation and writes are denied. queryPhysicsSnapshot reads resident ray/overlap queries. commandPhysics queues velocity/impulse with bound-transform write permission. destroyPhysicsObject removes a whole physical object subtree with namespace authority after guest success. Selected 3D physics exposes moveCharacter/readCharacterMovement for upright centered kinematic capsules; physical birth requires an explicit native-physics-prefabs/1 catalog and instantiatePhysicsPrefab. Physical persistence requires the installed host complete solver-save contract; component-only checkpoints remain unsupported.',
          'native-scene-navigation/3 selects only 3D native-navigation/4 regional graphs: 256 cold regions, 1024 shared portals, 8 resident meshes; deferred whole-agent-authorized topology/availability updates and complete checkpoint /2. No arbitrary off-mesh travel, full World paging, origin shifts or crowd/long-run qualification.',
          'Selection is not scene validation, performance or release qualification.',
        ],
      };
    if (NATIVE_3D_SPATIAL_TYPES.includes(type))
      return {
        ...base,
        state: 'available',
        scope: 'data-and-spatial-3d',
        limitations: [
          'World affine transforms and explicit local bounds; presentation requires selected 3D render components. No physics or automatic mesh bounds.',
          'One bounds component per object; finite ordered coordinates within 1e9 and uint32 layers.',
          'Selection is not scene validation or performance qualification.',
        ],
      };
    if (type === 'render:camera3d' && (version === 'game-project/9' || version === 'game-project/10'))
      return {
        ...base,
        state: 'available',
        scope: 'data-and-3d-presentation',
        limitations: [
          'Explicit rendering1: exactly one enabled primary3D camera; perspective or orthographic, finite full affine view, near<far, positive orthographicHeight. The selected seven-field registry4 descriptor is engine-owned.',
          'Ordinary permission-checked SDK field writes control projection and camera values. Static drawable entries and resources remain shared during camera-only changes. Discovery is not full512/32/600-frame or performance qualification.',
        ],
      };
    if (type === 'render:material' && (version === 'game-project/9' || version === 'game-project/10'))
      return {
        ...base,
        state: 'available',
        scope: 'data-and-3d-presentation',
        limitations: [
          'Explicit rendering1 selected material uses the exact ten-field engine descriptor. PBR/Toon mode, metallic, roughness, opaque tint and double-sided source scalar writes are connected to both hosts; resourceCatalog admits only empty or actual image IDs.',
          'Fresh scalar and UV-GLB image sources verify ordinary SDK writes, save/new-process equality, independent Player schema and actual720p Player/EngineViewport pixels. Selected normal/MR slots use hash-pinned linear images; base-color uses sRGB. Empty slots retain imported channels. Non-UV cube/OBJ data textures and masks reject. Three Toon bands are configured; all-band distribution, imported-image fallback, mirrored TBN, shadow-mask and full512/32/600-frame qualification require further evidence.',
          'No new SDK operation, historical selected three-field source fallback, editor/AI template acceptance, watcher or performance qualification is established.',
        ],
        qualification: 'NOT_EVALUATED',
      };
    if(['render:mesh-variants','render:water-interaction'].includes(type) && version==='game-project/10')return {...base,state:'available',scope:'data-and-3d-presentation',limitations:['Version /1: three immutable static GLB states; bounded committed analytic water impulses on one horizontal v2 water plane; no fracture/fluid solver.']};
    if(type==='render:particle-medium' && version==='game-project/10')return {...base,state:'available',scope:'data-and-3d-presentation',limitations:['native-particle-medium/1: world-unit depth fade and environment/shadow/local-light smoke; alpha/additive sprite companion, no volumetric self shadowing.']};
    if(type==='render:environment' && version==='game-project/10')return {...base,state:'available',scope:'data-and-3d-presentation',limitations:['native-environment/1: one directional companion, catalog PNG/JPEG sRGB environment; diffuse convolution and GGX roughness mip chain; no local probes or GI.']};
    if(type==='render:reflection-probes' && version==='game-project/10') return {...base,state:'available',scope:'data-and-3d-presentation',limitations:['Explicit native-reflection-probes/1 and catalog/5. Static versioned HDR captures; changed or missing contributors require recapture. No dynamic reflection capture.']};
    if(['render:camera-exposure','render:exposure-zone'].includes(type) && version==='game-project/10') return {...base,state:'available',scope:'data-and-3d-presentation',limitations:['Explicit native-camera-exposure/1; finite world-space zones and GPU adaptation. Cannot coexist with manual camera imaging. No HDR monitor qualification.']};
    if(type==='render:camera-imaging' && version==='game-project/10') return {...base,state:'available',scope:'data-and-3d-presentation',limitations:['native-camera-imaging/1; bounded manual exposure and Reinhard; 3D scene only, 2D/UI unchanged. No automatic exposure or HDR monitor output.']};
    if (type === 'render:burst3d' && (version === 'game-project/9' || version === 'game-project/10'))
      return {...base,state:'available',scope:'data-and-3d-presentation',qualification:'NOT_EVALUATED',limitations:[
        'Explicit native-burst3d/4 with exact engine descriptor; older descriptors require migration. 16 emitters / 256 reserved instances, committed 60 Hz time, deterministic curves, directional sprites, frame mixing and scene lighting. detachOnTrigger captures world affine before display coalescing; maxBursts bounds overlapping emissions with oldest recycling. count*maxBursts <=16. Detached mode rejects worldSpace and co-located lights. startTick=-1 cancels; detached history clears on recreation. Ordinary re-trigger replaces; this is not a reliable gameplay event queue.',
        'Mesh surface uses authored GLB BLEND for fading. Unlit alpha/additive sprite surfaces use a texture and up to 8x8/64 atlas frames, mesh/billboard/world-Y axial facing. Ordinary permission-checked writeField/writeBatch triggers the first visible commit with context.tick+1. No animation, LOD, material override, GPU particle simulation or performance qualification.',
      ]};
    if (['render:day-night','render:night-light'].includes(type) && version === 'game-project/10')
      return {...base,state:'available',scope:'data-and-3d-presentation',qualification:'NOT_EVALUATED',limitations:['Explicit native-day-night/1 on the sole directional owner and native-night-light/1 on existing point lights; committed Tick clock, bounded orbit, shared analytic sky/reflection and dusk dimming. Four point lights remain the limit.','Matching native Player15 only; disabled settings validate, image environment conflicts reject. Visual cycle, not calendar/weather, physical atmosphere, full GI or performance qualification.']};
    if (type === 'render:weather' && version === 'game-project/10')
      return {...base,state:'available',scope:'data-and-3d-presentation',qualification:'NOT_EVALUATED',limitations:['native-weather/1 requires the same enabled day/night directional owner and matching Player15. Clear/overcast/rain/cycle derive from committed Tick; local GPU rain is bounded to4096 drops, with shared sky/reflections and surface wetting/drying.','Visual only: no gameplay climate, accumulated water, indoor roof-height occlusion, snow or rain audio. Unchanged resource/light budgets; no stable60Hz qualification.']};
    if (type === 'render:stream-cell' && version === 'game-project/10')
      return {...base,state:'available',scope:'data-and-3d-presentation',qualification:'NOT_EVALUATED',limitations:['Explicit native-static-stream-cell/1; at most256 cells/4096 static mesh members; committed primary camera and world AABB with load/unload hysteresis. Inactive cells skip mesh decode/upload, final resource leases retire; shared versions remain protected.','Authoritative ECS, collision, production and source metadata remain resident. No entity/physics/navigation streaming, no stable60Hz qualification.']};
    if (type === 'render:mesh-lod')
      return { ...base, state: 'available', scope: 'data-and-3d-presentation', qualification: 'NOT_EVALUATED', limitations: [
        'Explicit native-static-mesh-lod/1 component in selected project9/10: two distinct hash-bound static OBJ/GLB resources. Primary3D committed camera distance selects near mesh or farMesh at the declared distance boundary.',
        'One enabled static mesh per object, no animated mesh or bone LOD compatibility. Mask/data textures require both levels to be UV GLB. Discovery does not establish GPU, resource reuse or performance acceptance.',
      ] };
    if (NATIVE_RENDER3D_TYPES.some((t) => t === type))
      return {
        ...base,
        state: 'available',
        scope: 'data-and-3d-presentation',
        limitations: [
          (version === 'game-project/9' || version === 'game-project/10')
            ? 'Explicit rendering1: primitive cube, opaque material tint and roughness; OBJ/static GLB and PNG/JPEG use the admitted resource catalog. Selected single/scene packages use /11 and /12.'
            : 'Explicit /7 3D or /8 mixed scenes: affine Camera3D, primitive cube, opaque material tint and roughness. OBJ/static GLB meshes use a selected resource catalog; PNG/JPEG material textures require native-resource-catalog/3 and Player /9 or scene envelope /10.',
          'Mesh and image references require stable IDs, matching kinds, project-relative paths and content hashes. Metadata admission does not certify decoded content, residency or performance. Material resources, other primitives and general transparency require pending adapters; selected point lights have their own explicit subset.',
          'Selection is not scene validation, performance or release qualification.',
        ],
      };
    if (type === 'render:point-light')
      return {
        ...base,
        state: 'available',
        scope: 'data-and-3d-presentation',
        limitations: [
          'Explicit project /9 rendering1 only. At most4 finite-radius point lights, opaque color, intensity0..16 and radius<=100 positive normal f32; no point shadows or ambient contribution.',
          'Position derives from committed world affine transforms. Ordinary declared SDK writes use registry4 field constraints. Discovery does not establish rendered pixels, complete R15 feature support or frame/performance qualification.',
        ],
      };
    if (type === 'render:directional-light')
      return {
        ...base,
        state: 'available',
        scope: 'data-and-3d-presentation',
        limitations: [
          'Explicit project /9 rendering1 only. One visible/enabled directional, full affine normalized direction, opaque color, intensity0..16 and ambient0..1. Five engine-owned registry4 fields; generic permission-checked SDK writes.',
          'Selected shadow toggle uses1024 depth,3x3 PCF, near0.1/far100 and0.001-meter bias through the explicitly mapped existing DTO. Directional selection uses kind rather than array position. Cube/OBJ and existing GLB depth adapters are connected; source evidence currently uses two opaque cubes. Alpha-mask and full material/source variants require separate evidence.',
          'Discovery is not full512/32/600-frame, editor/AI template, resource-residency or performance qualification.',
        ],
      };
    if (type === 'render:sprite2d')
      return {
        ...base,
        state: 'available',
        scope: 'data-and-2d-presentation',
        limitations: [
          'Explicit project /9 rendering1 pure2D subset: strict pixel atlas rectangles, decoded PNG/JPEG bounds, full affine/pivot, nearest/linear and linear RGBA tint. Actual admitted image IDs bind the registry4 texture enum.',
          'Player and Studio pure2D source path verified at64 sprites. Mixed2D/3D Studio sprite composition is explicitly unavailable. No full600-frame CPU/GPU/input or cold64-image qualification; editor registration and AI template delivery remain separate.',
        ],
      };
    const visual = [
      'core:transform2d',
      'render:camera2d',
      'render:shape2d',
    ].includes(type);
    return {
      ...base,
      state: 'available',
      scope: visual ? 'data-and-2d-presentation' : 'data',
      limitations: visual
        ? [
            'This component uses the 2D presentation group; Shape2D supports rectangles only.',
            [
              'game-project/5',
              'game-project/6',
              'game-project/7',
              'game-project/8',
              'game-project/9',
        'game-project/10',
            ].includes(version ?? '')
              ? 'Object hierarchy, activation and invertible affine cameras follow the /5 contract.'
              : 'Flat enabled objects only; hierarchy and activation require /5.',
            'Selection is not scene validation or performance qualification.',
          ]
        : [
            'Stored component data only; no additional engine behavior is implied.',
          ],
    };
  };
}
