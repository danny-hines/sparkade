// platformer2 painted terrain (`platformer2.terrain: painted`): a level's
// ground and platforms painted as ONE picture by an image model, in place of
// the tile art. The level is drawn as plain blocks on flat magenta, cut into
// strips laid one above the other on a black sheet so a long level fills a
// 16:9 picture, handed to the model with the game's world in words, and the
// painted strips are cut back out and joined into one transparent picture of
// the whole level (the game draws it with packages/archetypes/src/platformer/
// painted-terrain.ts; collision stays the level's grid).
//
// A painting is kept only if it held to the blocks (TERRAIN_LIMITS): air left
// clear, blocks painted, walkable tops where they were. A level that cannot
// be laid out at a useful size (a tower), or whose painting fails twice,
// keeps its tiles.
//
// Measured 2026-12-13 with Nano Banana 3 at its default thinking, one try
// each on a 144 by 18 level: 2K (2720 by 1530, 36 pixels a tile) 7 cents and
// 18 s; 4K (5440 by 3060, 72 pixels a tile) 13 cents and 27 s.
import { imageModelProfile } from './image-model-profiles';
import { PAINTED_PLATFORM_PART, PLATFORMER2_BOSS_TERRAIN_INDEX } from '@sparkade/shared';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const PLATFORMER2_TERRAIN_PROMPT_VERSION = 'platformer2-terrain-v5';

/** The look asked for. Painted, and expressly not pixel art: asked for pixel
 * art, the model spends the picture on imitation pixels several real pixels
 * wide (about 3 at 2K, about 8 at 4K), so a tile holds only 9 to 12 of them.
 * Asked for a painting it uses every pixel, and held the outline better
 * (measured 2026-12-13 on the same level: 0.4% of blocks left bare against
 * 1.9%). The game draws the layer smoothed to suit. */
const TERRAIN_STYLE =
  'A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork, sharp small details and smooth shading. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering.';
/** Model calls a level: a painting that fails its checks is asked for once
 * more, then the level keeps its tiles. */
export const PLATFORMER2_TERRAIN_TRIES = 2;

/** The picture a 16:9 answer of each named size really is. */
export const TERRAIN_SIZES = {
  '2K': { width: 2720, height: 1530 },
  '4K': { width: 5440, height: 3060 },
} as const;
export type TerrainSize = keyof typeof TERRAIN_SIZES;
export const TERRAIN_SIZE_IDS = Object.keys(TERRAIN_SIZES) as TerrainSize[];

/** The name a level's paint call goes by in the usage ledger and in a cloud
 * job's steps (0-based level; PLATFORMER2_BOSS_TERRAIN_INDEX is the boss
 * arena). */
export const terrainCallRole = (levelIndex: number): string =>
  levelIndex === PLATFORMER2_BOSS_TERRAIN_INDEX
    ? 'platformer2-terrain-boss'
    : `platformer2-terrain-level-${levelIndex + 1}`;
export const isTerrainRole = (role: string): boolean =>
  /^platformer2-terrain-(level-\d+|boss)$/.test(role);
export const MOCK_TERRAIN_MODEL = 'mock-terrain';

/** Fewer pixels a tile than this is not worth painting (a tile is 64 screen
 * pixels at the game's largest scale). */
export const TERRAIN_MIN_TILE_PX = 24;
/** The most strips a level is cut into. */
const MAX_STRIPS = 3;
/** How far, in columns, a cut may move from an even split to land on a pit. */
const CUT_REACH = 3;
/** Columns each strip is drawn past a cut, so the stretch around the cut is
 * painted twice (twice this many columns) and the two paintings can be joined
 * along the line where they differ least. Butted end to end, the first live
 * game showed a hard line at every cut that was not beside a pit. */
export const TERRAIN_STRIP_OVERLAP = 2;
/** The join keeps this far, as a part of a tile, from either end of the
 * shared stretch: the painter outlines a strip's ends. */
const JOIN_MARGIN = 0.75;
/** The two paintings are mixed over this much of a tile on each side of the
 * join. */
const JOIN_FEATHER = 0.125;
/** A platform's slab, as a part of its tile from the top. */
const SLAB = 0.625;
/** How far past a block's edge painted detail (grass, roots) is kept, as
 * parts of a tile. */
const FRINGE = { top: 0.32, side: 0.125, bottom: 0.19 };
/** Where soft detail standing on a surface (tall grass, leaves) is kept with
 * the outline it was painted with, as parts of a tile: `top` above a walkable
 * top, and at a ledge's end `side` out past it over that same height (grass
 * leaning out over the edge). A painter that draws its surface taller than
 * the fringe is then not cut along a straight line. Below the level of the
 * top, the body of the ground and of a platform is still cut clean at its
 * fringe: wood or earth painted wider than its block would show a ledge
 * where there is nothing to stand on, and faded out it looks blurred. */
const REACH = { top: 0.75, side: 0.3 };
/** How far over its own cell a hazard's tips may show, in tiles: a little way
 * in the open, and in a pit as far as the pit's rim, though never more than
 * `pit`, or `ledge` with a platform right over the pit: an underside painted
 * too thick stays out of it. Forks painted up to the rim came out with their
 * tops cut off in a straight line (2026-12-28). */
const HAZARD_TIPS = { open: 0.3, pit: 1, ledge: 0.7 };
/** How many tiles either side of a hazard its pit's walls are checked. */
const HAZARD_SURROUND = 4;
/** How many ground tiles either side of a hazard are compared with it. */
const HAZARD_BESIDE = 2;
/** Levels a colour channel is sorted into for that comparison. */
const HAZARD_BLEND_BINS = 5;
/** Soft detail that runs on past the reach is faded out over this much of a
 * tile before the cut. */
const REACH_FADE = 0.125;

/** What a kept painting may do, at most. Nano Banana 3 stayed well inside
 * these in every trial (air 0.3 to 1.7, bare 0.4 to 1.9, no tops lost,
 * median 4 sixty-fourths); the model that failed painted 55% of the air. */
export const TERRAIN_LIMITS = {
  /** Percent of the air, past the fringe, that was painted. */
  airPaintedPct: 4,
  /** Percent of the blocks left unpainted. */
  blocksBarePct: 6,
  /** Percent of the walkable tops with no paint within a tile below. */
  topsLostPct: 3,
  /** How far below the line the hero walks on the painted surface may sit
   * (the hero then floats), as the median over the tops in sixty-fourths of
   * a tile. */
  topsLow64ths: 16,
  /** How far above that line it may stand (the hero then stands in it). The
   * one limit a model's profile changes: see `terrainLimits`. */
  topsHigh64ths: 16,
  /** Percent of the platform cells left as the blockout's own blue slab. The
   * game would show a flat blue bar there, so none is allowed. */
  platformsRawPct: 0,
  /** Percent of the hazard cells left as the blockout's stripes or as empty air.
   * The game draws no hazard tile over a painting, so a hazard nobody painted
   * would hurt unseen: none is allowed. */
  hazardsUnpaintedPct: 0,
  /** Percent of the ground around the hazards painted as air. Of 18 trial
   * paintings (2026-12-16) those that kept the pit's shape measured 0 to 3.5,
   * those that widened it into a basin 6.8 to 22.7. */
  hazardPitCutPct: 5,
  /** How alike a hazard and the ground right beside it look, in percent. Of 36
   * trial paintings (2026-12-17) those with a hazard of its own inside the pit
   * measured 3 to 48; those that carried the hazard on over the ground the
   * hero walks on (spikes ten tiles wide for a three-tile hazard), or painted
   * it in the ground's own colours, 73 to 93. */
  hazardBlendPct: 60,
};
export type TerrainLimits = typeof TERRAIN_LIMITS;

