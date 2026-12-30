// What the painter of a V2 vertical shooter is asked for. The fixed wording was
// worked out with Muse Image 2.0 in the trial of 2026-12-22 (its profile: exact
// sizes, no pixel-art words, pictures named in the order they are attached);
// a game's own part of it comes from its world (shooter2-world.ts).
import { NECK_UP } from '../assets/character-pipelines/prompts';
import type { StoryArtRole } from '../assets/game-art';
import { PILOT_CARDS, type PilotCard, type ShipView } from '../assets/shooter2-cards';
import type { Shooter2Fleet, Shooter2Ground, Shooter2World } from './shooter2-world';

export const SHOOTER2_ART_VERSION = 'shooter2-art-v3';

export const PAINTED =
  'Polished hand-painted 2D game art, like a modern hand-drawn arcade shooter: clean confident shapes, a thin dark outline around the whole silhouette, smooth cel shading with three or four tones per colour, and sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look. No photorealism, 3D rendering or blur.';
export const GREEN =
  'The entire background, including any gap enclosed by an object, is perfectly flat solid #00ff00 green with nothing in it: no shadows, flames, trails, lines, borders, numbers or text. The objects themselves use no bright green and have no glow beyond their outline.';
const BLACK = 'The entire background is perfectly flat pure black #000000';
const FROM_ABOVE =
  'seen from STRAIGHT ABOVE (a flat plan view, no perspective, no tilt), nose pointing to the BOTTOM of the picture and engines at the TOP, because it flies down the screen toward the player';

/** Joins a described thing to the sentence around it. */
export const said = (text: string) => text.replace(/[.;,\s]+$/, '');
export const upper = (text: string) => text[0]!.toUpperCase() + text.slice(1);

export const shipPrompt = ({ ship }: Shooter2World) =>
  `Paint exactly ONE isolated player ship for a vertical arcade shooter, seen from STRAIGHT ABOVE (a flat plan view, no perspective, no tilt), nose pointing to the TOP of the picture and engines at the BOTTOM. The ship: ${said(ship.look)}. It must be PERFECTLY SYMMETRICAL left to right about the vertical centre line: both wings identical in shape, colour and markings, nothing on one side only. Lit from straight above, so neither side is darker than the other. A slender round hull clearly narrower than the wings, wings clearly thinner than the hull, wingspan about two thirds of the ship's length. Bold, simple, instantly readable at small size, with bright colours that stand out on a dark ground. Nobody visible inside; any canopy is dark reflective glass. No people, faces, text, letters, numbers, logo, exhaust flames, smoke, shadow, scenery or second object. ${PAINTED} The whole ship is visible, centred and large, with clear margin on every side. The entire background, including any gap enclosed by the ship, is perfectly flat solid #00ff00 green; the ship itself uses no bright green.`;

/** Paints over the guide board (assets/shooter2-roll.ts); the ship is attached. */
export const rollPrompt = ({ ship }: Shooter2World) =>
  `This image is a sprite sheet for a 2D arcade shooter: ONE ship, seen from straight above with its nose to the top, doing a barrel roll about its long axis. There are nine frames on flat green: five in the top row and four in the bottom row. The TOP LEFT frame is the finished ship, level. The other eight are rough computer-made guides of that same ship rolled further and further onto its right side: 22, 45, 67 and 90 degrees along the top row (at 90 degrees the ship is exactly on its side, so it is only as wide as its hull), then 112, 135, 157 and 180 degrees along the bottom row (the last is completely upside down).

Repaint the eight rough frames as clean finished art of exactly the ship in the top left frame: ${said(ship.parts)}. In the top row we still see its upper side, turning away. In the bottom row we see its UNDERSIDE: ${said(ship.underside)}. On top of the ship, so not to be seen from below: ${said(ship.onTop)}.

Each frame keeps exactly its guide's outline: the same width, length, angle, place and size. In the top row the LEFT wing is raised and looks larger, the right one is dipped and looks smaller. In the first three frames of the bottom row the RIGHT wing is the raised, larger one and the left wing is the smaller one; both wings are visible. The hull is straight and its long lines run straight from nose to tail. Do not turn any frame back toward level, do not widen a narrow frame, do not tilt the nose, do not move or resize anything. Fix the guides' faults: jagged edges, stretched smears, hard dark steps along the hull and blurry plain areas become crisp believable painted surfaces. The raised wing is a little lighter and the dipped wing a little darker, as in the guides. Leave the top left frame as it is.

Art style: ${PAINTED} All nine frames look like one hand-drawn animation. The background stays the same flat pure #00ff00 green with nothing in it: no shadows, flames, trails, lines, numbers or text. Nothing is added in the empty bottom right corner.

A further picture is attached as a reference only: @Image1 is the sprite sheet to repaint, as described above. @Image2 is the same ship, level, at full size: every frame is this exact ship. Do not copy the reference's layout.`;

