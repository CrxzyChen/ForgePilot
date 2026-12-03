/* Test-only tap. Connected in parallel; the production destination stays intact. */
class SignalCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capture = null;
    this.port.onmessage = ({ data }) => {
      if (this.capture) throw Error('Overlapping capture');
      this.capture = {
        id: data.id,
        skip: data.skip,
        samples: new Float32Array(data.frames),
        offset: 0,
        firstFrame: null,
      };
    };
  }
  process(inputs, outputs) {
    const capture = this.capture;
    if (!capture) return true;
    const frames = outputs[0][0].length;
    const channel = inputs[0]?.[0];
    for (
      let i = 0;
      i < frames && capture.offset < capture.samples.length;
      i++
    ) {
      if (capture.skip > 0) {
        capture.skip--;
        continue;
      }
      if (capture.firstFrame === null) capture.firstFrame = currentFrame + i;
      capture.samples[capture.offset++] = channel?.[i] ?? 0;
    }
    if (capture.offset === capture.samples.length) {
      this.port.postMessage(
        {
          id: capture.id,
          firstFrame: capture.firstFrame,
          rate: sampleRate,
          samples: capture.samples,
        },
        [capture.samples.buffer],
      );
      this.capture = null;
    }
    return true;
  }
}
registerProcessor('r10-signal-capture', SignalCapture);