/** The limits a painting by `model` (`<provider>:<model id>`) is held to:
 * TERRAIN_LIMITS with what the model's profile says of how tall it paints. */
export function terrainLimits(model: string | null | undefined): TerrainLimits {
  return { ...TERRAIN_LIMITS, topsHigh64ths: imageModelProfile(model).terrain.topsHigh64ths };
}

export interface TerrainLevel {
  tiles: string[];
  legend: Record<string, string>;
  /** The level's entities, in tiles. Only its moving platforms are read: one
   * is painted with the level and cut out for the game to move. */
  entities?: readonly {
    type: string;
    x: number;
    y: number;
    props?: { dx?: number; dy?: number } | undefined;
  }[];
}

/** What the painter is told about the game, in words. */
export interface TerrainWorld {
  title: string;
  tagline: string;
  /** What this level's ground and platforms look like: materials, surface
   * cover and mood, in one sentence (the design's `levelPlan[].look`). The
   * level's name and its gameplay summary are deliberately not sent: a name
   * leaves the painter guessing ("Fern Falls"), and a summary names things
   * that must not be painted (enemies, moving platforms, springs). */
  levelLook?: string;
  /** The game's backdrop family, e.g. `hills`. */
  backdrop?: string;
  palette?: readonly string[];
  /** The picture is the boss arena: a closed room with a wall at each end. */
  arena?: boolean;
}

export interface TerrainLayout {
  /** The picture's size. */
  width: number;
  height: number;
  /** Pixels a tile. */
  tile: number;
  cols: number;
  rows: number;
  /** Each strip's columns (`from` inclusive, `to` exclusive) and where its
   * top left corner sits in the picture. Neighbours share the columns either
   * side of their cut (see TERRAIN_STRIP_OVERLAP). */
  strips: { from: number; to: number; x: number; y: number }[];
}

export interface TerrainChecks {
  airPaintedPct: number;
  blocksBarePct: number;
  topsLostPct: number;
  /** The median distance of a painted top from its block's, either way, in
   * sixty-fourths of a tile. Recorded; the two below are what is judged. */
  topOffsetMedian64ths: number;
  /** The median of how far below its block's top the paint starts (0 for a
   * top painted at or above it). */
  topsLow64ths: number;
  /** The median of how far above its block's top the paint stands (0 for a
   * top painted at or below it). */
  topsHigh64ths: number;
  /** Percent of the platform cells still the blockout's flat blue. */
  platformsRawPct: number;
  /** Percent of the hazard cells with no hazard painted in them: still the
   * blockout's stripes, or left as empty air. 0 for a level with none. */
  hazardsUnpaintedPct: number;
  /** Percent of the ground beside and under the hazards (four tiles either
   * side, the rows from the pit's air to under its floor) painted as air: a
   * pit drawn wider than it is, so the picture shows a drop, and the hazard,
   * where the hero in fact walks. 0 for a level with no hazard. */
  hazardPitCutPct: number;
  /** How alike the worst hazard and the ground beside it look: the share of
   * their colours they have in common, in percent, taken for the ground cells
   * up to two tiles to each side of the hazard, in its own row, and the
   * higher of the two sides. High when the hazard was painted on past its
   * cells over the ground, or cannot be told from the ground. 0 for a level
   * with no hazard. */
  hazardBlendPct: number;
}

const FULL_SOLIDS = new Set(['solid', 'ice', 'conveyorLeft', 'conveyorRight']);

/** The level as the painter sees it: `#` ground, `=` a platform, `!` a
 * hazard, `.` air. Ice and conveyors are ground (the game draws their marks
 * over it). Hazards are painted with the level (from prompt v5; the game then
 * draws no hazard tile over a painting, see `paintedTerrainHasHazards`);
 * checkpoints and everything else are air (the game draws those itself).
 *
 * A hazard is its own cells and no more: the floor of a pit, one tile deep,
 * with the pit's air left open over it. Handing the painter the pit as well
 * (tried 2026-12-16) made hazards two tiles deep with tips over the rim,
 * taller than the hero: "way too big". */
export function terrainCells(level: TerrainLevel): string[] {
  return level.tiles.map((row) =>
    [...row]
      .map((ch) => {
        const kind = level.legend[ch];
        return kind && FULL_SOLIDS.has(kind)
          ? '#'
          : kind === 'platform'
            ? '='
            : kind === 'hazard'
              ? '!'
              : '.';
      })
      .join(''),
  );
}

/** Where a level is best cut near `near`: beside a pit (a column with no
 * terrain), where one strip's ground cannot be seen to differ from the
 * next's, else at a step in the ground, else at `near` itself. */
function cutNear(cells: string[], near: number): number {
  const cols = cells[0]!.length;
  const empty = (x: number) => cells.every((row) => row[x] === '.');
  const top = (x: number) => cells.findIndex((row) => row[x] === '#');
  const rank = (x: number): number =>
    empty(x - 1) || empty(x) ? 0 : top(x - 1) !== top(x) ? 1 : 2;
  let best = near;
  for (let reach = 1; reach <= CUT_REACH; reach++)
    for (const x of [near - reach, near + reach])
      if (x > 0 && x < cols && rank(x) < rank(best)) best = x;
  return best;
}

/** How a level is laid out in a picture of this size: the number of strips
 * that gives the most pixels a tile, each strip centred, a black row between
 * strips and at least half a tile of black around them. Null when even the
 * best is under TERRAIN_MIN_TILE_PX (a tower level) or the level is empty. */
export function terrainLayout(cells: string[], size: TerrainSize): TerrainLayout | null {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  if (!rows || !cols || cells.some((row) => row.length !== cols)) return null;
  const { width, height } = TERRAIN_SIZES[size];
  let best: TerrainLayout | null = null;
  for (let count = 1; count <= MAX_STRIPS; count++) {
    const cuts = [0];
    for (let i = 1; i < count; i++)
      cuts.push(Math.max(cuts.at(-1)! + 1, cutNear(cells, Math.round((i * cols) / count))));
    cuts.push(cols);
    if (cuts.some((cut, i) => i > 0 && cut <= cuts[i - 1]!)) continue;
    // What each strip shows: its own columns and a few of each neighbour's.
    const shown = cuts.slice(1).map((to, i) => ({
      from: i === 0 ? 0 : Math.max(0, cuts[i]! - TERRAIN_STRIP_OVERLAP),
      to: i === count - 1 ? cols : Math.min(cols, to + TERRAIN_STRIP_OVERLAP),
    }));
    const widest = Math.max(...shown.map((strip) => strip.to - strip.from));
    const tall = count * rows + (count - 1);
    const tile = Math.floor(Math.min(width / (widest + 1), height / (tall + 1)));
    if (tile < TERRAIN_MIN_TILE_PX || (best && tile <= best.tile)) continue;
    const y0 = Math.round((height - tall * tile) / 2);
    best = {
      width,
      height,
      tile,
      cols,
      rows,
      strips: shown.map(({ from, to }, i) => ({
        from,
        to,
        x: Math.round((width - (to - from) * tile) / 2),
        y: y0 + i * (rows + 1) * tile,
      })),
    };
  }
  return best;
}

/** The blockout's hazard marking: yellow and dark diagonal stripes. A flat
 * colour decides what the painter makes of the hazard (a red block came back
 * as red lava on every level, an ice cave included); warning stripes say
 * danger and nothing about what it is made of. */
const HAZARD_YELLOW = '#ffd400';
const HAZARD_DARK = '#202020';

/** The picture handed to the model: black sheet, magenta air, grey ground
 * with a pale band along its walkable tops, blue platform slabs, hazards in
 * warning stripes. */