export const fleetPrompt = (fleet: Shooter2Fleet) =>
  `A sprite sheet of exactly SIX different enemy aircraft for a vertical arcade shooter, in a tidy grid of three columns and two rows, one aircraft centred in each cell with wide empty margins all round so none touches another or the edge. Every aircraft is ${FROM_ABOVE}. Every one is PERFECTLY SYMMETRICAL left to right.
They are one fleet and share one look: ${said(fleet.look)}.
Top row, left to right:
1. ${said(fleet.popcorn)}.
2. ${said(fleet.weaver)}.
3. ${said(fleet.tank)}.
Bottom row, left to right:
4. ${said(fleet.turret)}.
5. ${said(fleet.kamikaze)}.
6. ${said(fleet.sixth)}.
Each has its own bold silhouette that a player tells apart at a glance when it is only as large as a thumbnail: few large shapes, big clear colour areas, one bright accent. All are lit from straight above. No people, faces, text, letters, numbers, logos, exhaust flames, smoke, bullets or scenery. ${PAINTED} ${GREEN}`;

export const pickupsPrompt = ({ pickups: { frame, missile } }: Pick<Shooter2World, 'pickups'>) => {
  const medal = (colour: string, emblem: string) =>
    `a ${said(frame).replace(/^an? /i, '')} glowing ${colour}, with a large emblem of ${emblem};`;
  return `A sprite sheet of exactly FIVE small objects for a vertical arcade shooter, in a tidy grid of three columns and two rows: three in the top row, two in the bottom row at the left and in the middle, and nothing at all in the bottom right cell. Each object is centred in its cell with wide empty margins all round.
Top row, left to right:
1. ${medal('blue', 'three bolts fanning out')}
2. ${medal('yellow', 'a double arrow pointing up')}
3. ${medal('cyan', 'a shield')}
Bottom row:
4. ${medal('red', 'a round bomb with a fuse')}
5. ${said(missile)}, seen from straight above, nose pointing to the top.
The first four are a matching set of power-ups: the same round frame, size and weight, each with its own strong colour and one large simple emblem, readable when it is only as large as a thumbnail. No people, faces, text, letters, numbers or logos. ${PAINTED} ${GREEN}`;
};

export const glowsPrompt = ({ shots }: Pick<Shooter2World, 'shots'>) =>
  `A sprite sheet of exactly SIX glowing shots for a vertical arcade shooter, in a tidy grid of three columns and two rows, one centred in each cell with wide black margins all round.
Top row, left to right, all fired by the player and flying UP the picture (${said(shots.player)}):
1. a slim bright bolt, about four times as tall as it is wide, pointed at the top, with a white-hot middle and a short fading tail at the bottom;
2. a small rounded teardrop bolt, about twice as tall as it is wide, rounded at the top;
3. a big powerful charged blast, a broad crescent wave of energy bulging toward the top, with a white-hot front edge.
Bottom row, left to right:
4. a perfectly round enemy shot (${said(shots.enemy)}): a small white middle inside a thick, strongly coloured ball with a crisp edge;
5. a larger, heavier enemy shot of the same colours: a perfectly round ball with a white middle and a second bright ring around it;
6. an engine flame pointing DOWN the picture: a tapering tongue of fire, broad and white-hot at the top, gold in the middle, thin and orange at the bottom.
Each is only its own light: saturated colours, bright and clean, painted with smooth hand-drawn shapes. No smoke, sparks scattered about, rays, lens flare, aircraft, text, letters, numbers, lines or borders. NOT pixel art, no photorealism. ${BLACK} with nothing in it, black right up to each glow's soft edge.`;

