import {parseRenderingFeatures} from '../resource-validation/rendering-features.ts';
import { ProjectError } from '../contracts/project.ts';
import { nativeAudioSelection } from './native-audio.ts';
import { nativeUiCatalogSelection } from './native-ui-catalog.ts';

/** Selected source family only; source content and host delivery are separate admission. */
export function nativeProjectPresentationSelection(
  version: unknown,
  ui: unknown,
  audio: unknown,
  renderingFeatures?: unknown,
  network?: import('../contracts/network-session.ts').NetworkDefinition,
) {
  const features=renderingFeatures===undefined?undefined:parseRenderingFeatures(renderingFeatures,version);
  const selectedUi = nativeUiCatalogSelection(ui);
  const selectedAudio = nativeAudioSelection(audio, version);
  if (version === 'game-project/10') {
    if (selectedUi && selectedUi.version !== 'native-ui-catalog/5' && selectedUi.version !== 'native-ui-catalog/6')
      throw new ProjectError(
        'NATIVE_UI_CATALOG_INVALID',
        'Project10 UI requires catalog5/document2.',
      );
    if (!selectedUi && !selectedAudio && !features && !network)
      throw new ProjectError(
        'NATIVE_PROJECT_VERSION',
        'Project10 requires an explicit modern UI, audio, rendering or networking contract.',
      );
  } else if (selectedUi?.version === 'native-ui-catalog/5' || selectedUi?.version === 'native-ui-catalog/6') {
    throw new ProjectError(
      'NATIVE_UI_CATALOG_INVALID',
      'Catalog5 requires project10.',
    );
  }
  return { ui: selectedUi, audio: selectedAudio };
}
