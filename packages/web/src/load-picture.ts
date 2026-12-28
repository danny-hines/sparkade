/** Load and decode one of a game's pictures, asking for leave to read its
 * pixels. On a kiosk the pictures come from the page's own server, but on the
 * website they are stored on another host: without `crossOrigin` the browser
 * shows such a picture yet refuses a game that measures it or draws it in 3D. */
export async function loadPicture(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}
