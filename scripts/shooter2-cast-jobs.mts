// Shooter V2 lab: writes the job files that paint one game's enemies, pickups,
// shots, blasts, boss and boss ground, for shooter2-lab.mts to send.
//
//   npx tsx scripts/shooter2-cast-jobs.mts <world.json> <out dir>
//
// world.json holds what a game's own design would say: the look of each enemy,
// the boss and the ground it is fought over. Everything else is fixed wording.
// With `fleets` in it, jobs-levels.json is written too: later levels' own craft,
// their mines, lightning and low cloud.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface World {
  /** The other side's colours and make, in one sentence. */
  enemies: string;
  craft: Record<'popcorn' | 'weaver' | 'tank' | 'turret' | 'kamikaze' | 'pod', string>;
  pickups: Record<'spread' | 'rapid' | 'shield' | 'bomb' | 'missile', string>;
  shots: { player: string; enemy: string };
  boss: string;
  bossGround: string;
  /** Later levels' own craft, by level: six each, the last one new there. */
  fleets?: Record<string, { enemies: string; craft: [string, string][] }>;
  mine?: string;
}
const MODEL = 'meta:muse-image-2.0';
const world = JSON.parse(readFileSync(resolve(process.argv[2]!), 'utf8')) as World;
const out = process.argv[3]!;
mkdirSync(resolve(out), { recursive: true });

const PAINTED =
  'Polished hand-painted 2D game art, like a modern hand-drawn arcade shooter: clean confident shapes, a thin dark outline around the whole silhouette, smooth cel shading with three or four tones per colour, and sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look. No photorealism, 3D rendering or blur.';
const GREEN =
  'The entire background, including any gap enclosed by an object, is perfectly flat solid #00ff00 green with nothing in it: no shadows, flames, trails, lines, borders, numbers or text. The objects themselves use no bright green and have no glow beyond their outline.';
const FROM_ABOVE =
  'seen from STRAIGHT ABOVE (a flat plan view, no perspective, no tilt), nose pointing to the BOTTOM of the picture and engines at the TOP, because it flies down the screen toward the player';

const fleet = (
  look: string,
  craft: readonly string[],
) => `A sprite sheet of exactly SIX different enemy aircraft for a vertical arcade shooter, in a tidy grid of three columns and two rows, one aircraft centred in each cell with wide empty margins all round so none touches another or the edge. Every aircraft is ${FROM_ABOVE}. Every one is PERFECTLY SYMMETRICAL left to right.
They are one fleet and share one look: ${look}
Top row, left to right:
1. ${craft[0]}
2. ${craft[1]}
3. ${craft[2]}
Bottom row, left to right:
4. ${craft[3]}
5. ${craft[4]}
6. ${craft[5]}
Each has its own bold silhouette that a player tells apart at a glance when it is only as large as a thumbnail: few large shapes, big clear colour areas, one bright accent. All are lit from straight above. No people, faces, text, letters, numbers, logos, exhaust flames, smoke, bullets or scenery. ${PAINTED} ${GREEN}`;
const { popcorn, weaver, tank, turret, kamikaze, pod } = world.craft;
const cast = fleet(world.enemies, [popcorn, weaver, tank, turret, kamikaze, pod]);

const pickups = `A sprite sheet of exactly FIVE small objects for a vertical arcade shooter, in a tidy grid of three columns and two rows: three in the top row, two in the bottom row at the left and in the middle, and nothing at all in the bottom right cell. Each object is centred in its cell with wide empty margins all round.
Top row, left to right:
1. ${world.pickups.spread}
2. ${world.pickups.rapid}
3. ${world.pickups.shield}
Bottom row:
4. ${world.pickups.bomb}
5. ${world.pickups.missile}
The first four are a matching set of power-ups: the same round frame, size and weight, each with its own strong colour and one large simple emblem, readable when it is only as large as a thumbnail. No people, faces, text, letters, numbers or logos. ${PAINTED} ${GREEN}`;

const glows = `A sprite sheet of exactly SIX glowing shots for a vertical arcade shooter, in a tidy grid of three columns and two rows, one centred in each cell with wide black margins all round.
Top row, left to right, all fired by the player and flying UP the picture (${world.shots.player}):
1. a slim bright bolt, about four times as tall as it is wide, pointed at the top, with a white-hot middle and a short fading tail at the bottom;
2. a small rounded teardrop bolt, about twice as tall as it is wide, rounded at the top;
3. a big powerful charged blast, a broad crescent wave of energy bulging toward the top, with a white-hot front edge.
Bottom row, left to right:
4. a perfectly round enemy shot (${world.shots.enemy}): a small white middle inside a thick, strongly coloured ball with a crisp edge;
5. a larger, heavier enemy shot of the same colours: a perfectly round ball with a white middle and a second bright ring around it;
6. an engine flame pointing DOWN the picture: a tapering tongue of fire, broad and white-hot at the top, gold in the middle, thin and orange at the bottom.
Each is only its own light: saturated colours, bright and clean, painted with smooth hand-drawn shapes. No smoke, sparks scattered about, rays, lens flare, aircraft, text, letters, numbers, lines or borders. NOT pixel art, no photorealism. The entire background is perfectly flat pure black #000000 with nothing in it, black right up to each glow's soft edge.`;

