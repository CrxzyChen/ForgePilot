type Images = Map<string, HTMLImageElement>;

function retire(image: HTMLImageElement) {
  image.onload = null;
  image.onerror = null;
  image.removeAttribute('src');
  // Clearing an off-DOM src can leave Blink's viewport listener registered.
  // A real removal notification retires that native owner without attaching
  // the privately owned decoder to the visible document.
  image.ownerDocument.createDocumentFragment().appendChild(image);
  image.remove();
}

/** Rebind callbacks to the current snapshot; retired renders cannot redraw later. */
export function bindViewportImages(
  images: Images,
  sources: Readonly<Record<string, string>>,
  onChange: () => void,
  create: () => HTMLImageElement = () => new Image(),
) {
  let active = true;
  const bindings = new Map<HTMLImageElement, () => void>();
  for (const [path, image] of images) {
    if (!Object.hasOwn(sources, path) || image.src !== sources[path]) {
      retire(image);
      images.delete(path);
    }
  }
  for (const [path, source] of Object.entries(sources)) {
    let image = images.get(path);
    const start = !image;
    if (!image) {
      image = create();
      images.set(path, image);
    }
    const current = image;
    const notify = () => {
      if (active && images.get(path) === current) onChange();
    };
    image.onload = notify;
    image.onerror = notify;
    bindings.set(image, notify);
    if (start) image.src = source;
  }
  return () => {
    active = false;
    for (const [image, notify] of bindings) {
      if (image.onload === notify) image.onload = null;
      if (image.onerror === notify) image.onerror = null;
    }
  };
}

export function retryFailedViewportImages(images: Images) {
  for (const [path, image] of images) {
    if (image.complete && (!image.naturalWidth || !image.naturalHeight)) {
      retire(image);
      images.delete(path);
    }
  }
}

export function disposeViewportImages(images: Images) {
  for (const image of images.values()) retire(image);
  images.clear();
}
