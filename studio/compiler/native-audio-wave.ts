import { ProjectError } from '../contracts/project.ts';

/** Cold-path header metadata only. Player/device admission still fully decodes. */
export function nativeAudioWaveMetadata(bytes: Buffer) {
  const { sampleRate, channels, frames, decodedBytes } = waveContainer(bytes);
  return { sampleRate, channels, frames, decodedBytes };
}

function waveContainer(bytes: Buffer) {
  const fail = (): never => {
    throw new ProjectError(
      'NATIVE_AUDIO_WAVE_INVALID',
      'Expected bounded PCM RIFF/WAVE with complete frames.',
    );
  };
  if (
    bytes.length < 12 ||
    bytes.length > 25 * 1024 * 1024 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WAVE' ||
    bytes.readUInt32LE(4) + 8 !== bytes.length
  )
    fail();
  let offset = 12,
    sampleRate = 0,
    channels = 0,
    align = 0,
    dataSize: number | undefined,
    dataOffset = 0,
    sampleBits = 0,
    sampleCodec = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) fail();
    const tag = bytes.toString('ascii', offset, offset + 4),
      size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8,
      end = start + size;
    if (end > bytes.length) fail();
    if (tag === 'fmt ') {
      if (sampleRate || size < 16) fail();
      let codec = bytes.readUInt16LE(start);
      channels = bytes.readUInt16LE(start + 2);
      sampleRate = bytes.readUInt32LE(start + 4);
      const byteRate = bytes.readUInt32LE(start + 8),
        bits = bytes.readUInt16LE(start + 14);
      align = bytes.readUInt16LE(start + 12);
      if (codec === 65534) {
        if (
          size < 40 ||
          bytes.readUInt16LE(start + 16) !== 22 ||
          bytes.readUInt16LE(start + 18) !== bits ||
          bytes.subarray(start + 28, start + 40).toString('hex') !==
            '00001000800000aa00389b71'
        )
          fail();
        codec = bytes.readUInt32LE(start + 24);
      }
      if (
        !(
          (codec === 1 && [8, 16, 24, 32].includes(bits)) ||
          (codec === 3 && [32, 64].includes(bits))
        ) ||
        channels < 1 ||
        channels > 2 ||
        sampleRate < 8000 ||
        sampleRate > 192000 ||
        align !== (channels * bits) / 8 ||
        byteRate !== sampleRate * align
      )
        fail();
      sampleBits = bits;
      sampleCodec = codec;
    } else if (tag === 'data') {
      if (
        !sampleRate ||
        dataSize !== undefined ||
        size === 0 ||
        size % align !== 0
      )
        fail();
      dataSize = size;
      dataOffset = start;
    }
    offset = end + (size % 2);
    if (offset > bytes.length) fail();
  }
  if (dataSize === undefined) fail();
  const frames = dataSize! / align,
    decodedBytes = frames * channels * 4;
  if (frames > sampleRate * 601 || decodedBytes > 64 * 1024 * 1024) fail();
  return {
    sampleRate,
    channels,
    frames,
    decodedBytes,
    dataOffset,
    sampleBits,
    sampleCodec,
  };
}

/** Decode the entire bounded PCM payload on cold admission. No resampling,
 * downmixing, gain, retained cache or device I/O. Output is interleaved f32. */
export function decodeNativeAudioWave(
  bytes: Buffer,
  budget = 64 * 1024 * 1024,
) {
  const wave = waveContainer(bytes);
  if (!Number.isSafeInteger(budget) || budget < 0 || wave.decodedBytes > budget)
    throw new ProjectError(
      'NATIVE_AUDIO_DECODE_BUDGET',
      'Audio decoded output budget exceeded.',
    );
  const samples = new Float32Array(wave.frames * wave.channels);
  const width = wave.sampleBits / 8;
  for (
    let i = 0, offset = wave.dataOffset;
    i < samples.length;
    i++, offset += width
  ) {
    const value =
      wave.sampleCodec === 3
        ? wave.sampleBits === 32
          ? bytes.readFloatLE(offset)
          : bytes.readDoubleLE(offset)
        : wave.sampleBits === 8
          ? (bytes.readUInt8(offset) - 128) / 128
          : bytes.readIntLE(offset, width) / 2 ** (wave.sampleBits - 1);
    const sample = Math.fround(value);
    if (!Number.isFinite(sample))
      throw new ProjectError(
        'NATIVE_AUDIO_WAVE_INVALID',
        'Nonfinite decoded PCM sample.',
      );
    samples[i] = sample;
  }
  return {
    sampleRate: wave.sampleRate,
    channels: wave.channels,
    frames: wave.frames,
    decodedBytes: samples.byteLength,
    samples,
  };
}
