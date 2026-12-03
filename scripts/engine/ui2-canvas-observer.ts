/** Test-owned readback storage. Never request readback-oriented allocation on a
 * product canvas: repeated getImageData changes Chromium's live canvas costs. */
export type Ui2CanvasObserver = { canvas?: HTMLCanvasElement };

export function readObservedCanvasPixels(
  source: HTMLCanvasElement,
  owner: Ui2CanvasObserver,
): ImageData {
  const canvas = owner.canvas ??= document.createElement('canvas');
  if (canvas.width !== source.width || canvas.height !== source.height) {
    canvas.width = source.width;
    canvas.height = source.height;
  }
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw Error('UI_OBSERVER_READBACK_UNAVAILABLE');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export function retireObservedCanvasPixels(owner: Ui2CanvasObserver) {
  if (owner.canvas) {
    owner.canvas.width = 0;
    owner.canvas.height = 0;
  }
  return { width: owner.canvas?.width ?? 0, height: owner.canvas?.height ?? 0 };
}