export const BLAST_PROMPT = `A sprite sheet of one hand-drawn EXPLOSION animation for a 2D arcade shooter, seen from straight above, in exactly EIGHT frames: a tidy grid of four columns and two rows, read left to right, top row first. Every frame shows the same round blast centred in its cell, with black margins all round so that no frame touches another.
Top row: 1. a small white-hot star-shaped flash; 2. a bright yellow-white ball bursting outward; 3. a big round fireball of rolling golden and orange puffs, white in the middle; 4. the fireball at its largest, deep orange and red puffs with a yellow middle.
Bottom row: 5. the ball breaking up into a ring of orange puffs, dark and empty in the middle; 6. a wider, thinner broken ring of dull red puffs with a few glowing embers; 7. a few small dim red wisps far apart; 8. only a few tiny fading embers.
Bold rounded cartoon fire shapes with three or four clean tones, like a hand-drawn animated film. No smoke, debris, aircraft, text, letters, numbers, lines or borders. NOT pixel art, no photorealism. ${BLACK}.`;

export const minePrompt = ({ mine }: Pick<Shooter2World, 'mine'>) =>
  `Paint exactly ONE small isolated object for a vertical arcade shooter: ${said(mine)}. Bold, simple and readable when it is only as large as a thumbnail. Lit from straight above. No people, faces, text, letters, numbers, logos, flames, smoke, chain, water, scenery or second object. ${PAINTED} It is centred with wide empty margins on every side. ${GREEN}`;

export const LIGHTNING_PROMPT = `A sheet of exactly THREE different LIGHTNING BOLTS for a 2D arcade shooter, side by side in three equal columns with wide black gaps between them. Each bolt is one long, jagged, nearly vertical strike that runs without a break from the very top edge of the picture to the very bottom edge, about a tenth as wide as it is tall, with a thick white-hot core, a pale ice-blue edge and two or three thin short side branches. Bold clean hand-drawn shapes with crisp corners, like a hand-drawn animated film. No clouds, ground, sparks scattered about, text, letters, numbers, lines or borders. NOT pixel art, no photorealism. ${BLACK}.`;

export const WISPS_PROMPT = `A sheet of exactly TWO long drifting banks of thin CLOUD seen from straight above, for a 2D arcade shooter, one above the other with a wide black gap between them. Each is a broad, soft, torn veil of mist, about three times as wide as it is tall, thickest in the middle and fading away softly to nothing on every side well before the edge of the picture. Hand-painted, smooth, in pale grey-white only, with gentle streaks where the wind pulls it. No hard outline, sky, ground, moon, stars, objects, text, lines or borders. NOT pixel art, no photorealism. ${BLACK}.`;

export const bossPrompt = ({ boss, fleets }: Shooter2World) =>
  `Paint exactly ONE isolated enemy flagship, the giant final boss of a vertical arcade shooter, ${FROM_ABOVE}. The ship: ${said(boss.look)}. It is much wider than it is long: its wings reach almost from the left edge of the picture to the right edge, and its length is about three fifths of its width. In the exact middle of its hull sits one large round glowing power core, its weak point, clearly the brightest thing on it. It is PERFECTLY SYMMETRICAL left to right about the vertical centre line. It belongs to this fleet: ${said(fleets.level1.look)}. Huge, menacing and richly detailed, yet with a bold clear silhouette and big readable colour areas. Lit from straight above. No people, faces, text, letters, numbers, logos, exhaust flames, smoke, bullets, scenery or second object. ${PAINTED} The whole ship is visible with a clear margin on every side. ${GREEN}`;

/** Paints over the boss, or over the first wreck for the second. */
export const wreckPrompt = ({ boss }: Pick<Shooter2World, 'boss'>, stage: 1 | 2) =>
  `Repaint this picture of a giant enemy flagship as the SAME ship ${stage === 1 ? 'damaged in battle' : 'almost destroyed, about to break apart'}. Keep the ship exactly where it is, at the same size and with the same outline, wings, engines, cannons and colours, and keep its glowing round power core in the exact middle in the same place. ${
    stage === 1
      ? `Add clear battle damage painted onto it: ragged holes and burnt tears in its ${said(boss.material)} with the dark inside showing through them, some cracked and missing plates with black burnt metal beneath, long scorch marks, and glowing cracks spreading out from the power core.`
      : `Add much heavier battle damage than it has now, painted onto it: big ragged holes and burnt tears in its ${said(boss.material)} with the dark inside and black charred frames showing through them, most plates cracked or missing with black burnt metal and glowing orange embers beneath, snapped cables, blackened engines, and deep glowing cracks spreading out from the power core, which now burns white-hot.`
  } The damage is spread over both sides and is easy to see when the picture is small. Same hand-painted style: a thin dark outline, clean cel shading, sharp fine detail; not pixel art. No smoke, flames, explosions, debris, text or second object. The entire background stays the same perfectly flat solid #00ff00 green, and nothing on the ship is bright green.`;