export async function terrainBlockPicture(cells: string[], layout: TerrainLayout): Promise<Buffer> {
  const { tile } = layout;
  const band = Math.round(tile * 0.19);
  const slab = Math.round(tile * SLAB);
  const stripe = Math.max(3, Math.round(tile / 5));
  let shapes = '';
  for (const strip of layout.strips) {
    shapes += `<rect x="${strip.x}" y="${strip.y}" width="${(strip.to - strip.from) * tile}" height="${layout.rows * tile}" fill="#ff00ff"/>`;
    cells.forEach((row, ty) => {
      for (let tx = strip.from; tx < strip.to; tx++) {
        const ch = row[tx];
        if (ch !== '#' && ch !== '=' && ch !== '!') continue;
        // One rectangle for each run of the same block along the row.
        let end = tx;
        while (end + 1 < strip.to && row[end + 1] === ch) end++;
        const x = strip.x + (tx - strip.from) * tile;
        const y = strip.y + ty * tile;
        const w = (end - tx + 1) * tile;
        shapes +=
          ch === '#'
            ? `<rect x="${x}" y="${y}" width="${w}" height="${tile}" fill="#7a7a7a"/>`
            : ch === '!'
              ? `<rect x="${x}" y="${y}" width="${w}" height="${tile}" fill="url(#hazard)"/>`
              : `<rect x="${x}" y="${y}" width="${w}" height="${slab}" fill="#2f6bff"/>`;
        if (ch === '#')
          for (let cx = tx; cx <= end; cx++)
            // No walking surface under ground or under a hazard, nor along
            // the picture's top row (a wall that runs on up out of view).
            if (ty > 0 && !'#!'.includes(cells[ty - 1]?.[cx] ?? '.'))
              shapes += `<rect x="${strip.x + (cx - strip.from) * tile}" y="${y}" width="${tile}" height="${band}" fill="#d0d0d0"/>`;
        tx = end;
      }
    });
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" shape-rendering="crispEdges"><defs><pattern id="hazard" width="${stripe * 2}" height="${stripe * 2}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${stripe * 2}" height="${stripe * 2}" fill="${HAZARD_YELLOW}"/><rect width="${stripe}" height="${stripe * 2}" fill="${HAZARD_DARK}"/></pattern></defs><rect width="100%" height="100%" fill="#000000"/>${shapes}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const clean = (value: string | undefined, max: number): string =>
  (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The instruction sent with the block picture. */
export function terrainPrompt(world: TerrainWorld, layout: TerrainLayout, hazards = false): string {
  const strips = layout.strips.length;
  const count = ['', 'ONE STRIP', 'TWO SEPARATE STRIPS', 'THREE SEPARATE STRIPS'][strips]!;
  const where = [
    `${clean(world.title, 80)}: ${clean(world.tagline, 120)}`,
    world.levelLook
      ? `The look of this ${world.arena ? 'room' : 'stage'}: ${clean(world.levelLook, 240).replace(/[.\s]+$/, '')}.`
      : '',
    world.backdrop ? `Environment family: ${clean(world.backdrop, 80)}.` : '',
    world.palette?.length ? `The game's colours: ${world.palette.slice(0, 16).join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return [
    strips === 1
      ? 'The attached picture is the collision blockout of a side-scrolling platformer level, seen exactly side-on, as one strip on a black sheet.'
      : `The attached picture is the collision blockout of a side-scrolling platformer level, seen exactly side-on. The level is too long for one row, so it is shown as ${count}, one above the other, on a black sheet: each strip carries on from the strip above it, and begins by showing that strip's last ${2 * TERRAIN_STRIP_OVERLAP} columns again, so that stretch of the level appears twice. The strips are not connected to each other up and down.`,
    ...(world.arena
      ? [
          'This level is the room where the boss is fought, cut into solid rock: the grey mass at each end is a wall and the grey mass along the bottom is the floor. The inside corners where a wall meets the floor are square, not rounded.',
        ]
      : []),
    `Inside ${strips === 1 ? 'the' : 'each'} strip: grey shapes are solid ground, and the pale band along their tops is the surface the hero walks on. Blue slabs are thin floating platforms.${hazards ? ' Blocks striped yellow and black are deadly hazards.' : ''} Flat magenta (#FF00FF) is empty air. Black is outside the level.`,
    `Repaint the blockout as finished game terrain for this world: ${where} Choose ground materials that belong to that place, and invent a distinct surface layer and interior for them.`,
    'Paint each ground mass as ONE continuous hand-painted piece of landscape, not as square tiles: no grid, no repeated blocks, no regular seams. Give the ground a distinct surface layer on top and a varied interior below it (strata, roots, buried stones, pipes, relics of the place) that flows across the whole shape. Paint each floating platform as one sturdy plank, shelf or slab with a flat top.' +
      (world.arena
        ? ' Paint the two walls as sheer upright faces of the same material as the floor, joined to it as one piece, each exactly as wide as it is in the blockout, and keep the floor exactly as high as it is in the blockout.'
        : '') +
      (strips === 1
        ? ''
        : ' Use the same materials, palette and level of detail in every strip. The stretch shown twice is one piece of ground: paint it the same way both times, with the same materials and colours and the same layers at the same depths, and no outline, border or shadow at a strip’s left or right end.'),
    'This is a flat, strictly side-on cross-section, like a cut straight down through the level, with no perspective: the top face of the ground and of a platform is never visible. You see only the cut front of each shape, and its painted top edge is exactly the top edge of the shape in the blockout. KEEP THE SILHOUETTE EXACTLY. Every grey and blue shape stays where it is, at the same size, with the same edges. Every walkable top stays flat and at exactly the same height. Vertical steps stay vertical steps. Do not add ground, platforms, ledges, ramps, bridges, pillars or walls; do not move, shrink, round off, remove or fill anything; do not close or narrow a gap.',
    `KEEP ALL EMPTY AIR FLAT PURE MAGENTA (#FF00FF): no sky, background, scenery, clouds, light rays, shadow or glow in it. The top edge of the pale band is exactly where the hero's feet stand, so keep the ground cover LOW: paint it inside the pale band and downward (clipped turf, moss, packed soil, flat stones, paving or plating, as suits the place), not standing on top of it. Only a few thin blade tips, leaves or short hanging roots may poke a few pixels past a terrain edge; no tall grass, bushes, flowers or plants growing up into the air. KEEP ALL BLACK FLAT PURE BLACK: nothing crosses the black border` +
      (strips === 1 ? '.' : ' or the black dividers.'),
    ...(hazards
      ? [
          'PAINT EACH STRIPED BLOCK AS A SMALL DEADLY HAZARD that belongs to this place and that a player knows at a glance must not be touched: a low row of short sharp spikes, thorns, jagged shards, sparking cables or low flames, whichever suits this world best. The stripes only mark where it is: paint none of them. SIZE MATTERS MOST: the hazard is exactly as big as its striped block and no bigger. The striped block is one small square high, about half the height of the hero, and it lies at the bottom of a shallow pit. The hazard sits on the floor of that pit and ends below the level of the ground beside it; the air in the pit above it is magenta in the blockout and stays pure magenta, open and empty. Do not fill the pit, do not pour lava or liquid into it, and let nothing rise to or above the ground beside it: no tall flames, crystals or pillars. The pit keeps exactly the shape it has in the blockout: its walls are straight and vertical, and the grey ground on both sides of the striped block stays solid ground right up to the block’s edges. Do not widen the pit, do not round or slope it into a basin or crater, and do not spread the hazard sideways under or over the ground. The hazard is made of something from this world, but it must never be the colour of the ground around it: give it the colour that ground has least of (a hot red or orange glow in a cold or blue world, a cold or toxic glow in a warm or brown one), bright and high in contrast, never magenta or pink. Its top is a jagged row of short points, never a flat block. The striped blocks are the ONLY danger in the level: paint no spikes, flames, pools or anything else that looks harmful on any other part of the ground.',
        ]
      : []),
    TERRAIN_STYLE,
    'No characters, creatures, enemies, pickups, doors, signs, text, UI or frame. Same canvas, same framing, same scale.',
  ].join(' ');
}

/** What a level's painting is made from. A stored painting with the same
 * `promptSha256` is the same painting, so a retried job keeps it. */
export function terrainIdentity(
  model: string,
  size: TerrainSize,
  prompt: string,
  blockPicture: Buffer,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        PLATFORMER2_TERRAIN_PROMPT_VERSION,
        model,
        size,
        prompt,
        createHash('sha256').update(blockPicture).digest('hex'),
      ]),
    )
    .digest('hex');
}

