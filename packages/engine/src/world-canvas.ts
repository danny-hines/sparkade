// A game that draws its world in 3D has a canvas of its own for it. Copying
// that canvas into the game's cost the Pi 3 half its speed, so it lies under
// the game's canvas in the page instead, exactly as large, wherever the page
// has put that one.
export class WorldCanvas {
  private shown: HTMLCanvasElement | null = null;
  private sizes: ResizeObserver | null = null;
  private before = { position: '', background: '' };

  constructor(private over: HTMLCanvasElement) {}

  /** Lays `under` beneath the game's canvas, in place of any there; null takes
   * it away. Cheap to call every frame. */
  show(under: HTMLCanvasElement | null): void {
    if (under === this.shown) return;
    const { over } = this;
    this.shown?.remove();
    this.sizes?.disconnect();
    this.sizes = null;
    if (!this.shown)
      this.before = { position: over.style.position, background: over.style.background };
    this.shown = under;
    if (!under || !over.parentElement) {
      over.style.position = this.before.position;
      over.style.background = this.before.background;
      return;
    }
    // Of two placed elements the later one in the page is on top.
    if (getComputedStyle(over).position === 'static') over.style.position = 'relative';
    over.style.background = 'transparent';
    under.setAttribute('aria-hidden', 'true');
    over.parentElement.insertBefore(under, over);
    const fit = () => {
      const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = over;
      under.style.cssText = `position:absolute;left:${offsetLeft}px;top:${offsetTop}px;width:${offsetWidth}px;height:${offsetHeight}px;margin:0;max-width:none;max-height:none;border:0;transform:none;image-rendering:auto;pointer-events:none`;
    };
    fit();
    if (typeof ResizeObserver !== 'undefined') {
      this.sizes = new ResizeObserver(fit);
      this.sizes.observe(over);
      this.sizes.observe(over.parentElement);
    }
  }
}
