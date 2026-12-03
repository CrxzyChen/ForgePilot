import assert from 'node:assert/strict';
import { bindViewportImages, disposeViewportImages, retryFailedViewportImages } from '../studio/electron/renderer/viewport-image-cache.ts';

class TestImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false;
  naturalWidth = 0;
  naturalHeight = 0;
  src = '';
  removed = false;
  inFragment = false;
  ownerDocument = {
    createDocumentFragment: () => ({
      appendChild: (image: TestImage) => {
        assert.equal(image, this);
        assert(image.removed, 'Cancel the source before native retirement.');
        image.inFragment = true;
      },
    }),
  };
  remove() {
    assert(this.inFragment);
    this.inFragment = false;
  }
  removeAttribute(name: string) {
    assert.equal(name, 'src');
    this.src = '';
    this.removed = true;
  }
}
const created: TestImage[] = [];
const create = () => {
  const image = new TestImage();
  created.push(image);
  return image as unknown as HTMLImageElement;
};
const images = new Map<string, HTMLImageElement>();
let oldDraws = 0,
  currentDraws = 0;
const releaseOld = bindViewportImages(
  images,
  { a: 'data:image/png;base64,first' },
  () => oldDraws++,
  create,
);
const first = created[0],
  lateOld = first.onload!;
first.onload!();
assert.equal(oldDraws, 1);
releaseOld();
const releaseCurrent = bindViewportImages(
  images,
  { a: 'data:image/png;base64,first' },
  () => currentDraws++,
  create,
);
assert.equal(
  created.length,
  1,
  'Snapshot change reuses the decoder but replaces its callback.',
);
lateOld();
assert.equal(oldDraws, 1);
first.complete = true;
first.onerror!();
assert.equal(currentDraws, 1, 'Decoder errors notify the current draw.');
const lateFailure = first.onerror!;
retryFailedViewportImages(images);
assert.equal(images.size, 0);
assert(first.removed);
lateFailure();
assert.equal(currentDraws, 1, 'Retired decoder cannot redraw.');
const releaseRetry = bindViewportImages(
  images,
  { a: 'data:image/png;base64,first', b: 'data:image/png;base64,second' },
  () => currentDraws++,
  create,
);
assert.equal(created.length, 3);
const ready = created[1];
ready.complete = true;
ready.naturalWidth = ready.naturalHeight = 2;
retryFailedViewportImages(images);
assert.equal(images.size, 2, 'Retry retains ready and still-loading images.');
releaseCurrent();
assert(
  ready.onload,
  'Cleanup from an old subscription must not detach new listeners.',
);
ready.onload!();
assert.equal(currentDraws, 2);
releaseRetry();
const releaseFinal = bindViewportImages(
  images,
  { a: 'data:image/png;base64,replacement' },
  () => currentDraws++,
  create,
);
assert(ready.removed && created[2].removed);
assert.equal(images.size, 1);
const lateFinal = created[3].onload!;
disposeViewportImages(images);
lateFinal();
assert.equal(currentDraws, 2);
assert.equal(images.size, 0);
releaseFinal();
console.log(
  'PASS viewport image error notifications, current-snapshot callbacks, explicit retry, loading retention, source replacement and disposal.',
);