/** The magenta of empty air itself. */
const isPureKey = (r: number, g: number, b: number): boolean =>
  Math.abs(r - 255) + g + Math.abs(b - 255) < 150;
/** Empty air, or a purple close enough to be its soft edge. */
const isKey = (r: number, g: number, b: number): boolean =>
  isPureKey(r, g, b) || (r > 150 && b > 150 && g < 90 && Math.abs(r - b) < 70);
/** How much of a patch closed in by ground may be the bare key colour before
 * it is a gap the painter left, not something purple. */
const PURPLE_MAX_KEY = 0.1;
const isBlack = (r: number, g: number, b: number): boolean => r + g + b < 60;
/** The blockout's platform colour (#2f6bff), near enough. */
const isSlabBlue = (r: number, g: number, b: number): boolean =>
  Math.abs(r - 0x2f) < 28 && Math.abs(g - 0x6b) < 28 && b > 227;
/** The blockout's hazard stripes, near enough: its yellow and its dark. */
const isHazardYellow = (r: number, g: number, b: number): boolean =>
  r > 225 && Math.abs(g - 0xd4) < 30 && b < 40;
const isHazardDark = (r: number, g: number, b: number): boolean =>
  r < 64 && g < 64 && b < 64 && Math.max(r, g, b) - Math.min(r, g, b) < 16;
/** How much of a hazard cell must hold paint for a hazard to be seen there
 * (spikes and flames leave air between them). */
const HAZARD_MIN_PAINT = 0.2;

/** 1 where a strip's painting should hold terrain. */
function stripMask(
  cells: string[],
  from: number,
  to: number,
  tile: number,
): { mask: Uint8Array; w: number; h: number } {
  const w = (to - from) * tile;
  const h = cells.length * tile;
  const mask = new Uint8Array(w * h);
  const slab = Math.round(tile * SLAB);
  cells.forEach((row, ty) => {
    for (let tx = from; tx < to; tx++) {
      const ch = row[tx];
      if (ch !== '#' && ch !== '=' && ch !== '!') continue;
      const height = ch === '=' ? slab : tile;
      for (let y = ty * tile; y < ty * tile + height; y++)
        mask.fill(1, y * w + (tx - from) * tile, y * w + (tx - from + 1) * tile);
    }
  });
  return { mask, w, h };
}

/** 1 where detail past a block's edge is kept: a band above, beside and
 * below the mask. */
function fringeMask(mask: Uint8Array, w: number, h: number, tile: number): Uint8Array {
  const fringe = new Uint8Array(w * h);
  const top = Math.round(FRINGE.top * tile);
  const side = Math.round(FRINGE.side * tile);
  const bottom = Math.round(FRINGE.bottom * tile);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      // Mark outward from each block pixel that has air next to it.
      if (y > 0 && !mask[(y - 1) * w + x])
        for (let d = 1; d <= top && y - d >= 0 && !mask[(y - d) * w + x]; d++)
          fringe[(y - d) * w + x] = 1;
      if (y + 1 < h && !mask[(y + 1) * w + x])
        for (let d = 1; d <= bottom && y + d < h && !mask[(y + d) * w + x]; d++)
          fringe[(y + d) * w + x] = 1;
      if (x > 0 && !mask[y * w + x - 1])
        for (let d = 1; d <= side && x - d >= 0 && !mask[y * w + x - d]; d++)
          fringe[y * w + x - d] = 1;
      if (x + 1 < w && !mask[y * w + x + 1])
        for (let d = 1; d <= side && x + d < w && !mask[y * w + x + d]; d++)
          fringe[y * w + x + d] = 1;
    }
  return fringe;
}

/** 1 where soft detail joined to the terrain is kept past the fringe: above
 * every walkable top, and around the open ends of those tops (see REACH). */
function softMask(
  cells: string[],
  from: number,
  to: number,
  tile: number,
  mask: Uint8Array,
  w: number,
  h: number,
): Uint8Array {
  const soft = new Uint8Array(w * h);
  const top = Math.round(REACH.top * tile);
  const side = Math.round(REACH.side * tile);
  const solid = (tx: number, ty: number) => {
    const ch = cells[ty]?.[tx];
    return ch === '#' || ch === '=';
  };
  const mark = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x++)
        if (!mask[y * w + x]) soft[y * w + x] = 1;
  };
  // How far a hazard's tips may show: up to the lower of its pit's two rims.
  const tips = (tx: number, ty: number) => {
    const rim = (step: number) => {
      let x = tx;
      while (cells[ty]?.[x] === '!') x += step;
      let depth = 0;
      while (cells[ty - depth - 1]?.[x] === '#') depth++;
      return cells[ty]?.[x] === '#' ? depth : 0;
    };
    const ledge = cells[ty - 2]?.slice(Math.max(0, tx - 1), tx + 2).includes('=');
    const pit = Math.min(rim(-1), rim(1), ledge ? HAZARD_TIPS.ledge : HAZARD_TIPS.pit);
    return Math.round(Math.max(HAZARD_TIPS.open, pit) * tile);
  };
  for (let ty = 0; ty < cells.length; ty++)
    for (let tx = from; tx < to; tx++) {
      // The top of a hazard: spike tips keep their own outline above it.
      if (cells[ty]?.[tx] === '!' && !'#=!'.includes(cells[ty - 1]?.[tx] ?? '.')) {
        mark((tx - from) * tile, (tx - from + 1) * tile, ty * tile - tips(tx, ty), ty * tile);
        continue;
      }
      // A walkable top: nothing solid over it, no hazard sitting on it, and
      // not the picture's top row.
      if (ty === 0 || !solid(tx, ty) || solid(tx, ty - 1) || cells[ty - 1]?.[tx] === '!') continue;
      const x = (tx - from) * tile;
      const y = ty * tile;
      mark(x, x + tile, y - top, y);
      if (!solid(tx - 1, ty)) mark(x - side, x, y - top, y);
      if (!solid(tx + 1, ty)) mark(x + tile, x + tile + side, y - top, y);
    }
  return soft;
}

/** Marks as paint what only looks like air: a purple patch with ground all
 * round it (a cloth, a plate, a gem). Air is joined to the air outside the
 * blocks, or is the bare key colour. */
