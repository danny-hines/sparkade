// What the painter of a V2 horizontal shooter is asked for. The walls' wording
// was worked out with Muse Image 2.0 in the trial of 2026-12-26 and is exact
// where a painter otherwise goes wrong; the ship's comes from there too. What
// has no side to it (power-ups, shots, blasts, a mine) is asked for in the
// vertical shooter's words (shooter2-prompts.ts), and the enemies in the same
// words turned to face left. A game's own part of it comes from its world
// (hshooter2-world.ts).
import type { WallForm } from '@sparkade/archetypes';
import type { Shooter2Fleet, Shooter2Place } from './shooter2-world';
import type { HShooter2World } from './hshooter2-world';
import { GREEN, PAINTED, said } from './shooter2-prompts';

export const HSHOOTER2_ART_VERSION = 'hshooter2-art-v5';

const FROM_THE_SIDE =
  'in strict SIDE PROFILE (seen exactly from the side, no perspective, no tilt), level, its front pointing to the LEFT edge of the picture and its engines at the RIGHT, because it flies to the left toward the player';

export const shipPrompt = ({ ship }: HShooter2World) =>
  `Paint exactly ONE isolated player craft for a side-scrolling arcade shooter, in strict SIDE PROFILE (seen exactly from the side, no perspective, no tilt), level, nose pointing to the RIGHT edge of the picture and stern at the LEFT. The craft: ${said(ship.look)}. About three times as long as it is tall, with a bold simple silhouette that is instantly readable when it is only as large as a thumbnail, and bright colours that stand out on dark walls. Nobody visible inside; any canopy is dark reflective glass. No people, faces, text, letters, numbers, logo, exhaust flames, smoke, shadow, scenery or second object. ${PAINTED} The whole craft is visible, centred and large, with clear margin on every side. The entire background, including any gap enclosed by the craft, is perfectly flat solid #00ff00 green; the craft itself uses no bright green.`;

export const fleetPrompt = (fleet: Shooter2Fleet) =>
  `A sprite sheet of exactly SIX different enemies for a side-scrolling arcade shooter, in a tidy grid of three columns and two rows, one centred in each cell with wide empty margins all round so none touches another or the edge. Numbers 1, 2, 3, 5 and 6 are flying craft, each ${FROM_THE_SIDE}. Number 4 is a gun that stands on the ground, also seen exactly from the side.
They are one fleet and share one look: ${said(fleet.look)}.
Top row, left to right:
1. ${said(fleet.popcorn)}.
2. ${said(fleet.weaver)}.
3. ${said(fleet.tank)}.
Bottom row, left to right:
4. ${said(fleet.turret)}. Its foot is a wide, flat, straight base along the bottom; there is no ground under it.
5. ${said(fleet.kamikaze)}.
6. ${said(fleet.sixth)}.
Each has its own bold silhouette that a player tells apart at a glance when it is only as large as a thumbnail: few large shapes, big clear colour areas, one bright accent. All face LEFT. All are lit softly from above. No people, faces, text, letters, numbers, logos, exhaust flames, smoke, bullets, shadows or scenery. ${PAINTED} ${GREEN}`;

export const bossPrompt = ({ boss, fleets }: HShooter2World) =>
  `Paint exactly ONE isolated enemy flagship, the giant final boss of a side-scrolling arcade shooter, ${FROM_THE_SIDE}. The ship: ${said(boss.look)}. It is a towering bulk about one and a half times as long as it is tall: its prow reaches almost to the left edge of the picture and its stern almost to the right edge. In the front half of its hull, about half way up, sits one large round glowing power core in open view, its weak point, clearly the brightest thing on it. It belongs to this fleet: ${said(fleets.level1.look)}. Huge, menacing and richly detailed, yet with a bold clear silhouette and big readable colour areas. Lit softly from above. No people, faces, text, letters, numbers, logos, exhaust flames, smoke, bullets, scenery or second object. ${PAINTED} The whole ship is visible with a clear margin on every side. ${GREEN}`;

const ILLUSTRATED =
  'A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork, sharp small details and smooth shading. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering.';

interface FormWords {
  /** What the craft flies through. */
  way: string;
  /** What a grey shape in the middle is. */
  adrift: string;
  mass: string;
  /** How the walls end where the open begins. */
  edge: string;
  /** What of the outline a painter is likeliest to round off or leave out. */
  kept: string;
  keep: string;
  stays: string;
}
/** What is said of each kind of outline (`wall-forms.ts`). A painter told of
 * boulders and rounded masses paints them along the edge of steel plates too. */
const FORM_WORDS: Record<WallForm, FormWords> = {
  rock: {
    way: 'a long winding tunnel',
    adrift: 'a floating boulder',
    mass: 'continuous hand-painted masses, not tiles: no grid and no repeated pieces',
    edge: 'its own blocks, roots and growths simply end there, seen from the side: big rounded masses and broken ledges, each lit softly on the side that faces',
    kept: 'edges, bumps, spikes and gaps',
    keep: 'a spike or boulder',
    stays:
      'Plants and other growths stay ON the wall; only very short tips may poke past its edge.',
  },
  built: {
    way: 'a long passage through something built by hands and machines',
    adrift: 'a solid block of the same make',
    mass: 'continuous hand-painted constructions whose parts fit the steps of the outline: a flat run is the face of one long part, a pillar is one solid pillar, a small square is one small block',
    edge: 'it ends the way a finished wall, machine or building ends, seen from the side: long straight faces, square corners and sheer steps, smooth and whole along their full length, each part lit softly on the side that faces',
    kept: 'straight faces, sharp corners, steps, pillars, blocks and gaps',
    keep: 'a pillar or block',
    stays: 'Pipes, cables and fittings lie within the wall and never poke past its edge.',
  },
  jagged: {
    way: 'a long passage between sharp broken faces',
    adrift: 'a floating shard',
    mass: 'continuous hand-painted masses, not tiles: no grid and no repeated pieces',
    edge: 'its own slabs and shards simply end there, seen from the side: large flat facets with straight edges that meet in sharp corners, each slanting face of the outline being one facet, lit softly on the side that faces',
    kept: 'straight slanting faces, sharp corners, points and gaps',
    keep: 'a point or shard',
    stays: 'Everything set into the wall stays within it.',
  },
  grown: {
    way: 'a long winding passage between soft round growths',
    adrift: 'a floating clump of the same',
    mass: 'continuous hand-painted masses, not tiles: no grid and no repeated pieces',
    edge: 'its own growths simply end there, seen from the side: full round bulges that meet in deep creases, each bulge of the outline being one growth, lit softly on the side that faces',
    kept: 'round bulges, creases, fingers and gaps',
    keep: 'a finger or clump',
    stays: 'Everything that grows stays ON the wall; only very short tips may poke past its edge.',
  },
};