const aboutGround = (ground: Shooter2Ground, shows: string, boss: boolean) =>
  `Paint one very tall strip of the WORLD FAR BELOW, seen by a pilot looking STRAIGHT DOWN from high in the air, for a vertical arcade shooter. It is a map-like plan view: everything is seen from directly above, at the SAME small scale from the bottom edge to the top edge. There is no horizon, no sky, no side of any cliff or building, no vanishing point, and nothing gets smaller or paler toward the top. The world: ${said(ground.place)}. ${shows} ${boss ? 'The final battle is fought over this place, so it looks more dangerous than what came before. ' : ''}The game's ships, enemies and bright bullets are drawn IN FRONT of this picture, so keep all of it quiet: dark to middling tones, soft low contrast, gentle broad shapes, small dim lights only, no bright white, no strong glow, no hard black outlines. Keep the middle half of the width the calmest (${said(ground.middle)}) and put the interesting things (${said(ground.sides)}) toward the left and right, only now and then crossing the middle. A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork and smooth shading. This is NOT pixel art: no visible square pixels, no dithering, no retro game look; no photorealism or 3D rendering. Scenery only. No aircraft, airship, balloon, creature, person, face, giant object, bullet, text, letters, numbers, logo, UI, watermark, frame or border. One continuous picture filling the whole canvas edge to edge, not a collage or panels.`;

/** Strip `n` of a place, from the start of the level. Every strip after the
 * first is painted over `nextStripInput`. */
export const stripPrompt = (ground: Shooter2Ground, n: number, boss = false) =>
  n === 0
    ? aboutGround(
        ground,
        `This strip, from the bottom edge to the top: ${said(ground.strips[0]!)}.`,
        boss,
      )
    : `This tall picture is one long scrolling background, half finished. The BOTTOM part is already painted. Everything above it is still blank flat grey. Keep the painted bottom part EXACTLY as it is, unchanged in place, scale, colour and light, and paint the whole blank grey area above it so the picture carries straight on from it: every shape that is cut off at the top of the painted part continues upward without any visible line, step or change of brightness. No grey remains. ${aboutGround(ground, `The new part, from just above the painted part to the top edge: ${said(ground.strips[n]!)}.`, boss)}`;

/** Paints over `loopInput`: the piece that joins a place's end to its start. */
export const loopPrompt = (ground: Shooter2Ground) =>
  `This tall picture is part of one long scrolling background. Its BOTTOM fifth and its TOP fifth are already painted. The middle is still blank flat grey. Keep both painted ends EXACTLY as they are, unchanged in place, scale, colour and light, and paint the whole blank grey middle so that one continuous place runs from the bottom end to the top end: every shape that is cut off at the edge of either painted end carries on into the middle without any visible line, step or change of brightness. No grey remains. ${aboutGround(ground, `It shows: ${said(ground.strips[0]!)}.`, true)}`;

/** The game shows a closed ship with nobody in it, so no picture of the game
 * opens it up to seat the pilot. */
const SHUT =
  'Its cockpit is shut, as in the game: any canopy is closed, its glass showing only reflections, and nobody is seen in it or on it. No open cockpit, no seat, no hatch, no window with a face, no second craft like it.';
/** What the painter of a scene is told of the pictures of the ship and the
 * flagship: how each is seen there. */
export interface SeenFrom {
  ship: string;
  boss: string;
  view: string;
}
const SEEN_FROM_ABOVE: SeenFrom = {
  ship: 'from straight above, nose up',
  boss: 'from straight above with its prow down',
  view: 'their straight-from-above view',
};
export type SceneWorld = Pick<Shooter2World, 'scenes' | 'pilot' | 'place' | 'boss'> & {
  ship: { look: string };
};
const paintedLike = (view: string, only: string) =>
  `Style: the finished painted look of @Image1, with bold dark outlines, rich colour and clear shapes, on a fully painted background. Not pixel art, not a photograph. ${only} that fills the frame from edge to edge. The attached pictures are design references only: do not copy their flat backgrounds, their layout or ${view}. No words, letters, numbers, logos, frames, panels or user interface.`;

