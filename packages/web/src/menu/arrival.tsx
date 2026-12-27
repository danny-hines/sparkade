// The end of the dive into the menu's machine, over the building screen:
// what was on the machine's screen now fills the cabinet's, until what it
// showed is really there.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { RoomKind } from '../loading-room/feed';
import { PARTS, loadMenuArt, roomStill } from './art';

/** A room opens from black; its picture is how it looks after this. */
const OPENING_MS = 650;
const FADE_MS = 260;
/** Whatever happens, the picture does not stay longer than this. */
const LONGEST_MS = 9000;

async function draw(ctx: CanvasRenderingContext2D, arrival: RoomKind | 'list'): Promise<void> {
  if (arrival !== 'list') {
    ctx.drawImage(await roomStill(arrival), 0, 0, 1024, 600);
    return;
  }
  const { parts } = await loadMenuArt();
  const plan = PARTS.blueprint;
  const cog = PARTS.cog;
  const size = (cog.w * 1024) / plan.w;
  ctx.drawImage(parts, plan.x, plan.y, plan.w, plan.h, 0, 0, 1024, 600);
  ctx.drawImage(parts, cog.x, cog.y, cog.w, cog.h, 512 - size / 2, 300 - size / 2, size, size);
}

export function ArrivalCover(props: {
  arrival: RoomKind | 'list';
  /** What has come up under the picture. */
  there: 'room' | 'list' | null;
}): ComponentChildren {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [gone, setGone] = useState(false);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) draw(ctx, props.arrival).catch(() => setGone(true));
  }, []);
  useEffect(() => {
    let fade: Animation | undefined;
    const timer = setTimeout(
      () => {
        fade = canvas.current?.animate(
          { opacity: [1, 0] },
          { duration: FADE_MS, fill: 'forwards' },
        );
        if (fade) fade.onfinish = () => setGone(true);
        else setGone(true);
      },
      props.there === 'room' ? OPENING_MS : props.there === 'list' ? 0 : LONGEST_MS,
    );
    return () => {
      clearTimeout(timer);
      fade?.cancel();
    };
  }, [props.there]);
  return gone ? null : (
    <canvas ref={canvas} class="menu-arrival" width={1024} height={600} aria-hidden="true" />
  );
}