/** Strip `n` of a cave, painted over its outline (assets/hshooter2-walls.ts);
 * every one after the first carries on from the end of the last. */
export function wallPrompt(world: HShooter2World, place: Shooter2Place, n: number): string {
  const { walls, form, strips } = world.caves[place];
  const open = said(world.open);
  const words = FORM_WORDS[form];
  const first = n === 0;
  // What a level's last stretch leads to has been painted right across the way.
  const last = place !== 'boss' && n === strips.length - 1;
  const stretch = `one stretch of a side-scrolling arcade shooter, seen exactly side-on: ${words.way} that a small craft flies through from left to right`;
  return [
    first
      ? `The attached picture is the collision outline of ${stretch}.`
      : `The attached picture is ${stretch}. It is half finished. The LEFT part is already painted; everything to its right is still a plain outline. Keep the painted left part EXACTLY as it is, unchanged in place, scale, colour and light, and paint the rest so the walls carry straight on from it without any visible line, step or change of brightness.`,
    `Grey shapes are solid wall: the mass hanging down from the top edge is the ceiling, the mass rising from the bottom edge is the floor, and any grey shape in the middle is ${words.adrift}. Flat magenta (#FF00FF) is the ${open} the craft flies through.`,
    `Repaint ${first ? 'the grey shapes' : 'every remaining grey shape'} as finished walls of this place: ${said(walls)}. In this stretch the walls are ${said(strips[n] ?? strips.at(-1)!)}. ${last ? `All of that is IN the ceiling and the floor, and nothing of it stands across the way: the ${open} runs on between them, as tall as in the outline, right to the right edge of the picture. ` : ''}${first ? '' : 'The change from the painted part to this is gradual. '}${place === 'boss' ? 'The final battle is fought here, so it looks more dangerous than what came before. ' : ''}Paint the walls as ${words.mass}. Where a wall meets the ${open} ${words.edge} the ${open}, with dark gaps between them. The same materials run right up to the edge. NO separate band, ribbon, trim, outline, glow, slime or moss line follows the edge. The light is soft and pale, so the outermost pieces are clearly lighter than the wall behind them; deeper into the wall everything grows darker and quieter. No grey remains.`,
    `KEEP THE SILHOUETTE: every wall stays where it is, at the same size, with the same ${words.kept}. Do not add walls, pillars, arches, bridges, chains, ropes or floating objects in the open space; do not close, narrow or fill the tunnel, which stays wide open at both ends of the picture; do not remove ${words.keep}. ${words.stays}`,
    `THIN WALLS STAY THIN. In many places a wall is only a narrow band along the top or bottom edge of the picture. Paint it as that same narrow band, with correspondingly small details on it; never thicken a wall to make room for something. Everywhere along the picture the ${open} is exactly as tall as it is in the outline, and the outer faces of the outermost pieces lie exactly on the outline.`,
    `KEEP ALL OF THE ${open.toUpperCase()} FLAT PURE MAGENTA (#FF00FF): no background, sky, water, bubbles, light rays, fog, glow, gradient or shadow in it. The walls themselves contain no magenta, pink or bright purple.`,
    'This is a flat side-on cross-section with no perspective: no top face of the ground is visible.',
    ILLUSTRATED,
    'No craft, characters, creatures, pickups, signs, text, UI, frame or border. Same canvas, same framing, same scale.',
  ].join(' ');
}

export const farPrompt = (world: HShooter2World, place: Shooter2Place) =>
  `Paint one very wide panorama of the FAR BACKGROUND of a side-scrolling arcade shooter, seen exactly side-on: ${said(world.caves[place].far)}. The game's walls, craft, enemies and bright bullets are painted separately and drawn IN FRONT of this picture, so paint only what is FAR AWAY, as if through deep haze: layer behind layer, each layer paler and softer than the one in front. ${place === 'boss' ? 'The final battle is fought in front of it, so it looks more dangerous than what came before. ' : ''}Keep all of it quiet: middling-dark tones, low contrast, no bright white, no strong glow, no hard black outlines, no sharp small detail. Nothing near the camera: no close rock, plants, floor, ceiling, ledge or frame around the picture. The middle of the height is the calmest and emptiest, because the fighting happens there. ${ILLUSTRATED} Scenery only: no craft, creature, person, text, letters, logo, UI, frame or border. One continuous picture that fills the canvas from edge to edge.`;

/** How the ship and the flagship are seen in the pictures a story card's
 * painter looks at (`cardPrompt`). */
export const CARD_VIEWS = {
  ship: 'exactly from the side, nose to the right',
  boss: 'exactly from the side, facing left',
  view: 'their flat side-on view',
} as const;