/** The game's cover, painted while looking at the finished ship (@Image1), the
 * finished flagship (@Image2) and the player's photo (@Image3) when there is
 * one. The pilot stands beside the ship: large enough to be recognised, and
 * the ship stays the closed machine the game flies. */
export function coverPrompt(
  world: SceneWorld,
  photo: boolean,
  seen: SeenFrom = SEEN_FROM_ABOVE,
): string {
  return [
    `Paint the cover picture of an arcade flying game. The world: ${said(world.place)}.`,
    photo
      ? `THE PILOT is the person in the photo @Image3, painted in the style of this picture and recognisable at a glance. ${NECK_UP} Below the neck they wear what the pilot of this game wears, not the clothes of the photo: ${said(world.pilot)}. Take nothing else from @Image3: not its background, its light or its look of a photograph.`
      : `THE PILOT: ${said(world.pilot)}.`,
    `THE SHIP (@Image1, seen there ${seen.ship}) must be recognisably that exact machine: ${said(world.ship.look)}. Show it from the front and slightly above, turned three quarters, and keep every one of those parts, colours and proportions; add no part the attached picture does not show. It is a real craft that one person fits inside, so it is much larger than the pilot. ${SHUT}`,
    `THE ENEMY FLAGSHIP (@Image2, seen there ${seen.boss}) must be recognisably that exact machine: ${said(world.boss.look)}, with one huge round glowing core in its middle.`,
    'Composition: a landscape picture. The pilot stands OUTSIDE the ship, in the foreground a little left of the middle, seen from the knees up and facing us, large, with a determined, joyful face and one hand resting on the hull. The ship stands right behind them and fills the middle and the right, whole, with no part cut off. They stand where such a ship would wait in this world: a landing pad, a deck, a dock or a ledge. The flagship hangs far away in the upper right, small and hazy with distance, but menacing. The whole head of the pilot, with whatever is worn on it, is inside the middle 60% of the height; the outer fifth at the top and at the bottom holds only scenery.',
    paintedLike(seen.view, 'One single landscape picture'),
  ].join('\n\n');
}

/** What the painter of a card is shown of the pilot: the game's cover, or the
 * part of it they are on, and with it the player's photo, when there is one. */
export type PilotSeen = 'cover' | 'cover and photo';

/** Who the pilot of a card is. Nothing of the face is put into words: a painter
 * told of a beard or a bald head paints a caricature of it. */
const pilotSeen = (seen: PilotSeen, cover: string, photo: string) =>
  seen === 'cover and photo'
    ? `the real person in the photo ${photo}; ${cover}, from this game's cover, shows the same person as this game paints them. ${NECK_UP} Whoever knows this person must recognise them at once: it is their own head and face, copied, and nothing about it is enlarged, stretched, smoothed or exaggerated. Take nothing else from ${photo}: not its clothes, its background, its light or its look of a photograph. Take only the person from ${cover}: not their pose, the place or the craft`
    : `the person in ${cover}, from this game's cover: the same head and face, the same hair, the same headwear if any, the same skin, and nothing about them is enlarged, stretched, smoothed or exaggerated. Take only the person from ${cover}: not their pose, the place or the craft`;

const sceneOf = ({ scenes }: SceneWorld, role: StoryArtRole, pilot: string) =>
  upper(said(scenes[role]).replaceAll('{pilot}', pilot)).replace(
    /([.!?] )the pilot/g,
    '$1The pilot',
  );

/** One story card, painted while looking at the finished ship (and, for the
 * boss's, the finished flagship; for the others, `pilot`), so the cards show
 * what is really flown. The boss's is always painted this way; the others when
 * they could not be painted together (`cardsPrompt`). */