function keepPurplePaint(
  painted: Uint8Array,
  mask: Uint8Array,
  w: number,
  h: number,
  pure: (at: number) => boolean,
): void {
  const seen = new Uint8Array(w * h);
  for (let from = 0; from < w * h; from++) {
    if (painted[from] || seen[from] || !mask[from]) continue;
    const patch = [from];
    seen[from] = 1;
    let bare = 0;
    let outside = false;
    for (let n = 0; n < patch.length; n++) {
      const at = patch[n]!;
      if (pure(at)) bare++;
      const x = at % w;
      for (const next of [
        x > 0 ? at - 1 : -1,
        x + 1 < w ? at + 1 : -1,
        at - w,
        at + w < w * h ? at + w : -1,
      ]) {
        if (next < 0 || painted[next] || seen[next]) continue;
        if (!mask[next]) {
          outside = true;
          continue;
        }
        seen[next] = 1;
        patch.push(next);
      }
    }
    if (!outside && bare <= patch.length * PURPLE_MAX_KEY) for (const at of patch) painted[at] = 1;
  }
}

/** Cuts the model's answer back into the level's terrain: a transparent PNG
 * of `cols * tile` by `rows * tile`, holding what was painted on the blocks
 * and in the fringe around them, and how well the painting held to them. */
export async function cutTerrainLayer(
  cells: string[],
  layout: TerrainLayout,
  answer: Buffer,
): Promise<{ layer: Buffer; checks: TerrainChecks }> {
  const { tile, rows, cols } = layout;
  // The answer on the block picture's own canvas, whatever size came back.
  const whole = await sharp(answer)
    .resize(layout.width, layout.height, { fit: 'fill', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer();
  const layerWidth = cols * tile;
  const layerHeight = rows * tile;
  const layer = Buffer.alloc(layerWidth * layerHeight * 4);
  /** Each strip's kept paint, RGBA, on its own canvas. */
  const kept: Buffer[] = [];
  let air = 0;
  let airPainted = 0;
  let terrain = 0;
  let bare = 0;
  let tops = 0;
  let topsLost = 0;
  let platforms = 0;
  let platformsRaw = 0;
  let hazards = 0;
  let hazardsUnpainted = 0;
  let pitGround = 0;
  let pitCut = 0;
  let hazardBlend = 0;
  const offsets: number[] = [];
  const slab = Math.round(tile * SLAB);
  for (const strip of layout.strips) {
    const { mask, w, h } = stripMask(cells, strip.from, strip.to, tile);
    const fringe = fringeMask(mask, w, h, tile);
    const px = (x: number, y: number) => ((strip.y + y) * layout.width + strip.x + x) * 3;
    // A platform cell the painter left alone is still the slab's flat blue.
    cells.forEach((row, ty) => {
      for (let tx = strip.from; tx < strip.to; tx++) {
        if (row[tx] !== '=') continue;
        let raw = 0;
        for (let y = ty * tile; y < ty * tile + slab; y++)
          for (let x = (tx - strip.from) * tile; x < (tx - strip.from + 1) * tile; x++) {
            const i = px(x, y);
            if (isSlabBlue(whole[i]!, whole[i + 1]!, whole[i + 2]!)) raw++;
          }
        platforms++;
        if (raw > 0.6 * tile * slab) platformsRaw++;
      }
    });
    // A hazard cell with nothing painted in it: the blockout's stripes left
    // as they were, or (nearly) all of it turned to air.
    cells.forEach((row, ty) => {
      for (let tx = strip.from; tx < strip.to; tx++) {
        if (row[tx] !== '!') continue;
        let yellow = 0;
        let dark = 0;
        let paint = 0;
        for (let y = ty * tile; y < (ty + 1) * tile; y++)
          for (let x = (tx - strip.from) * tile; x < (tx - strip.from + 1) * tile; x++) {
            const i = px(x, y);
            const r = whole[i]!;
            const g = whole[i + 1]!;
            const b = whole[i + 2]!;
            if (isHazardYellow(r, g, b)) yellow++;
            else if (isHazardDark(r, g, b)) dark++;
            if (!isKey(r, g, b) && !isBlack(r, g, b)) paint++;
          }
        hazards++;
        const area = tile * tile;
        // Still striped: a good share of each of the two flat stripe colours.
        if ((yellow > 0.25 * area && dark > 0.25 * area) || paint < HAZARD_MIN_PAINT * area)
          hazardsUnpainted++;
      }
    });
    const painted = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = px(x, y);
        const r = whole[i]!;
        const g = whole[i + 1]!;
        const b = whole[i + 2]!;
        const at = y * w + x;
        painted[at] = isKey(r, g, b) || (isBlack(r, g, b) && !mask[at]) ? 0 : 1;
      }
    keepPurplePaint(painted, mask, w, h, (at) => {
      const i = px(at % w, Math.floor(at / w));
      return isPureKey(whole[i]!, whole[i + 1]!, whole[i + 2]!);
    });
    for (let at = 0; at < w * h; at++) {
      if (mask[at]) {
        terrain++;
        if (!painted[at]) bare++;
      } else if (!fringe[at]) air++;
    }
    // The paint's colours over a run of cells in one row, as shares.
    const colours = (ty: number, fromX: number, toX: number, kind: string) => {
      const bins = new Float64Array(HAZARD_BLEND_BINS ** 3);
      let total = 0;
      const level = (v: number) => Math.floor((v * HAZARD_BLEND_BINS) / 256);
      for (let cx = Math.max(strip.from, fromX); cx <= Math.min(strip.to - 1, toX); cx++) {
        if (cells[ty]?.[cx] !== kind) continue;
        for (let y = ty * tile; y < (ty + 1) * tile; y++)
          for (let x = (cx - strip.from) * tile; x < (cx - strip.from + 1) * tile; x++) {
            const i = px(x, y);
            const r = whole[i]!;
            const g = whole[i + 1]!;
            const b = whole[i + 2]!;
            if (isKey(r, g, b) || isBlack(r, g, b)) continue;
            bins[(level(r) * HAZARD_BLEND_BINS + level(g)) * HAZARD_BLEND_BINS + level(b)]!++;
            total++;
          }
      }
      return { bins, total };
    };
    // The ground around each hazard: how much of it was cut away to air, and
    // how much the ground right beside the hazard looks like the hazard.
    cells.forEach((row, ty) => {
      for (let tx = strip.from; tx < strip.to; tx++) {
        if (row[tx] !== '!') continue;
        let end = tx;
        while (end + 1 < strip.to && row[end + 1] === '!') end++;
        const hazard = colours(ty, tx, end, '!');
        for (const beside of [
          colours(ty, tx - HAZARD_BESIDE, tx - 1, '#'),
          colours(ty, end + 1, end + HAZARD_BESIDE, '#'),
        ]) {
          // Too little paint to compare: a cut-away wall is the pit check's.
          if (hazard.total < 0.2 * tile * tile || beside.total < 0.2 * tile * tile) continue;
          let alike = 0;
          for (let k = 0; k < hazard.bins.length; k++)
            alike += Math.min(hazard.bins[k]! / hazard.total, beside.bins[k]! / beside.total);
          hazardBlend = Math.max(hazardBlend, alike);
        }
        for (let cy = ty - 1; cy <= ty + 1; cy++)
          for (
            let cx = Math.max(strip.from, tx - HAZARD_SURROUND);
            cx <= Math.min(strip.to - 1, end + HAZARD_SURROUND);
            cx++
          ) {
            if (cells[cy]?.[cx] !== '#') continue;
            for (let y = cy * tile; y < (cy + 1) * tile; y++)
              for (let x = (cx - strip.from) * tile; x < (cx - strip.from + 1) * tile; x++) {
                pitGround++;
                if (!painted[y * w + x]) pitCut++;
              }
          }
        tx = end;
      }
    });
    // What is kept: the paint on the blocks and in their fringe, and paint
    // joined to it as far as the reach. Any other paint is painted air.
    const soft = softMask(cells, strip.from, strip.to, tile, mask, w, h);
    const keep = new Uint8Array(w * h);
    const open: number[] = [];
    for (let at = 0; at < w * h; at++)
      if (painted[at] && (mask[at] || fringe[at])) {
        keep[at] = 1;
        open.push(at);
      }
    while (open.length) {
      const at = open.pop()!;
      const x = at % w;
      for (const next of [
        x > 0 ? at - 1 : -1,
        x + 1 < w ? at + 1 : -1,
        at - w,
        at + w < w * h ? at + w : -1,
      ]) {
        if (next < 0 || keep[next] || !painted[next] || !(soft[next] || fringe[next])) continue;
        keep[next] = 1;
        open.push(next);
      }
    }
    // How near each kept pixel is to paint that was cut away (0 when none is
    // within the fade), so a cut through paint fades out, not ends in a line.
    const fade = Math.max(1, Math.round(REACH_FADE * tile));
    const cutNear = new Uint8Array(w * h);
    let edge: number[] = [];
    for (let at = 0; at < w * h; at++)
      if (painted[at] && !keep[at]) {
        if (!mask[at] && !fringe[at]) airPainted++;
        edge.push(at);
      }
    for (let step = fade; step >= 1 && edge.length; step--) {
      const further: number[] = [];
      for (const at of edge) {
        const x = at % w;
        for (const next of [
          x > 0 ? at - 1 : -1,
          x + 1 < w ? at + 1 : -1,
          at - w,
          at + w < w * h ? at + w : -1,
        ]) {
          // Only soft detail fades: a solid edge is cut clean.
          if (next < 0 || !keep[next] || cutNear[next] || !soft[next] || fringe[next]) continue;
          cutNear[next] = step;
          further.push(next);
        }
      }
      edge = further;
    }
    // Where each walkable top landed, at two places along every top tile.
    for (let ty = 0; ty < rows; ty++)
      for (let tx = strip.from; tx < strip.to; tx++) {
        const ch = cells[ty]![tx];
        if (ch !== '#' && ch !== '=') continue;
        const above = cells[ty - 1]?.[tx];
        if (ty === 0 || above === '#' || above === '=' || above === '!') continue;
        for (const part of [0.25, 0.75]) {
          const x = Math.round((tx - strip.from + part) * tile);
          const want = ty * tile;
          const end = Math.min(h, want + tile);
          tops++;
          let y = want + Math.round(tile / 8);
          if (!painted[y * w + x]) {
            while (y < end && !painted[y * w + x]) y++;
            if (y >= end) topsLost++;
            else offsets.push(((y - want) * 64) / tile);
            continue;
          }
          while (y > 0 && y > want - tile && painted[(y - 1) * w + x]) y--;
          offsets.push(((y - want) * 64) / tile);
        }
      }
    // The strip's kept paint into the level's picture, dropping edge pixels
    // still tinted with the key colour.
    const airNear = (x: number, y: number): boolean => {
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h && !painted[ny * w + nx]) return true;
        }
      return false;
    };
    const paint = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const at = y * w + x;
        if (!keep[at]) continue;
        const s = px(x, y);
        const r = whole[s]!;
        const g = whole[s + 1]!;
        const b = whole[s + 2]!;
        // Paint past the fringe is thin detail (grass blades, leaf tips)
        // mixed with the key colour behind it: the key's share is taken back
        // out and becomes transparency. On the blocks and in the fringe an
        // edge pixel that is mostly key is dropped, as before.
        const spill = Math.min(r, b) - g;
        const beyond = !mask[at] && !fringe[at];
        if (beyond ? spill > 150 : spill > 45 && airNear(x, y)) continue;
        const solid = beyond && spill > 0 ? 1 - spill / 255 : 1;
        const unmix = (c: number, key: number) =>
          Math.max(0, Math.min(255, Math.round((c - (1 - solid) * key) / solid)));
        const t = at * 4;
        paint[t] = unmix(r, 255);
        paint[t + 1] = unmix(g, 0);
        paint[t + 2] = unmix(b, 255);
        paint[t + 3] = Math.round(
          255 * solid * (cutNear[at] ? (fade + 1 - cutNear[at]!) / (fade + 1) : 1),
        );
      }
    kept.push(paint);
  }
  // The strips into the level's picture, each joined to the one before it
  // across the columns they share.
  layout.strips.forEach((strip, index) => {
    const w = (strip.to - strip.from) * tile;
    const paint = kept[index]!;
    const before = layout.strips[index - 1];
    const shared = before ? Math.max(0, before.to - strip.from) * tile : 0;
    const left = strip.from * tile;
    const join = shared
      ? terrainJoin(layer, layerWidth, left, paint, w, shared, layerHeight, tile)
      : null;
    const feather = Math.max(1, Math.round(JOIN_FEATHER * tile));
    for (let y = 0; y < layerHeight; y++)
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const t = (y * layerWidth + left + x) * 4;
        if (!join || x >= shared) {
          paint.copy(layer, t, s, s + 4);
          continue;
        }
        // Left of the join the earlier strip's paint stays; right of it this
        // strip's goes in; within the feather, where both painted, a mix.
        const past = x - join[y]!;
        if (past < -feather) continue;
        const mine = paint[s + 3]! > 0;
        const theirs = layer[t + 3]! > 0;
        if (past >= feather || !mine || !theirs) {
          if (past >= 0) paint.copy(layer, t, s, s + 4);
          continue;
        }
        const k = (past + feather) / (2 * feather);
        for (let c = 0; c < 3; c++)
          layer[t + c] = Math.round(layer[t + c]! * (1 - k) + paint[s + c]! * k);
      }
  });
  const median = (values: number[], none: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return Math.round(sorted[Math.floor(sorted.length / 2)] ?? none);
  };
  const pct = (n: number, d: number) => Math.round((1000 * n) / Math.max(1, d)) / 10;
  return {
    layer: await sharp(layer, { raw: { width: layerWidth, height: layerHeight, channels: 4 } })
      .png()
      .toBuffer(),
    checks: {
      airPaintedPct: pct(airPainted, air),
      blocksBarePct: pct(bare, terrain),
      topsLostPct: pct(topsLost, tops),
      topOffsetMedian64ths: median(offsets.map(Math.abs), 64),
      topsLow64ths: median(
        offsets.map((offset) => Math.max(0, offset)),
        64,
      ),
      topsHigh64ths: median(
        offsets.map((offset) => Math.max(0, -offset)),
        0,
      ),
      platformsRawPct: pct(platformsRaw, platforms),
      hazardsUnpaintedPct: pct(hazardsUnpainted, hazards),
      hazardPitCutPct: pct(pitCut, pitGround),
      hazardBlendPct: Math.round(1000 * hazardBlend) / 10,
    },
  };
}

