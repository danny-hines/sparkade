// What the painter of a V2 racer is asked for, from the game's world
// (racing2-world.ts) and from what is on the template it paints over
// (racing2-templates.ts). The wording was worked out on five rides and five
// places (2026-12-26); what each odd sentence is there for is said beside it.
import { isRacing2Creatures, type Racing2Race, type Racing2Ride } from '@sparkade/shared';
import type { StoryArtRole } from '../assets/game-art';
import { characterSheetPrompt, headWorn } from '../assets/character-pipelines/prompts';
import {
  racerBoard,
  shapeOf,
  type Back,
  type RacerBoard,
  type RacerBody,
} from '../assets/racing2-boards';
import {
  PROP_CELLS,
  WALLS,
  propCells,
  roomOf,
  standing,
  type PlacePicture,
  type PropCell,
  type Scenery,
} from '../assets/racing2-places';
import type { Spot } from '../assets/racing2-things';
import { anglePrompt, beastPrompt, nameOf } from './racing2-beasts';
import { laidOut, type CityWords, type Racing2Tailored } from './racing2-tailored';
import { EVEN, PLACES, RIDES, WATER, type SurfaceTemplate } from './racing2-templates';
import type { Racing2Person, Racing2Surface, Racing2World } from './racing2-world';

/** Of the wording and the cutting: other versions' paintings are not reused. */
export const RACING2_ART_VERSION = 'racing2-art-v6';

const said = (words: string) => words.trim().replace(/[.\s]+$/, '');

const PAINTED =
  'smooth painted shading with light, mid, shadow and deep shadow tones, small crisp highlights, sharp fine detail at the full resolution of this picture. NOT pixel art, NOT smooth plastic or clay, NOT a 3D render, no photorealism';
const FIGURE = `a polished hand-painted 2D game illustration, like a modern hand-drawn arcade racer: clean confident linework with a thin dark outline around the whole figure, believable materials with seams, scuffs and edge wear, folded cloth, ${PAINTED}`;
const SCENERY =
  'a polished hand-painted 2D game illustration, like the scenery of a modern hand-drawn arcade racer: confident painted shapes, rich colours, believable materials with grain, wear and small imperfections, soft painted light and shade, sharp fine detail at the full resolution of this picture. NOT pixel art, NOT flat vector shapes, NOT smooth plastic, NOT a 3D render, no photorealism';

const backWords = (back: Back) =>
  `flat pure ${back === 'green' ? 'green (#00ff00)' : 'magenta (#ff00ff)'}`;

/** Which background can be taken out of something of these colours again: green
 * for all but what is itself green. */
export function backFor(...words: readonly string[]): Back {
  const all = words.join(' ').toLowerCase();
  const count = (of: RegExp) => all.match(of)?.length ?? 0;
  const green = count(
    /\b(green|jade|emerald|lime|olive|mint|leaf|leaves|leafy|grass|grassy|turf|moss|mossy|ivy|vines?|ferns?|cactus|cacti|foliage)\b/g,
  );
  const pink = count(
    /\b(pink|magenta|purple|violet|lilac|mauve|fuchsia|plum|lavender|rose|orchid|indigo)\b/g,
  );
  return green > pink ? 'magenta' : 'green';
}
/** Green leaves are fine on magenta, and the other way about. */
const notIn = (back: Back) => (back === 'green' ? 'bright green' : 'pink, magenta or purple');

// ------------------------------------------------------------------- racers

/** The player from the front, the side and behind, which the board, the cover
 * and the story scenes are painted from. */