export function cardPrompt(
  world: SceneWorld,
  role: StoryArtRole,
  pilot: PilotSeen | null,
  seen: SeenFrom = SEEN_FROM_ABOVE,
): string {
  const boss = role === 'boss';
  return [
    `Paint a wide story illustration for an arcade flying game. The world: ${said(world.place)}.`,
    `The scene: ${sceneOf(world, role, `the pilot (${said(world.pilot)})`)}.`,
    `THE SHIP (@Image1, seen there ${seen.ship}) is the most important thing in this picture and must be recognisably that exact machine: ${said(world.ship.look)}. Turn it to the angle this scene asks for, and keep every one of those parts, colours and proportions; add no part the attached picture does not show. ${SHUT}`,
    ...(boss
      ? [
          `THE FLAGSHIP (@Image2, seen there ${seen.boss}) must be recognisably that exact machine: ${said(world.boss.look)}, with one huge round glowing core in its middle.`,
        ]
      : pilot
        ? [
            `THE PILOT is ${pilotSeen(pilot, '@Image2', '@Image3')}. They are small in this scene, outside the ship, in the clothes of @Image2 and with true-to-life proportions: the whole height is seven times the height of the head, and the ship is about three and a half times as long as they are tall.`,
          ]
        : []),
    `Composition: ${
      boss
        ? 'the flagship stays in the right half, the ship in the lower middle, and the upper left quarter is calm dark sky, because words go there.'
        : 'the ship sits in the lower right two thirds of this wide low picture, whole, with no part cut off; the upper left quarter is calm with little in it, because words go there, and no head is in the upper two fifths.'
    }`,
    paintedLike(seen.view, 'One single wide picture'),
  ].join('\n\n');
}

/** The player's portrait beside the words of the story cards, painted while
 * looking at the pilot on the cover (`pilotOnCover`, @Image1) and at the player's
 * photo (@Image2). These games have no model sheet to cut one from, as the other
 * painted types do (own-portraits.ts); the one after a defeat is a repaint of
 * this one, as theirs is.
 *
 * Two pictures and no board of both with their names written on it: Muse Image
 * 2.0 paints such words into its picture (2026-12-27). */
export const portraitPrompt = (world: SceneWorld): string =>
  [
    'Paint ONE portrait for an arcade flying game: the head and shoulders of its pilot, one person alone, for a small square picture beside the words of the story.',
    `THE PILOT is ${pilotSeen('cover and photo', '@Image1', '@Image2')}.`,
    `Below the neck they wear what they wear in the first picture: ${said(world.pilot)}. Only its collar and shoulders are seen here.`,
    'Composition: a square picture, straight from the front at the height of the eyes. They look at us, calm and sure of themselves, with the mouth closed. The head, with all that is worn on it, is whole and in the middle, and fills about two thirds of the height, with a little free ground above it. The shoulders run off the lower edge. No hands are seen, and nothing is held.',
    'Behind them is nothing at all: one plain, very dark blue ground (#0d1d31), a little lighter (#1f4a63) around the head, the same in every corner. No scenery, no craft, no second person, no frame, no border.',
    'Style: the finished painted look of the first picture: a thin dark outline, clean smooth shading, clear light on the whole face, rich colour. Not pixel art, not a photograph. No words, letters, numbers or logos.',
  ].join('\n\n');

const PANELS: Readonly<Record<PilotCard, string>> = {
  intro: 'TOP',
  victory: 'MIDDLE',
  defeat: 'BOTTOM',
};

/** The three cards that show the pilot, as one picture: painted over their
 * layout (`cardLayout`, @Image1) while looking at the ship (@Image2), the cover
 * (`coverForCards`, @Image3) and the player's photo (@Image4) when there is one.
 *
 * The layout comes first and outranks the scenes: a painter who was told only
 * that it "says where things are" made the ship half as long to fit it into a
 * living room, and painted a glove twice, as the layout had it and as the scene
 * did. How large the pilot comes out follows the place more than the layout: in
 * an enormous hall as small as asked, in a workshop half as tall again. So the
 * line of each scene opens with how far away it is seen from.
 *
 * Every `@Image` counts, not every picture: Muse Image refuses more than ten in
 * one request. So a picture is named by it once or twice, then in words. */
