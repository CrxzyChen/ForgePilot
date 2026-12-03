import { ProjectError } from '../contracts/project.ts';

/** Authoring edits describe an initial voice, never a captured running clock. */
export function validateNativeAudioVoiceAuthoring(
  data: Record<string, unknown>,
): void {
  const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
  for (const [field, value] of Object.entries(data)) {
    const valid =
      field === 'schemaVersion'
        ? value === 'native-audio-voice/1'
        : ['anchorTick', 'positionUnits', 'playSequence'].includes(field)
          ? value === 0
          : field === 'volume'
            ? typeof value === 'number' &&
              Number.isFinite(value) &&
              value >= 0 &&
              value <= 1
            : ['voiceId', 'clipId', 'busId'].includes(field)
              ? typeof value === 'string' &&
                value.length <= 256 &&
                semantic.test(value)
              : true;
    if (!valid)
      throw new ProjectError(
        'NATIVE_AUDIO_AUTHORING_INVALID',
        `Invalid initial audio:voice.${field}; use the installed native audio source and zero initial clock.`,
      );
  }
}
