export function createBuffer(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

export function readPixels(image, x = 0, y = 0, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas = createBuffer(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, -x, -y);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;
  return pixels;
}

export function pixelRect(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), width, height);
}

// A mobile browser can reject decode() even when its load event supplies a usable image.
// Accept an existing DOM image (the table or home painting) or a new texture URL.
export function loadGameImage(source, width, height) {
  const image = typeof source === 'string' ? new Image() : source;
  return new Promise((resolve, reject) => {
    let retried = false;
    function failed() {
      const url = new URL(image.src);
      if (!retried) {
        retried = true;
        url.searchParams.set('retry', Date.now());
        image.src = url.href;
        return;
      }
      image.onload = image.onerror = null;
      reject(new Error(`Could not load image ${url.pathname} (${image.naturalWidth}x${image.naturalHeight})`));
    }
    function loaded() {
      if (!image.naturalWidth || !image.naturalHeight || (width && image.naturalWidth !== width)
        || (height && image.naturalHeight !== height)) return failed();
      image.onload = image.onerror = null;
      resolve(image);
    }
    image.onload = loaded;
    image.onerror = failed;
    if (typeof source === 'string') image.src = source;
    else if (image.complete) loaded();
  });
}