/** Where two paintings of the same stretch are best joined: for each pixel
 * row, the x (in the later strip's pixels) at which the earlier strip's paint
 * gives way to the later's. The line runs top to bottom through the shared
 * stretch, moving at most a pixel a row, where the two differ least (the
 * image-quilting cut), so it follows a pit, a root or a band of one colour
 * rather than crossing layers that do not line up. `layer` holds the earlier
 * strip, `paint` the later one, both RGBA; `left` is the later strip's left
 * edge in the layer and `shared` the width they share. */
function terrainJoin(
  layer: Buffer,
  layerWidth: number,
  left: number,
  paint: Buffer,
  paintWidth: number,
  shared: number,
  height: number,
  tile: number,
): Int32Array {
  const margin = Math.min(Math.round(JOIN_MARGIN * tile), Math.floor((shared - 1) / 2));
  const lo = margin;
  const hi = shared - margin; // exclusive
  const span = hi - lo;
  /** What it costs for the join to cross this pixel: how far apart the two
   * paintings are there, or a flat charge where only one of them painted. */
  const cost = (x: number, y: number): number => {
    const a = (y * layerWidth + left + x) * 4;
    const b = (y * paintWidth + x) * 4;
    const theirs = layer[a + 3]! > 0;
    const mine = paint[b + 3]! > 0;
    if (!theirs && !mine) return 0;
    if (theirs !== mine) return 12_000;
    const dr = layer[a]! - paint[b]!;
    const dg = layer[a + 1]! - paint[b + 1]!;
    const db = layer[a + 2]! - paint[b + 2]!;
    return dr * dr + dg * dg + db * db;
  };
  // The cheapest path down, row by row; a small charge for stepping sideways
  // keeps it straight where nothing is gained.
  const total = new Float64Array(span * height);
  const came = new Int8Array(span * height);
  for (let i = 0; i < span; i++) total[i] = cost(lo + i, 0) + cost(lo + i - 1, 0);
  for (let y = 1; y < height; y++)
    for (let i = 0; i < span; i++) {
      let best = total[(y - 1) * span + i]!;
      let step = 0;
      for (const d of [-1, 1]) {
        const j = i + d;
        if (j < 0 || j >= span) continue;
        const value = total[(y - 1) * span + j]! + 40;
        if (value < best) {
          best = value;
          step = d;
        }
      }
      // The pixel either side of the line: both paintings meet there.
      total[y * span + i] = best + cost(lo + i, y) + cost(lo + i - 1, y);
      came[y * span + i] = step;
    }
  // Start from the cheapest end nearest the middle, and walk back up.
  let at = Math.floor(span / 2);
  for (let i = 0; i < span; i++) {
    const value = total[(height - 1) * span + i]!;
    const best = total[(height - 1) * span + at]!;
    if (value < best) at = i;
  }
  const join = new Int32Array(height);
  for (let y = height - 1; y >= 0; y--) {
    join[y] = lo + at;
    at += came[y * span + at]!;
  }
  return join;
}

