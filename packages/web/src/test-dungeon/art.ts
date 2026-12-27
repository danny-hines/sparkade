// Loads the test dungeon's own painted art, which ships with the shell (made by
// scripts/test-dungeon-art.mts). All of it is there before the dungeon opens; a
// file that will not load rejects, and there is no test dungeon.
import type { TestDungeonArt } from '@sparkade/archetypes';
import type { Adventure2Idea, Adventure2Prop, Adventure2Sheet } from '@sparkade/shared';
import { decode } from '../loading-room/pictures';
import { sheetCanvas } from '../loading-room/sheets';
import about from './art/art.json';
import blueprintUrl from './art/blueprint.webp';
import clothUrl from './art/cloth.webp';
import floorUrl from './art/floor.webp';
import gearUrl from './art/gear.webp';
import robotActUrl from './art/robot-act.webp';
import robotHookUrl from './art/robot-hook.webp';
import robotWalkUrl from './art/robot-walk.webp';
import scrapUrl from './art/scrap.webp';

const SHEETS = {
  heroWalk: robotWalkUrl,
  heroAct: robotActUrl,
  heroHook: robotHookUrl,
  foe1: scrapUrl,
} as const;
const listed = about as unknown as {
  sheets: Record<keyof typeof SHEETS, Adventure2Sheet>;
  props: Partial<Record<Adventure2Prop, { x: number; y: number; w: number; h: number }>>;
};
/** The lamps of the workshop, and the ink of its blueprint. */
const GLOW = ['#ffb347', '#8fd4ff'] as const;

type Common = Omit<TestDungeonArt, 'grounds'> & { floor: HTMLCanvasElement };
let loading: Promise<Common> | null = null;

const load = (url: string) => decode(url).then(sheetCanvas);

/** What both kinds of the dungeon have, loaded once and kept until it is
 * released; a failed load is tried again. */
export function loadDungeonArt(): Promise<Common> {
  loading ??= loadAll().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
/** Let the art go. A dungeon that is open keeps what it has. */
export function releaseDungeonArt(): void {
  loading = null;
}

async function loadAll(): Promise<Common> {
  const names = Object.keys(SHEETS) as (keyof typeof SHEETS)[];
  const [gear, cloth, floor, ...sheets] = await Promise.all(
    [gearUrl, clothUrl, floorUrl, ...names.map((name) => SHEETS[name])].map(load),
  );
  const figures: TestDungeonArt['figures'] = Object.fromEntries(
    names.map((name, n) => [name, { ...listed.sheets[name], image: sheets[n]! }]),
  );
  return {
    glow: GLOW,
    figures: { ...figures, foe2: figures.foe1! },
    props: Object.fromEntries(
      Object.entries(listed.props).map(([name, cut]) => [name, { ...cut, image: gear! }]),
    ),
    cloth: cloth!,
    floor: floor!,
  };
}

/** The art for one dungeon, which uses it up: the robot's memory is given back
 * once it has changed, so another dungeon loads all of it again. */
export async function takeDungeonArt(idea: Adventure2Idea): Promise<TestDungeonArt> {
  const [{ floor, ...art }, blueprint] = await Promise.all([
    loadDungeonArt(),
    idea === 'worlds' ? load(blueprintUrl) : null,
  ]);
  releaseDungeonArt();
  return {
    ...art,
    grounds: [[floor, blueprint]],
    floorsGone() {
      for (const canvas of [floor, blueprint]) if (canvas) canvas.width = canvas.height = 0;
    },
  };
}
