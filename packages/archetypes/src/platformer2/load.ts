// Browser-side loading of a hero sheet. A made character has layers (body,
// head, near arm); they are composited once here, so play draws one image.
// Compositing only draws; it never reads pixels back.

export function loadHeroImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

/** Draw the layers, bottom first, into one canvas the size of the first. */
export function compositeHeroLayers(layers: readonly CanvasImageSource[]): CanvasImageSource {
  if (layers.length === 1) return layers[0]!;
  const first = layers[0] as { width: number; height: number };
  const canvas = document.createElement('canvas');
  canvas.width = first.width;
  canvas.height = first.height;
  const ctx = canvas.getContext('2d')!;
  for (const layer of layers) ctx.drawImage(layer, 0, 0);
  return canvas;
}

export async function loadHeroSheet(sources: readonly string[]): Promise<CanvasImageSource> {
  return compositeHeroLayers(await Promise.all(sources.map(loadHeroImage)));
}