export function sheetPrompt({ who, outfit }: Racing2Person, photo: boolean): string {
  const clothes = `${said(outfit)}. ${headWorn(photo)} The clothes are roomy and practical, with something loose that covers the hips to the middle of the thigh. Hands empty.`;
  // The wording that keeps a likeness is the platformer hero's.
  if (photo)
    return `${characterSheetPrompt({ source: 'photo', outfit: clothes, style: 'painted' })}\n\nThe whole sheet is painted in this look, whatever was said of style above: ${FIGURE}.`;
  return [
    'Create a CHARACTER MODEL SHEET (turnaround) for a game: the same single character drawn three times, side by side in one row, full body from the top of the hair to the soles of the feet, each figure the same height and standing on the same ground line, evenly spaced with a wide gap between them.',
    'LEFT: FRONT view, facing the viewer. MIDDLE: SIDE view in strict profile facing RIGHT. RIGHT: BACK view, seen from behind.',
    'All three in the same neutral standing pose: feet slightly apart, arms relaxed at the sides, hands empty.',
    `The character is an invented adult: ${said(who)}. Adult proportions, healthy and athletic, not chibi.`,
    `Outfit, identical in all three views: ${clothes} Every piece shows in every view where it would be visible.`,
    `Art style: ${FIGURE}.`,
    'Background: perfectly flat solid #00ff00 green everywhere, no floor, shadow, scenery, frame, labels, text, letters, arrows or colour swatches. Do not use bright green in the character.',
  ].join('\n\n');
}

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const HANGS: Partial<Record<Racing2Ride, readonly [string, string]>> = {
  kart: ['the driver leans head and shoulders to the', ''],
  moto: ['the rider hangs the whole upper body out to the', ', that knee out'],
  jetski: ['the rider hangs the whole upper body out to the', ''],
};
/** Whoever is on it. */
const riderOf = (ride: Racing2Ride) =>
  ride === 'kart' ? 'driver' : ride === 'plane' ? 'pilot' : 'rider';
/** Nobody is seen on it: a person in the words would be painted sitting on top. */
const closed = (ride: Racing2Ride, body: RacerBody) => !!RIDES[ride].bodies[body].closed;

/** What the views on a board are. */
function viewsSaid(ride: Racing2Ride, board: RacerBoard): string {
  const { above, hangs, turns } = board;
  const it = RIDES[ride].called;
  const how = turns.at(-1)! > 14 ? 'clearly turned' : 'a little turned';
  const row = `in each row, from left to right, the ${it} turns step by step further to the right, from exactly behind (first) to ${how} (last), so no two views in a row are alike`;
  if (hangs.length > 1) {
    const [does, also] = HANGS[ride]!;
    return `${row}. The ${it} is the same in all three rows and only the ${riderOf(ride)} moves: in the top row ${does} LEFT${also}, in the middle row they sit upright, in the bottom row ${does} RIGHT${also}`;
  }
  if (ride === 'plane')
    return `${row}. The three rows are the same turns seen from three heights: in the top row from well above, as when it dives, so the whole upper side of the wings shows; in the middle row from a little above; in the bottom row from ${above.at(-1)! < 0 ? 'a little below, as when it climbs, so the underside of the wings shows' : 'almost level behind it, so the wings are narrow'}`;
  return above.length > 1
    ? `${row}. The top row is seen from a little above, the bottom row from almost level behind it, so less of its top shows`
    : row;
}

/** `angle`: only the views of that one, for an animal that is painted angle by
 * angle. */