const blast = `A sprite sheet of one hand-drawn EXPLOSION animation for a 2D arcade shooter, seen from straight above, in exactly EIGHT frames: a tidy grid of four columns and two rows, read left to right, top row first. Every frame shows the same round blast centred in its cell, with black margins all round so that no frame touches another.
Top row: 1. a small white-hot star-shaped flash; 2. a bright yellow-white ball bursting outward; 3. a big round fireball of rolling golden and orange puffs, white in the middle; 4. the fireball at its largest, deep orange and red puffs with a yellow middle.
Bottom row: 5. the ball breaking up into a ring of orange puffs, dark and empty in the middle; 6. a wider, thinner broken ring of dull red puffs with a few glowing embers; 7. a few small dim red wisps far apart; 8. only a few tiny fading embers.
Bold rounded cartoon fire shapes with three or four clean tones, like a hand-drawn animated film. No smoke, debris, aircraft, text, letters, numbers, lines or borders. NOT pixel art, no photorealism. The entire background is perfectly flat pure black #000000.`;

const boss = `Paint exactly ONE isolated enemy flagship, the giant final boss of a vertical arcade shooter, ${FROM_ABOVE}. The ship: ${world.boss} It is much wider than it is long: its wings reach almost from the left edge of the picture to the right edge, and its length is about three fifths of its width. In the exact middle of its hull sits one large round glowing power core, its weak point, clearly the brightest thing on it. It is PERFECTLY SYMMETRICAL left to right about the vertical centre line. It belongs to this fleet: ${world.enemies} Huge, menacing and richly detailed, yet with a bold clear silhouette and big readable colour areas. Lit from straight above. No people, faces, text, letters, numbers, logos, exhaust flames, smoke, bullets, scenery or second object. ${PAINTED} The whole ship is visible with a clear margin on every side. ${GREEN}`;

const bossGround = `Paint one very tall strip of the GROUND FAR BELOW, seen by a pilot looking STRAIGHT DOWN from high in the air, for a vertical arcade shooter. It is a map-like plan view: everything is seen from directly above, at the SAME small scale from the bottom edge to the top edge. There is no horizon, no sky, no side of any cliff or building, no vanishing point, and nothing gets smaller or paler toward the top. The world: ${world.bossGround} The final battle is fought over this place, so it looks more dangerous than what came before, but the game's ships and bright bullets are drawn IN FRONT of it, so keep all of it quiet: dark to middling tones, soft low contrast, gentle broad shapes, small dim lights only, no bright white, no strong glow, no hard black outlines. Keep the middle half of the width the calmest and put the interesting things toward the left and right. A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork and smooth shading. This is NOT pixel art: no visible square pixels, no dithering, no retro game look; no photorealism or 3D rendering. Scenery only. No aircraft, creature, person, face, giant object, bullet, text, letters, numbers, logo, UI, watermark, frame or border. One continuous picture filling the whole canvas edge to edge, not a collage or panels.`;

const tries = (name: string, count: number, prompt: string, width: number, height: number) =>
  Array.from({ length: count }, (_, n) => ({
    name: `${name}-${n + 1}`,
    model: MODEL,
    prompt,
    width,
    height,
  }));
writeFileSync(
  resolve(out, 'jobs-1.json'),
  JSON.stringify(
    {
      budget: 'shooter-v2-trial',
      limitUsd: 5.4,
      out,
      jobs: [
        ...tries('cast', 3, cast, 2304, 1536),
        ...tries('pickups', 2, pickups, 1536, 1024),
        ...tries('glows', 2, glows, 1536, 1024),
        ...tries('blast', 2, blast, 2048, 1024),
        ...tries('boss', 3, boss, 2048, 1280),
        ...tries('ground', 1, bossGround, 1024, 4096),
      ],
    },
    null,
    1,
  ),
);
console.log(join(out, 'jobs-1.json'));

if (world.fleets) {
  const mine = `Paint exactly ONE small isolated object for a vertical arcade shooter: ${world.mine}. Bold, simple and readable when it is only as large as a thumbnail. Lit from straight above. No people, faces, text, letters, numbers, logos, flames, smoke, chain, water, scenery or second object. ${PAINTED} It is centred with wide empty margins on every side. ${GREEN}`;
  const lightning = `A sheet of exactly THREE different LIGHTNING BOLTS for a 2D arcade shooter, side by side in three equal columns with wide black gaps between them. Each bolt is one long, jagged, nearly vertical strike that runs without a break from the very top edge of the picture to the very bottom edge, about a tenth as wide as it is tall, with a thick white-hot core, a pale ice-blue edge and two or three thin short side branches. Bold clean hand-drawn shapes with crisp corners, like a hand-drawn animated film. No clouds, ground, sparks scattered about, text, letters, numbers, lines or borders. NOT pixel art, no photorealism. The entire background is perfectly flat pure black #000000.`;
  const wisps = `A sheet of exactly TWO long drifting banks of thin CLOUD seen from straight above, for a 2D arcade shooter, one above the other with a wide black gap between them. Each is a broad, soft, torn veil of mist, about three times as wide as it is tall, thickest in the middle and fading away softly to nothing on every side well before the edge of the picture. Hand-painted, smooth, in pale grey-white only, with gentle streaks where the wind pulls it. No hard outline, sky, ground, moon, stars, objects, text, lines or borders. NOT pixel art, no photorealism. The entire background is perfectly flat pure black #000000.`;
  const jobs = [
    ...Object.entries(world.fleets).flatMap(([level, { enemies, craft }]) =>
      tries(
        `fleet-${level}`,
        3,
        fleet(
          enemies,
          craft.map(([, looks]) => looks),
        ),
        2304,
        1536,
      ),
    ),
    ...tries('mine', 2, mine, 1024, 1024),
    ...tries('lightning', 2, lightning, 1536, 2048),
    ...tries('wisps', 2, wisps, 2048, 1536),
  ];
  const plan = { budget: 'shooter-v2-trial', limitUsd: 5.4, out, jobs };
  writeFileSync(resolve(out, 'jobs-levels.json'), JSON.stringify(plan, null, 1));
  console.log(join(out, 'jobs-levels.json'));
}