/** Why a painting is not kept, or null when it held to the blocks. */
export function terrainProblem(
  checks: TerrainChecks,
  limits: TerrainLimits = TERRAIN_LIMITS,
): string | null {
  const over = (Object.keys(limits) as (keyof TerrainLimits)[]).filter(
    (name) => checks[name] > limits[name],
  );
  if (!over.length) return null;
  const words: Record<keyof TerrainLimits, string> = {
    airPaintedPct: 'painted the air',
    blocksBarePct: 'left blocks unpainted',
    topsLostPct: 'lost walkable tops',
    topsLow64ths: 'moved the walkable tops',
    topsHigh64ths: 'painted the surface too tall',
    platformsRawPct: 'left a platform unpainted',
    hazardsUnpaintedPct: 'left a hazard unpainted',
    hazardPitCutPct: 'widened a hazard pit',
    hazardBlendPct: 'painted a hazard over the ground beside it',
  };
  return over.map((name) => `${words[name]} (${checks[name]})`).join(', ');
}

/** The mock provider's painting, made from the block picture alone: earth
 * for the ground, grass for its pale band, timber for the platforms. */
export async function mockTerrainAnswer(blockPicture: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(blockPicture)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const paint = (i: number, r: number, g: number, b: number) => {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  };
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (isKey(r, g, b) || isBlack(r, g, b)) continue;
    // A little banding so a seam or a stretch shows up when looked at.
    const row = Math.floor(i / 3 / info.width);
    const shade = (row >> 3) % 2 ? 0 : 10;
    // The stripes, and the blended pixels along their edges (yellow into
    // dark: little blue, red and green alike), so the whole block is hazard.
    if (isHazardYellow(r, g, b) || isHazardDark(r, g, b) || (b < 70 && Math.abs(r - g) < 60))
      paint(i, 196 + shade, 60, 44);
    else if (b > 200 && r < 100) paint(i, 150 + shade, 104 + shade, 58);
    else if (r > 190) paint(i, 86, 160 + shade, 70);
    else paint(i, 104 + shade, 74 + shade, 52);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer();
}

export interface PaintedTerrainLevel {
  /** The level's terrain: a transparent PNG, `tile` pixels a tile. With a
   * moving platform painted, PAINTED_PLATFORM_PART.rows tiles taller: the
   * band under the level holds its picture. */
  layer: Buffer;
  tile: number;
  checks: TerrainChecks;
  promptSha256: string;
}

/** What paintPlatformer2Terrain needs to know before any call is made:
 * the layout, the picture and prompt to send, and the painting's identity.
 * Null when the level cannot be laid out at a useful size. */