export function racerPrompt(
  ride: Racing2Ride,
  body: RacerBody,
  racer: Racing2Person,
  back: Back,
  angle?: number,
): string {
  const player = body === 'player';
  const board = racerBoard(ride, shapeOf(body, racer.beast));
  const { cols, rows } = board;
  const n = cols * rows;
  const colour = backWords(back);
  const ground = `The background stays the same ${colour} everywhere, right up to the outline`;
  const sheet = player ? ' @Image2 shows the person: front, side and back.' : '';
  const person = player
    ? `the person of @Image2, seen from behind: the same skin and build, the same head as in the back view there, with the same headwear or the same hair, and the same clothes: ${said(racer.outfit)}`
    : `${said(racer.who)}, seen from behind, wearing ${said(racer.outfit)}`;
  // The models have no hair and are bare or helmeted as their shapes demand.
  const head = player
    ? " In a view from exactly behind we see only the back of the head, symmetrical: no cheek, no face. The model's head is bare only because it is a model: a cap, hat or other headwear that @Image2 shows is on the head in every view, seen from its back, just as in the back view there, and is never replaced by hair. Headwear, and hair that is tied up or stands high, rises above the model's head and stays in the middle of it."
    : '';
  // The only colours are the words': a grey model came back as grey metal.
  const clay =
    "The template's smooth grey surfaces are only a model of the shapes: none of that grey is left, and every surface becomes real painted material in the colours described here, with small details inside the same outline.";
  if (isRacing2Creatures(ride)) {
    const ask = {
      ride,
      beast: racer.beast!,
      vehicle: said(racer.vehicle),
      person,
      player,
      turns: board.turns,
      colour,
      notIn: notIn(back),
      head,
      clay,
      style: `${FIGURE}. Sunlight comes from the upper left.`,
    };
    return angle === undefined ? beastPrompt(ask) : anglePrompt(ask, angle);
  }
  if (ride === 'runner')
    return [
      `@Image1 is an animation sheet for an arcade running game: ${n} poses of one runner, ${COUNT[rows]} rows of ${cols}, on a ${colour} background, as a plain smooth grey model. The camera is always BEHIND the runner, who runs away from us. In every row, columns 1 to 8 are the eight steps of one running stride, in order; column 9 is a leap in the air${player ? '; column 10 is a stumble, bent forward with the arms thrown out' : ''}. The top row is seen from exactly behind; ${player ? 'in the bottom row the same poses are turned a very little to the right' : 'in the middle row the same poses are turned a little to the right; in the bottom row they are turned further to the right'}.${sheet}`,
      `Repaint the runner in every pose of @Image1 as finished art: ${person}. It is exactly the same runner in all ${n} poses: the same head, hair, headwear if any, build, clothes, colours, stripes and shoes, the same size, lit the same way. Only the arms and legs move.`,
      'This will be played as an animation, so each pose must match the template exactly: the head, shoulders, hips, elbows, hands, knees and feet stay where they are and as large as they are, and no pose is swapped, repeated, evened out or left out. Look closely at each leg. Where the template shows a long pale oval, that foot is kicked up behind and we look straight at the sole of the shoe. Where it shows the back of a shoe low down, that foot is planted or swinging forward and we see its heel. A leg that looks short points towards or away from us: keep it just as short. The hands are loose fists.',
      `The runner always faces away from us and looks straight ahead.${head} ${clay} Give the runner a natural neck, shoulders and back. The clothes are loose sportswear with natural folds, never skin-tight, and what covers the hips hangs straight to the middle of the thigh in every pose. The figure stays the template's slightly cartoonish build.`,
      `No shadow, ground, scenery, dust, motion lines, text, numbers or logos. No ${notIn(back)} in the runner. ${ground} and also in every gap between arms, legs and body.`,
      `Art style: ${FIGURE}. Sunlight comes from the upper left.`,
    ].join('\n\n');
  const it = RIDES[ride].called;
  const water = ride === 'jetski';
  const flies = ride === 'plane';
  const seen = !closed(ride, body);
  const camera = flies
    ? 'The camera is always BEHIND it: we look at its tail, and it flies away from us.'
    : 'The camera is always BEHIND it and only a little above it, as in the race itself: we look at its tail, and it drives away from us.';
  const mouths =
    'Each round mouth at the back, where the template has a pale disc, glows warmly inside, with no flame, smoke or trail coming out.';
  const parts = {
    jetski:
      'The round nozzle low in the stern is an open dark ring, with no water, spray, foam or trail coming out. There is no water anywhere: the whole hull shows down to its bottom edge, as in the template.',
    plane: `${mouths} Every wing, fin and tip keeps the template's outline, and nothing is added to it: no propeller, no wheels, no landing gear, no weapons.`,
    other: `${mouths} Wheels stand still, with no blur.`,
  };
  return [
    `@Image1 is a guide sheet for an arcade racing game: ${n} views of one ${it}${seen ? ` and its ${riderOf(ride)}` : ''}, ${COUNT[rows]} ${rows > 1 ? 'rows' : 'row'} of ${COUNT[cols]}, on a ${colour} background, as a plain smooth grey model. ${camera} The views: ${viewsSaid(ride, board)}.${sheet}`,
    `Repaint what is in every view of @Image1 as finished art. The ${it}: ${said(racer.vehicle)}. ${
      seen
        ? `The ${riderOf(ride)}: ${person}. It is exactly the same ${it} and the same person`
        : `It is completely closed, with nobody on it or in sight: no person, head, figure or seat anywhere. It is exactly the same ${it}`
    } in all ${n} views: the same colours, parts, markings and proportions, only turned.`,
    `Keep the template's camera, angle, size and place exactly: in every view the outline${seen ? `, every part of the ${it}, and the back, arms, legs and head of the person stay` : ` and every part of the ${it} stay`} where they are and as large as they are, and each view keeps its own turn.${seen ? ' The person always faces away from us, towards the front, and never looks back.' : ''} Do not show more of the top than the template does, do not turn anything towards us, and do not make the views alike. ${clay}${seen ? ` Give the person a natural adult neck, shoulders and back, in clothes with real, loose folds that cover the hips and seat completely in every view, without clinging.${head}` : ''}`,
    `${parts[water ? 'jetski' : flies ? 'plane' : 'other']} No shadow, ground, scenery, motion lines, text, numbers or logos. No ${notIn(back)} in any part of it. ${ground} and also in every gap between its parts.`,
    `Art style: ${FIGURE}. Sunlight comes from the upper left.`,
  ].join('\n\n');
}