export function cardsPrompt(
  world: SceneWorld,
  pilot: PilotSeen,
  from: ShipView = 'above',
  seen: SeenFrom = SEEN_FROM_ABOVE,
): string {
  const drawn = from === 'side';
  return [
    `@Image1 is ONE tall unfinished sheet: three wide story pictures of an arcade flying game, one above the other, parted by two plain black bars. In each picture there is so far only a plain blue-grey ground, ${drawn ? 'the ship' : 'a flat sand-coloured shape that keeps the place of the ship'} and, left of it, a flat grey figure that keeps the place of the pilot. Finish the sheet as one painting. The two bars stay where they are, straight, flat black and empty, from the left edge to the right edge, and nothing reaches over them. No plain ground${drawn ? ' and' : ', no sand-coloured shape and'} no grey figure is left.`,
    [
      'WHAT IS FIXED, in all three pictures alike, whatever a scene says:',
      '- These are very wide views from far back, as of a big aircraft in its hangar. The machine is the large thing in them, and the person beside it is a small figure.',
      `- THE PILOT takes the place of the grey figure in the lower left corner,${drawn ? '' : ' within the first fifth of the width,'} standing or sitting as it does, whole from the soles to the top of the head, and is no taller than it. All of the pilot, the head too, is in the LOWER HALF of the picture, with only quiet scenery above. It is a grown adult with a head as small as the figure's oval head, seven of them to the whole height: a big head on a short body is wrong, and so is a cartoon figure or a doll.`,
      '- The pilot is always left of the ship, never in front of it or right of it. Whatever a scene lets the pilot meet or touch comes to that corner.',
      drawn
        ? '- THE SHIP stays exactly as it is drawn there: the same place, the same length, the same outline, every part of it once and where it is. Where a scene speaks of another pose of the ship or of a part of it, the drawing is right and the words are not.'
        : '- THE SHIP takes the place of the sand-coloured shape and is exactly as long as it, end to end. We look at it across its whole length, from the side and a little from the front and from above: its tail is beside the pilot, its nose points to the right edge. It stands level on the ground, as on the cover: its top up, its canopy on top, its wings spread flat to both sides. A ship seen from the front, so that its length does not show, is wrong, and so is one that lies on its side or has a wing in the air.',
      '- The ship is a craft as long as a bus, three and a half times as long as the pilot is tall. It fills three quarters of the width of the picture, from beside the pilot until it almost touches the right edge. It is never made smaller to make room for something else.',
      '- Every place is built around these two at that scale: a workshop is as large as a hangar, a living room as large as a ballroom, with its walls and furniture far behind the ship. Whatever else a scene speaks of is back there too, behind the ship and partly hidden by it.',
    ].join('\n'),
    PILOT_CARDS.map(
      (role) =>
        `${PANELS[role]} picture, a very wide view from far back in a vast place, the pilot a small figure in the lower left corner, beside the huge ship: ${sceneOf(world, role, 'the pilot')}.`,
    ).join('\n'),
    'Each picture has its own place and its own light. The BOTTOM one is a game that was lost: there the pilot sits, and the face is plainly SAD, also where the scene speaks of a smile or of hope: the inner ends of the eyebrows drawn up, the corners of the mouth turned down, the lips closed, the eyes lowered, the shoulders hanging. No smile and no teeth in that picture.',
    `THE SHIP is one and the same in all three pictures (@Image2, seen there ${seen.ship}) and must be recognisably that exact machine: ${said(world.ship.look)}. Keep every one of those parts, colours and proportions; add no part the attached picture does not show. ${SHUT}`,
    `THE PILOT is one and the same person in all three pictures: ${pilotSeen(pilot, '@Image3', '@Image4')}.${
      pilot === 'cover and photo'
        ? ` The clothes are the same in all three, those of the cover: ${said(world.pilot)}.`
        : ' The clothes are the same in all three, those of the cover.'
    }`,
    'ONE STYLE: the three pictures are painted by one hand on one day, like three frames of one film. In all of them the pilot has the same head, the same face, the same thin dark outline, the same clean shading and the same colours as on the cover. The face is clearly and evenly lit and turned toward us far enough that three quarters of it are seen; only its expression changes. There is exactly one pilot in each picture; anyone else a scene speaks of is farther back and smaller.',
    `Style: the finished painted look of the cover and of the picture of the ship, with bold dark outlines, rich colour and clear shapes, on fully painted backgrounds that fill each picture from edge to edge. Not pixel art, not a photograph. The attached pictures other than the sheet are design references only: do not copy their backgrounds${drawn ? '' : ` or ${seen.view}`}. No words, letters, numbers, logos, frames or user interface.`,
  ].join('\n\n');
}