export async function prepareTerrainPainting(options: {
  level: TerrainLevel;
  world: TerrainWorld;
  size: TerrainSize;
  /** `<provider>:<model id>`, or the mock's name. */
  model: string;
  /** The model whose profile sets the limits, when `model` is the mock's
   * name standing in for it. `model` unless given. */
  limitsOf?: string;
}): Promise<{
  cells: string[];
  layout: TerrainLayout;
  blockPicture: Buffer;
  prompt: string;
  promptSha256: string;
  limits: TerrainLimits;
  /** Paintings asked for at once (the model's profile; its own number for a
   * level with hazards, and for the boss arena). */
  candidates: number;
  /** The same for the round after one that held in none. */
  retryCandidates: number;
  /** The part of the painted cells that is the level itself, when the painter
   * was shown more than the level (the boss arena's thickened walls and
   * floor): see `cropTerrainLayer`. */
  crop: TerrainCrop | null;
  /** Where the level's moving platform was drawn into the cells for the
   * painter, with the room around it (see `movingPlatformSpot`): cut out of
   * the kept painting and stored in a band under the level. Null when the
   * level has none, or none with clear air around it. */
  part: TerrainCrop | null;
} | null> {
  const own = terrainCells(options.level);
  const part = options.world.arena ? null : movingPlatformSpot(options.level, own);
  const level = part ? withMovingPlatform(own, part) : own;
  // The boss arena is shown with its walls and floor thickened outwards.
  const cells = options.world.arena && level.length ? thickenArena(level, ARENA_MARGIN) : level;
  const layout = terrainLayout(cells, options.size);
  if (!layout || !cells.some((row) => /[#=]/.test(row))) return null;
  const blockPicture = await terrainBlockPicture(cells, layout);
  const hazards = cells.some((row) => row.includes('!'));
  const prompt = terrainPrompt(options.world, layout, hazards);
  const profile = imageModelProfile(options.limitsOf ?? options.model).terrain;
  return {
    cells,
    layout,
    blockPicture,
    prompt,
    promptSha256: terrainIdentity(options.model, options.size, prompt, blockPicture),
    limits: terrainLimits(options.limitsOf ?? options.model),
    candidates: hazards
      ? profile.hazardCandidates
      : options.world.arena
        ? profile.arenaCandidates
        : profile.candidates,
    // Ground that failed once is hard to hold, whatever is in it.
    retryCandidates: profile.hazardCandidates,
    crop: options.world.arena
      ? { col: ARENA_MARGIN, row: ARENA_HEADROOM, cols: level[0]!.length, rows: level.length }
      : null,
    part,
  };
}

/** Where a moving platform of the level can be painted with it: the first one
 * (at where it starts, else at the far end of its travel) with nothing but
 * air in the PAINTED_PLATFORM_PART box around it, so that what is cut out is
 * that platform alone. The box, in tiles; null when there is no such place. */
export function movingPlatformSpot(level: TerrainLevel, cells: string[]): TerrainCrop | null {
  const { cols, rows, inset } = PAINTED_PLATFORM_PART;
  const clear = (col: number, row: number): boolean => {
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0) return false;
    for (let y = row; y < row + rows; y++)
      for (let x = col; x < col + cols; x++) if (cells[y]?.[x] !== '.') return false;
    return true;
  };
  for (const entity of level.entities ?? []) {
    if (entity.type !== 'movingPlatform') continue;
    for (const [x, y] of [
      [entity.x, entity.y],
      [entity.x + (entity.props?.dx ?? 0), entity.y + (entity.props?.dy ?? 0)],
    ] as const)
      if (clear(x - inset, y - inset)) return { col: x - inset, row: y - inset, cols, rows };
  }
  return null;
}

/** The cells with the moving platform drawn in as a ledge: to the painter it
 * is one more platform of the level, so it comes back in the level's look. */
function withMovingPlatform(cells: string[], part: TerrainCrop): string[] {
  const { bodyCols, inset } = PAINTED_PLATFORM_PART;
  return cells.map((row, y) =>
    y === part.row + inset
      ? `${row.slice(0, part.col + inset)}${'='.repeat(bodyCols)}${row.slice(part.col + inset + bodyCols)}`
      : row,
  );
}

/** A cut layer as it is stored: the level's own part of it (`crop`), and the
 * moving platform (`part`) lifted out of the level into a band under it. */
export async function finishTerrainLayer(
  layer: Buffer,
  tile: number,
  prepared: { crop: TerrainCrop | null; part: TerrainCrop | null },
): Promise<Buffer> {
  const own = await cropTerrainLayer(layer, tile, prepared.crop);
  const { part } = prepared;
  if (!part) return own;
  const { data, info } = await sharp(own).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = {
    left: part.col * tile,
    top: part.row * tile,
    w: part.cols * tile,
    h: part.rows * tile,
  };
  const out = Buffer.alloc(info.width * (info.height + box.h) * 4);
  data.copy(out, 0);
  for (let y = 0; y < box.h; y++) {
    const from = ((box.top + y) * info.width + box.left) * 4;
    data.copy(out, (info.height + y) * info.width * 4, from, from + box.w * 4);
    out.fill(0, from, from + box.w * 4);
  }
  return sharp(out, { raw: { width: info.width, height: info.height + box.h, channels: 4 } })
    .png()
    .toBuffer();
}

/** How many tiles of solid ground the boss arena is shown with beyond each
 * wall and under its floor. A room one tile of wall and two of floor thick is
 * a thin frame in a large picture, and the painter thickens it into a basin
 * (walls two or three tiles wide, the floor raised: 12 of 12 paintings of the
 * built-in room, 2026-12-17). Shown as a room cut into a solid mass, like a
 * level's ground, it holds; only the room itself is kept. */
export const ARENA_MARGIN = 3;
/** How many rows the room is carried on upwards (its top row again), so the
 * cap the painter puts on top of each wall lands above the room. */
export const ARENA_HEADROOM = 2;

/** The arena's cells with `margin` columns of ground added outside each end,
 * `margin` rows under the floor, and its top row repeated `headroom` times
 * above it. */
export function thickenArena(cells: string[], margin: number, headroom = ARENA_HEADROOM): string[] {
  const side = '#'.repeat(margin);
  const width = (cells[0]?.length ?? 0) + 2 * margin;
  const rows = cells.map((row) => `${side}${row}${side}`);
  return [
    ...Array.from({ length: headroom }, () => rows[0] ?? ''),
    ...rows,
    ...Array.from({ length: margin }, () => '#'.repeat(width)),
  ];
}

/** Where the level itself sits in the cells that were painted, in tiles. */
export interface TerrainCrop {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** The level's own part of a cut layer (`crop` of prepareTerrainPainting):
 * the whole layer for a level, the room for the boss arena. */
export async function cropTerrainLayer(
  layer: Buffer,
  tile: number,
  crop: TerrainCrop | null,
): Promise<Buffer> {
  return crop
    ? sharp(layer)
        .extract({
          left: crop.col * tile,
          top: crop.row * tile,
          width: crop.cols * tile,
          height: crop.rows * tile,
        })
        .png()
        .toBuffer()
    : layer;
}

/** A painting that was not kept, for whoever wants to look at it. */
export interface RefusedTerrainPainting {
  answer: Buffer;
  checks: TerrainChecks;
  problem: string;
}

/** How far a painting is from its blocks, for choosing between paintings
 * that all held: lower is better. Of two that held, the one whose hazard
 * keeps more to itself and to its pit is the better. */
const terrainDistance = (checks: TerrainChecks): number =>
  checks.topsHigh64ths +
  checks.topsLow64ths +
  4 * checks.airPaintedPct +
  4 * checks.blocksBarePct +
  4 * checks.hazardPitCutPct +
  0.5 * checks.hazardBlendPct;

/** Paints one level: up to PLATFORMER2_TERRAIN_TRIES rounds, each of
 * `candidates` calls of `edit` made at once (the model's profile says how
 * many; one unless it is cheap enough to ask several; `retryCandidates` in the
 * second round). Every answer is cut
 * and checked, and the one that held closest to the blocks is kept. Null when
 * none held in any round (the level keeps its tiles); `onRejected` hears why
 * each round failed and is given its paintings.
 *
 * A call that fails while another of its round answers is left out
 * (`onCandidateError` hears of it and may throw to stop the painting, as a
 * suspended cloud step must); a round whose calls all fail throws the first
 * failure. */
export async function paintPlatformer2Terrain(options: {
  prepared: NonNullable<Awaited<ReturnType<typeof prepareTerrainPainting>>>;
  edit: (request: {
    prompt: string;
    image: Buffer;
    width: number;
    height: number;
    attempt: number;
    candidate: number;
  }) => Promise<Buffer>;
  tries?: number;
  candidates?: number;
  onRejected?: (problem: string, attempt: number, refused: RefusedTerrainPainting[]) => void;
  onCandidateError?: (error: unknown) => void;
}): Promise<PaintedTerrainLevel | null> {
  const { cells, layout, blockPicture, prompt, promptSha256, limits } = options.prepared;
  for (let attempt = 0; attempt < (options.tries ?? PLATFORMER2_TERRAIN_TRIES); attempt++) {
    const { prepared } = options;
    const candidates = Math.max(
      1,
      options.candidates ?? (attempt ? prepared.retryCandidates : prepared.candidates),
    );
    const answers = await Promise.allSettled(
      Array.from({ length: candidates }, (_, candidate) =>
        options.edit({
          prompt,
          image: blockPicture,
          width: layout.width,
          height: layout.height,
          attempt,
          candidate,
        }),
      ),
    );
    const failures = answers.filter((answer) => answer.status === 'rejected');
    for (const failure of failures) options.onCandidateError?.(failure.reason);
    if (failures.length === answers.length) throw failures[0]!.reason;
    const cut = await Promise.all(
      answers
        .filter((answer) => answer.status === 'fulfilled')
        .map(async ({ value: answer }) => {
          const { layer, checks } = await cutTerrainLayer(cells, layout, answer);
          return { answer, layer, checks, problem: terrainProblem(checks, limits) };
        }),
    );
    const held = cut
      .filter((painting) => !painting.problem)
      .sort((a, b) => terrainDistance(a.checks) - terrainDistance(b.checks))[0];
    if (held)
      return {
        layer: await finishTerrainLayer(held.layer, layout.tile, options.prepared),
        tile: layout.tile,
        checks: held.checks,
        promptSha256,
      };
    const refused = cut
      .map(({ answer, checks, problem }) => ({ answer, checks, problem: problem! }))
      .sort((a, b) => terrainDistance(a.checks) - terrainDistance(b.checks));
    options.onRejected?.(
      candidates > 1
        ? `held in none of ${refused.length} paintings (the nearest ${refused[0]!.problem})`
        : refused[0]!.problem,
      attempt,
      refused,
    );
  }
  return null;
}