// ------------------------------------------------------------------- places

const FLAT =
  'This picture is wrapped onto 3D shapes in a game, so it must be perfectly flat and straight-on, with no perspective, no camera tilt, no vignette, no dark or faded borders, no large shadows and no light falling from one side: the light is even all over. Paint right up to all four edges.';
const NONE = 'No people, creatures, vehicles, text, letters, numbers, logos or watermarks.';
const ROUND =
  'It goes all the way round the player, so the left edge and the right edge must match in height, colour and brightness, and no part is much brighter or busier than the rest. No frame and no border.';
const setting = ({ setting: words }: Racing2World) => `The world of the game: ${said(words)}.`;

export function skyPrompt(world: Racing2World, race: Racing2Race): string {
  const { sky } = PLACES[world.place];
  return [
    `@Image1 is a plain template of the far view all round a race track: ${sky.is}.`,
    `${setting(world)} Repaint the template as finished art: ${said(world.skies[race].view)}.`,
    `The colours are already about right in the template. ${sky.keep} ${ROUND}`,
    NONE,
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}

const SURFACE_OF: Record<Exclude<PlacePicture, 'props'>, Racing2Surface> = {
  road: 'track',
  trail: 'track',
  ground: 'ground',
  rock: 'side',
  inner: 'beyond',
  water: 'water',
};
export const surfaceOf = (world: Racing2World, picture: Exclude<PlacePicture, 'props'>) =>
  world.surfaces[SURFACE_OF[picture]];

export function placePrompt(world: Racing2World, picture: Exclude<PlacePicture, 'props'>): string {
  const template: SurfaceTemplate | undefined =
    picture === 'water' ? WATER : PLACES[world.place].surfaces[picture];
  if (!template) throw new Error(`${world.place} has no ${picture}`);
  return [
    `@Image1 is a plain two-coloured template of ${template.is}.`,
    `${setting(world)} Repaint the template as finished art. What it is in this game: ${said(surfaceOf(world, picture).look)}.`,
    template.keep,
    FLAT,
    NONE,
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}

const WHERE: Record<PropCell, string> = {
  first: 'Top row, first column',
  second: 'Top row, second column',
  third: 'Top row, third column',
  fourth: 'Top row, fourth column',
  wide: 'Bottom row, across the first and second column',
  last: 'Bottom row, fourth column',
};
/** The one picture without a template: every game invents these shapes. */
export function propsPrompt(world: Racing2World, back: Back): string {
  const { place } = world;
  const cells = propCells(place);
  const spots = cells.map((cell) => {
    const room = roomOf(place, cell);
    const size =
      cell === 'wide'
        ? 'about twice as wide as it is tall, filling both columns'
        : room < 0.5
          ? 'slim, as tall as the row and at most a third as wide'
          : room < 0.8
            ? 'as tall as the row and narrower than its column'
            : 'as large as its space allows';
    return `- ${WHERE[cell]}, ${size}: ${said(world.objects[cell])}.`;
  });
  return [
    `@Image1 is an empty sheet, ${backWords(back)} all over. Paint ${COUNT[cells.length]} separate objects for a racing game on it and keep its colour as the background. The sheet is an invisible grid of four equal columns and two equal rows, with one object in the middle of each space:\n${spots.join('\n')}\n- Every other space of the bottom row stays empty background.`,
    `${setting(world)} All ${COUNT[cells.length]} belong to it and are painted by the same hand, lit from the upper left.`,
    `Every object is whole and in one piece, seen straight from the side at its own height, never from above and never cut off by an edge. ${standing(place, 'first') ? 'All but the wide one stand upright on a flat foot; the wide one hangs in the air.' : 'All of them hang in the air: their undersides show, and nothing is under them.'} A broad band of plain background lies between any two objects and along all four edges: nothing touches or reaches into the space of another.`,
    `The background is the same flat pure ${back} everywhere, right up to every outline and in every gap and opening: no ground, no shadow on the ground, no glow or halo, no smoke, no gradient, no lines or frames between the spaces. No ${notIn(back)} in any object. Every solid object has a thin dark outline; a cloud has none.`,
    'No people, text, letters, numbers, logos or watermarks.',
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}

// ------------------------------------------------------- a city, liquid, sheet

/** A sky over a template too soft to be copied: two games of one kind would
 * otherwise have the same skyline under the same clouds. */
export function ownSkyPrompt(world: Racing2World, race: Racing2Race): string {
  const high = ['land', 'city'].includes(world.place) ? 'lower third' : 'middle';
  return [
    `@Image1 is a blurred colour sketch of the far view all round a race track. It shows only which colours are where, and the height at which the far things stand: their feet are in the haze below, and their tops end where the sketch turns from sky to a darker band, near the ${high} of the picture.`,
    `${setting(world)} Paint the finished view over it, sharp and full of detail: ${said(world.skies[race].view)}.`,
    `The outlines of the far things and the shapes of the clouds are yours to invent for this world: many different ones, in uneven groups, some high and some low, in three layers that grow paler with distance. The one great thing the words begin with stands once, complete, clear of the edges, up to three times as high as the rest and unmistakable. All of it is far away. Below them everything melts into haze, down to the bottom edge. No near things, no ground, no road. ${ROUND}`,
    NONE,
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}

const ORDER = ['First', 'Second', 'Third', 'Fourth'] as const;
/** Four walls over a template that says only where each begins. */
export function wallsPrompt(world: Racing2World, city: CityWords, air: boolean): string {
  const n = air ? WALLS.storeys + 1 : WALLS.shopFrom / WALLS.floor;
  const storeys = COUNTED[n]!;
  const kinds = city.buildings.map(({ look }, k) => `${ORDER[k]} from the left: ${said(look)}.`);
  return [
    `@Image1 is a plain plan of four buildings that stand wall to wall, seen exactly from the front like an architect's elevation drawing. Each fills one quarter of the width, from the left edge of its quarter to the right edge. The level lines show where each of ${air ? `their ${storeys} storeys` : `the ${storeys} upper storeys`} ends${air ? '' : '; the dark band below them is a ledge, and under it is the ground floor'}. The plan says nothing else: it has no windows, doors or decoration because those are yours to paint.`,
    `${setting(world)} Paint the four buildings as finished art, each with its own windows, materials and things on it, as unlike each other as these words are:\n${kinds.map((kind) => `- ${kind}`).join('\n')}`,
    air
      ? `These are the middles of very tall towers, cut from them like a piece of wallpaper: we never see a roof, a street, a door or the sky. Every storey of a building repeats the same design at the same height with small differences, such as which windows are lit, so that the picture can be stacked on itself without end. The top edge and the bottom edge look alike.`
      : `Every building has exactly six upper storeys here, each as high as on the plan, and repeats the same design in all of them with small differences, such as which windows are lit. The buildings go on above the picture, whose top edge cuts through their walls: whatever is said of a roof, a cap, a dome or of how many storeys there are is left out. No sky. The ground floor stands on the bottom edge of the picture: no pavement in front of it.`,
    `The buildings keep their four equal widths, with straight vertical edges between them, and all storeys stay level. What sticks out of a wall is painted flat on it and stays inside its own building. Windows are large enough to be seen from a racing vehicle: three to six across a building.`,
    FLAT,
    NONE,
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}
const COUNTED: Record<number, string> = { 6: 'six', 8: 'eight', 9: 'nine' };

/** What is raced on where that is no water: only its colours are given. */
export function liquidPrompt(world: Racing2World, { liquid }: Racing2Tailored): string {
  const { look } = world.surfaces.water;
  const glows = {
    none: '',
    some: ' Parts of it glow softly by themselves.',
    strong: ' It shines by itself: its brightest parts are pure light, its darkest nearly black.',
  }[liquid.glow];
  const flows = {
    thin: 'It is thin and quick, with small ripples.',
    creamy: 'It is creamy, with soft rounded folds and slow swirls.',
    thick: 'It is thick and slow like syrup, with fat smooth folds and bulges.',
  }[liquid.thick];
  return [
    `@Image1 only shows two colours, softly mixed. Paint over all of it the surface of a liquid seen from exactly above, filling the whole picture, mostly in those colours: ${said(look)}. ${flows}${glows} More than half of it is in the darker of the two colours, so that whoever rides on it stands out.`,
    `${setting(world)} Whoever sees it knows at once what it is, and never takes it for water. Its patterns are irregular and of many sizes, the largest about a fifth of the picture wide and most far smaller, as nature makes them: never a row, a braid or the same shape over and over.`,
    `No shore, no bed, no objects floating in it. ${EVEN}`,
    FLAT,
    NONE,
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}

const ROWS_SAID = ['', 'one row', 'two equal rows', 'three equal rows', 'four equal rows'];
/** How large a thing is painted for its spot. */
function sizeSaid(place: Scenery, spot: Spot): string {
  if (spot === 'sign') return 'a flat sign seen exactly from the front';
  if (spot === 4) return 'twice as wide as it is tall';
  const room = roomOf(place, PROP_CELLS[spot]!);
  return room < 0.5
    ? 'slim, as tall as the row'
    : room < 0.8
      ? 'as tall as the row and narrower than it is tall'
      : 'as large as its space allows';
}
/** The sheet of many: every one of a game's things in a single painting. */
export function thingsPrompt(world: Racing2World, tailored: Racing2Tailored, back: Back): string {
  const { place } = world;
  const rows = laidOut(place, tailored);
  const count = rows.flat().length;
  const stands = (spot: Spot) => spot !== 'sign' && standing(place, PROP_CELLS[spot]!);
  const listed = rows.map((row, n) => {
    const things = row.map(({ spot, look }) => `  - ${sizeSaid(place, spot)}: ${said(look)}.`);
    const how = row.every(({ spot }) => spot === 'sign')
      ? ' They hang on walls: no posts, no stands.'
      : row.every(({ spot }) => stands(spot))
        ? ' All stand upright on the same level line, each on a foot of its own.'
        : row.some(({ spot }) => stands(spot))
          ? ''
          : ' All hang in the air: their undersides show, and nothing is under them.';
    return `ROW ${n + 1} from the top, ${row.length} object${row.length > 1 ? 's' : ''} from left to right, evenly spread over the whole width.${how}\n${things.join('\n')}`;
  });
  return [
    `@Image1 is an empty sheet, ${backWords(back)} all over. Paint a large sticker sheet on it: ${count} separate objects for a racing game, in ${ROWS_SAID[rows.length]}, and keep its colour as the background. Every object is in its own row and place, none is left out and none is painted twice.\n${listed.join('\n')}`,
    `${setting(world)} All ${count} belong to it and are painted by the same hand, lit from the upper left. Each has its own outline and its own main colour, so that no two look alike from afar.`,
    `Every object is whole and in one piece, seen straight from the side at its own height, never from above and never cut off by an edge. It fills most of the height of its row but stays inside it. A broad band of plain background, as wide as a hand, lies between any two objects, between the rows and along all four edges: nothing touches or overlaps another.`,
    `The background is the same flat pure ${back} everywhere, right up to every outline and in every gap and opening: no ground, no shadow on the ground, no glow or halo, no smoke, no gradient, no white sticker borders, no lines or frames between the objects. No ${notIn(back)} in any object. Every object has a thin dark outline.`,
    'No people, text, letters, numbers, logos or watermarks: where a sign would have words it has a picture or plain bars of colour.',
    `Art style: ${SCENERY}.`,
  ].join('\n\n');
}

// ------------------------------------------------------------- cover, scenes

const END =
  'One single wide picture that fills the frame from edge to edge. The attached pictures are design references only: do not copy their plain backgrounds, their layout or their neutral pose. No words, letters, numbers, logos, frames, panels or user interface. No blood, crashes or weapons.';
const rides = ({ ride }: Racing2World) => ride !== 'runner';
/** What a racer rides, as a scene calls it. */
const mountOf = (ride: Racing2Ride, racer: Racing2Person) =>
  isRacing2Creatures(ride) ? nameOf(racer) : RIDES[ride].called;

const hero = (world: Racing2World) =>
  `THE HERO is the person of the character model sheet @Image1, seen there from the front, the side and behind: exactly the same face, hair, skin tone and clothes (${said(world.player.outfit)}), and the same headwear if the sheet shows any, never taken off.${rides(world) ? ` @Image2 shows the hero from behind on their own ${mountOf(world.ride, world.player)}: ${said(world.player.vehicle)}.` : ' @Image2 shows the hero running, seen from behind.'}`;
function rival(world: Racing2World): string {
  const champion = world.rivals[world.champion];
  const { body, outfit, vehicle, who } = champion;
  if (closed(world.ride, body))
    return `THE RIVAL is ${said(who)}, wearing ${said(outfit)}. @Image3 shows only the rival's own closed ${RIDES[world.ride].called}, from behind: ${said(vehicle)}.`;
  return `THE RIVAL, seen from behind in @Image3, is ${said(who)}, wearing ${said(outfit)}.${rides(world) ? ` The rival's ${mountOf(world.ride, champion)}: ${said(vehicle)}.` : ''}`;
}

export function cardPrompt(world: Racing2World, role: StoryArtRole): string {
  const scene = said(world.scenes[role])
    .replaceAll('{hero}', 'the hero')
    .replaceAll('{boss}', 'the rival')
    .replace(/(^|[.!?] )the (hero|rival)/g, '$1The $2');
  const both = world.scenes[role].includes('{boss}');
  return [
    `Paint a wide story illustration for an arcade racing game. ${setting(world)}`,
    `The scene: ${scene}. We see the hero's face.`,
    hero(world),
    ...(both ? [rival(world)] : []),
    `Composition: ${both ? 'the two are whole and large, the hero left of the middle and the rival on the right; the upper left quarter is calm, because words go there.' : 'the hero is in the right two thirds of this wide low picture, with the whole head and upper body well inside it; the upper left quarter is calm with little in it, because words go there.'}`,
    `Art style: ${SCENERY}. ${END}`,
  ].join('\n\n');
}

export function coverPrompt(world: Racing2World): string {
  const { place, ride, rivals, champion } = world;
  const flies = ride === 'plane';
  const hidden = closed(ride, rivals[champion].body);
  return [
    `Paint the cover picture of an arcade racing game. ${setting(world)} The track: ${said(world.surfaces.track.look)}. The sky: ${said(world.skies.level1.view)}.`,
    `${hero(world)}`,
    rival(world),
    `Composition: a landscape picture full of speed. The hero races straight towards us in the middle, large and nearest, ${rides(world) ? `${flies ? 'flying' : 'riding'} the ${mountOf(ride, world.player)} seen from the front` : 'in full stride'}, with a determined, joyful face. The rival chases close behind on the right, smaller${hidden ? `, out of sight inside the closed ${RIDES[ride].called}` : ''}. ${ride === 'swimmer' ? 'Both animals swim at the surface: the water hides the lower half of each and foams white round it. ' : ''}The track curves away ${flies ? 'below and ' : ''}behind them through ${place === 'ship' ? 'the great hall' : 'the landscape'}. ${hidden ? 'The head of the hero is' : 'Both heads are'} whole and inside the middle 60% of the height; the outer fifth at the top and at the bottom holds only scenery.`,
    `Art style: ${SCENERY}. ${END}`,
  ].join('\n\n');
}
