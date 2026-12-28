// What the painter of a V2 fighter is asked for, from the game's world
// (fighter2-world.ts), and what a text model is asked about a painted board.
// The wording was worked out on two real fights (2026-12-26); what each odd
// sentence is there for is said beside it.
import type { Fighter2Place, Fighter2Slot } from '@sparkade/shared';
import type { StoryArtRole } from '../assets/game-art';
import type { FighterBoard } from '../assets/fighter2-boards';
import { LAYOUTS } from '../assets/fighter2-pasteups';
import {
  FACING,
  characterSheetPrompt,
  headWorn,
  sheetRepaintReferenceWords,
} from '../assets/character-pipelines/prompts';
import { FIGHTER2_LOOKS } from './fighter2-looks';
import type { Fighter2World } from './fighter2-world';

/** Of the wording and the cutting: other versions' paintings are not reused. */
export const FIGHTER2_ART_VERSION = 'fighter2-art-v2';

const said = (words: string) => words.trim().replace(/[.\s]+$/, '');

export interface FighterBrief {
  who: string;
  outfit: string;
  /** The look every picture of the game is painted in. */
  look: string;
}

export function briefOf(
  world: Fighter2World,
  slot: Fighter2Slot,
  /** The fighter is the player, whose photo is there. */
  photo = false,
): FighterBrief {
  const { who, outfit } = slot === 'player' ? world.player : world.rivals[slot];
  const heavy = slot !== 'player' && world.rivals[slot].body === 'heavy';
  return {
    who: `${said(who)}. The body is ${heavy ? 'very big, broad and heavy, with a round belly and thick arms and legs' : 'healthy, athletic and of ordinary build'}`,
    outfit: `${said(outfit)}. ${slot === 'player' ? `${headWorn(photo)} ` : ''}The outfit is practical and modest. Hands empty: nothing is held.`,
    look: FIGHTER2_LOOKS[world.look].figure,
  };
}

const GREEN =
  'Background: perfectly flat solid #00ff00 green everywhere, no floor, shadow, scenery, frame, labels, text, letters, arrows or colour swatches. Do not use bright green in the character.';

export function sheetPrompt({ who, outfit, look }: FighterBrief, photo: boolean): string {
  // The wording that keeps a likeness is the platformer hero's.
  if (photo)
    return `${characterSheetPrompt({ source: 'photo', outfit, style: 'painted' })}\n\nThe whole sheet is painted in this look, whatever was said of style above: ${look}.`;
  return [
    'Create a CHARACTER MODEL SHEET (turnaround) for a 2D side-on fighting game: the same single character drawn three times, side by side in one row, full body from the top of the hair to the soles of the feet, each figure the same height and standing on the same ground line, evenly spaced with a wide gap between them.',
    'LEFT: FRONT view, facing the viewer. MIDDLE: SIDE view in strict profile facing RIGHT (this is the view used in the game; draw it clearest). RIGHT: BACK view, seen from behind.',
    'All three in the same neutral standing pose: feet slightly apart, arms relaxed at the sides, hands empty.',
    `The character is an invented adult: ${who}. Adult proportions, not chibi.`,
    `Outfit, identical in all three views: ${outfit} Every piece shows in every view where it would be visible.`,
    `Art style: ${look}.`,
    GREEN,
  ].join('\n\n');
}

const TURNS =
  'In every frame the character faces the right side of the image, so the face looks toward the right, except in the frames described as turned away, upside down or face down: there the head is turned exactly as the body demands and shows its back, its side or its top, with the hair falling naturally. No face looks straight out of the image.';
const FALLS =
  'The top of the head points to the left and the feet to the right; the face looks up toward the sky, in profile. No blood, wounds or bruises.';

const COUNT = ['no', 'one', 'two', 'three', 'four'] as const;
/** "second row, figure 3". */
export const placeOf = ({ cols }: Pick<FighterBoard, 'cols'>, n: number) =>
  `${n < cols ? 'first' : 'second'} row, figure ${(n % cols) + 1}`;

export function boardPrompt(
  board: FighterBoard,
  { who, outfit, look }: FighterBrief,
  photo: boolean,
  /** What was wrong in an earlier try, a sentence each. */
  wrong: readonly string[],
): string {
  const { cols, frames } = board;
  const second = Math.max(0, frames.length - cols);
  const rows =
    second === cols
      ? `two rows, each of ${COUNT[cols]}`
      : second
        ? `two rows, ${COUNT[cols]} figures in the first and ${COUNT[second]} in the second`
        : `one row of ${COUNT[frames.length]}`;
  const facing = board.name === 'fall' ? FALLS : board.turns ? TURNS : FACING;
  return [
    `@Image1 is a sprite sheet for a 2D side-on fighting game: ${frames.length} frames of one animated character, ${rows}, on a flat green background. The character is a pose template: its head is a plain magenta ball and its body is a blank grey mannequin. Its arm and leg farther from the viewer are drawn darker only so that the two sides can be told apart. @Image2 is the CHARACTER MODEL SHEET of the fighter: front, side and back.`,
    // "Both arms the same": a dark far arm was painted as a dark-skinned one.
    `Redraw the character in every frame of @Image1 as the fighter of @Image2${photo ? '' : `: ${who}`}. Outfit: ${outfit} Every figure is this exact character: the same face, hair, head, headwear if any, skin tone, the same outfit pieces in the same colours and places, and the same rendering, outline weight and shading. Replace the magenta ball with the fighter's head and the whole mannequin, hands, feet, the darker far arm and the darker far leg included, with the fighter in their outfit: both arms are dressed alike and have the same skin tone, both legs are dressed alike, the far arm and leg are no darker than the near ones, and none of the grey surface is left. Nothing is added or removed between frames, and nothing new appears: no effects, motion lines, trails, impact marks or props. Every figure has exactly one head, two arms and two legs.`,
    `Each frame keeps exactly its pose: every limb, hand and foot stays where it is, at the same angle, the same length and the same size. Do not move, resize, rotate or re-pose any figure, and keep each figure in the same place in the image; the poses come from @Image1, never from the model sheet. The frames show: ${frames.map(({ words }, n) => `${placeOf(board, n)}: ${words}`).join('; ')}. A stretched arm or leg stays stretched, exactly as long and exactly as high. An open hand stays open and a fist stays a fist. The hand that is near the viewer in @Image1 stays the near one. Every one of the ${frames.length} frames is redrawn. Each head is the same size as the ball it replaces; what is worn on it may reach a little beyond. ${facing}${board.turns ? '' : ' The chest and the front of the outfit are seen in every frame, never the back.'}`,
    ...(photo ? [sheetRepaintReferenceWords(true)] : []),
    ...(wrong.length
      ? [`An earlier try got these frames wrong; paint them right this time: ${wrong.join(' ')}`]
      : []),
    `Art style: ${look}. The background stays the same flat pure green, with no floor or shadow. No magenta remains. No text. Do not copy the layout of the model sheet; only the sprite sheet is repainted.`,
  ].join('\n\n');
}

// ------------------------------------------------------------ checking a board

/** What a text model may say is wrong with a figure, and what the painter is
 * told of it. The outline check cannot see these. */
export const PROBLEMS = {
  seen_from_behind: 'it shows the back, but the chest and the face must be seen',
  wrong_limb: 'the wrong arm or leg does the work: the near and the far one were swapped',
  extra_limb: 'it has an arm, hand, leg or foot too many',
  missing_limb: 'an arm, hand, leg or foot is missing',
  different_pose: 'the pose was changed',
  limb_colour: 'one arm or leg has another skin tone or other clothes than its pair',
  template_left: 'part of the grey mannequin or its magenta ball is left',
  holding_something: 'something is held, but both hands must be empty',
} as const;
export type Problem = keyof typeof PROBLEMS;

export const CHECK_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['wrong'],
  properties: {
    wrong: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['figure', 'problem', 'words'],
        properties: {
          figure: { type: 'integer', minimum: 1, maximum: 8 },
          problem: { enum: Object.keys(PROBLEMS) },
          words: { type: 'string', maxLength: 160 },
        },
      },
    },
  },
};

export function checkPrompt(board: FighterBoard): { system: string; user: string } {
  return {
    system:
      'You check hand-painted animation frames against the posed mannequins they were painted over. You report only plain mistakes a player would notice: a wrong pose, a body seen from behind that should not be, a limb too many or missing, near and far hand swapped, one arm darker than the other, leftover mannequin. Loose clothes, hair, headwear and small differences are fine, and most boards have no mistake at all: then the list is empty.',
    user: `The upper half of the picture is the board of mannequins, the lower half the same board as it was painted. Figures are numbered along the first row and then the second, the same in both halves. They should show:\n${board.frames
      .map(({ words }, n) => `${n + 1}. (${placeOf(board, n)}) ${words}`)
      .join(
        '\n',
      )}\nCompare each painted figure with its mannequin. In "wrong", give one entry for each figure with a plain mistake: its number, the kind of mistake, and in a few words what must be changed. Reply with only the JSON.`,
  };
}

// ------------------------------------------------------------ places, scenes

export function arenaPrompt(world: Fighter2World, place: Fighter2Place): string {
  const { scene, floor, light } = world.arenas[place];
  return [
    `A very wide panoramic background picture for a 2D side-on fighting game. Nobody is in it. Light: ${said(light)}.`,
    'Camera: straight side-on at chest height, perfectly level horizon, no tilt, no fish-eye. It is one continuous place from the left edge to the right edge.',
    `The lowest fifth is the fighting floor: ${said(floor)}, open and flat, running right across the whole width, seen at a low angle, evenly lit and completely empty: no objects, steps, posts, puddles, ropes, people or strong shadows on it. The back edge of the floor is one straight level line across the whole picture.`,
    `Behind the floor: ${said(scene)}.`,
    'The things behind the floor are softer, hazier and lower in contrast than a character standing in front would be, so that brightly dressed fighters stand out clearly. No bright or busy detail at the height of a standing person in the middle of the picture.',
    'The sky or the far wall fills the upper half with rich colour of a deep or middle tone, with some shape in it such as clouds or beams: never white, cream, blank or washed out, whatever the light.',
    `Art style: ${FIGHTER2_LOOKS[world.look].scene}. No text, letters, signs with writing, logos, frames, borders or interface elements.`,
  ].join('\n\n');
}

// ---------------------------------------- the cover and the cards, over figures

/** The words for a scene, with its people in it. */
const sceneOf = (world: Fighter2World, role: StoryArtRole) =>
  said(world.scenes[role])
    .replaceAll('{hero}', 'the hero')
    .replaceAll('{boss}', 'the champion')
    .replace(/(^|[.!?] )the (hero|champion)/g, '$1The $2');
export const showsChampion = (world: Fighter2World, role: StoryArtRole) =>
  world.scenes[role].includes('{boss}');

/** Everybody was painted younger than they are, the hero above all, until the
 * age was asked for in words. A photo's age is never asked of anyone: there the
 * portrait says it. */
const heroOver = (world: Fighter2World, photo: boolean) =>
  `THE HERO is the one in @Image2, seen from the front, and in @Image3, as the game shows them from the side: exactly the same person, with the same shape of face, nose, eyes, jaw, skin tone, hair and facial hair, and the same headwear if they wear any, never taken off.${photo ? '' : ` Who they are: ${said(world.player.who)}.`} The hero has exactly the apparent age of @Image2 and looks every year of it: no larger eyes, no smaller nose, no rounder or softer face and no larger head than there, and a grown-up is never made boyish or girlish. The clothes are those of @Image3: ${said(world.player.outfit)}.`;
const championOver = (world: Fighter2World) =>
  `THE CHAMPION is the one on the right of the paste-up, and the last in @Image3: exactly the same head, face, skin, build and clothes (${said(world.rivals.boss.outfit)}), and the same age.`;

const styleOver = ({ look }: Fighter2World) => {
  const { match, figure }: { match?: string; figure: string } = FIGHTER2_LOOKS[look];
  return `The drawing style is exactly that of the figures in the fighting game, as @Image3 shows them: ${match ?? figure}. Everything in the picture, people, things and place, is drawn that one way.`;
};
const END_OVER =
  'Everyone has one head, two arms and two legs, and both arms are alike, whatever a rough figure shows. One single finished picture that fills the frame from edge to edge; the grey ground of @Image3 and its row of figures are not in it. No words, letters, numbers, logos, symbols, frames or user interface. No blood, wounds or weapons.';

/** A story card, painted over the game's own figures: @Image1 is
 * `pasteUp(role)`, @Image2 the hero's bust, @Image3 the `lineUp`. */
export function cardOverPrompt(world: Fighter2World, role: StoryArtRole, photo: boolean): string {
  const champion = showsChampion(world, role);
  const inArena = LAYOUTS[role].arena;
  const threeQuarters = 'the face turned a little toward us, so that three quarters of it are seen';
  return [
    `@Image1 is a rough paste-up of a wide story picture for an arcade fighting game: ${champion ? 'two of its fighters' : 'its hero'}, cut out as the game draws them and stuck on ${inArena ? 'the place where they meet' : 'a plain ground'}. Paint it as one finished picture. The world: ${said(world.place)}.`,
    `The scene: ${sceneOf(world, role)}.`,
    inArena
      ? 'The hero on the left and the champion on the right stay exactly as the paste-up has them: the same faces, lines, colours, clothes and stances, the same size, each in the same place. The place behind them is the one of the paste-up, painted properly, in the light of the scene.'
      : `The plain ground only stands for the place of the scene: paint that place there, all of it, in its own light. The hero keeps the spot, the size and the look of the paste-up, but not the pose: paint the hero doing what the scene says, sitting, kneeling, leaning or with an arm raised if it says so, ${threeQuarters}.${champion ? ' The champion, on the right, does what the scene says too.' : ''} Anyone else is farther back and smaller, and is drawn the same way.`,
    // Not a word about what goes there: told that the story's words do, the
    // painter wrote some.
    'The upper two fifths of the picture and its left quarter hold only quiet scenery or sky, darker than the rest, with nobody in them. Every head stays at the height it has in the paste-up or lower, also when an arm is raised, and no head is larger or smaller than there. Whoever stands is as large as in the paste-up and is cut off by the lower edge at the knees, as there: no feet are seen.',
    heroOver(world, photo),
    ...(champion ? [championOver(world)] : []),
    `${styleOver(world)} ${END_OVER}`,
  ].join('\n\n');
}

export function coverOverPrompt(world: Fighter2World, photo: boolean): string {
  const { scene, light } = world.arenas.boss;
  return [
    `@Image1 is a rough paste-up of the cover picture of an arcade fighting game: two of its fighters, cut out as the game draws them and stuck on the place where they meet. Paint it as one finished picture. The world: ${said(world.place)}. The place: ${said(scene)}. Light: ${said(light)}.`,
    'The hero in front keeps the place, the size, the stance, the raised hands and the clothes of the paste-up and runs off its lower edge, but the head is turned a little more toward us, so that three quarters of the face are seen: exactly the face in @Image2, calm and determined, with the mouth closed. Light from behind puts a thin bright edge on the hair or headwear, the shoulders and the arms.',
    'The champion stays exactly as drawn in the paste-up, farther back, a little in shadow, with a shadow on the floor underneath. The place behind the two is the one of the paste-up, painted properly.',
    'Both heads stay whole, at the height and the size they have in the paste-up; the outer fifth of the picture at the top holds only scenery.',
    heroOver(world, photo),
    championOver(world),
    `${styleOver(world)} ${END_OVER}`,
  ].join('\n\n');
}

/** The bust with the face of one who has just lost: @Image1 is the bust. */
export const SAD_PROMPT = [
  'Change only the expression of the person in @Image1. They have just lost a fight and are disappointed, but they will try again: the inner ends of the eyebrows are a little raised and drawn together, the eyes look slightly down, the mouth is closed and its corners turn down a little. It is quiet and believable, not comic. No tears, wounds, bruises or dirt.',
  'Everything else stays exactly as it is in @Image1: the same drawing of the same person, the same age, face shape, nose, hair, facial hair, ears, glasses and headwear if there are any, the same clothes, the same size and place in the picture, the same outlines and shading, and the same plain dark blue background. No words, letters, logos or frames.',
].join('\n\n');

// -------------------------------- the same from the model sheets, without figures

const STYLE_END =
  'One single wide picture that fills the frame from edge to edge. The attached pictures are design references only: do not copy their green backgrounds, their layout of three figures or their neutral pose. No words, letters, numbers, logos, frames, panels or user interface. No blood, wounds or weapons.';

const hero = (world: Fighter2World) =>
  `THE HERO is the fighter of the character model sheet @Image1, seen there from the front, the side and behind: exactly the same face, hair, skin tone and outfit (${said(world.player.outfit)}), and the same headwear if the sheet shows any, never taken off.`;
const champion = (world: Fighter2World) =>
  `THE CHAMPION is the fighter of the character model sheet @Image2: exactly the same face, head, skin and outfit (${said(world.rivals.boss.outfit)}).`;

/** A story card, painted while looking at the model sheets: for a game none of
 * whose figures could be used for one. */
export function fightCardPrompt(world: Fighter2World, role: StoryArtRole): string {
  const both = showsChampion(world, role);
  return [
    `Paint a wide story illustration for an arcade fighting game. The world: ${said(world.place)}.`,
    `The scene: ${sceneOf(world, role)}.`,
    hero(world),
    ...(both ? [champion(world)] : []),
    `Composition: ${both ? 'the two are whole and large, the hero left of the middle and the champion on the right; the upper left quarter is calm, because words go there.' : 'the hero stands in the right two thirds of this wide low picture, with the whole head and upper body well inside it; the upper left quarter is calm with little in it, because words go there.'}`,
    `Art style: ${FIGHTER2_LOOKS[world.look].scene}. ${STYLE_END}`,
  ].join('\n\n');
}

export function coverPrompt(world: Fighter2World): string {
  return [
    `Paint the cover picture of an arcade fighting game. The world: ${said(world.place)}. The place: ${said(world.arenas.boss.scene)}. Light: ${said(world.arenas.boss.light)}.`,
    hero(world),
    champion(world),
    'Composition: a landscape picture. The hero is in the middle, large and nearest to us, from the knees up, turned a little to the right in a ready fighting stance with a determined look and raised fists. The champion looms behind on the right, half in shadow, larger and farther away. Both heads are whole and inside the middle 60% of the height; the outer fifth at the top and at the bottom holds only scenery.',
    `Art style: ${FIGHTER2_LOOKS[world.look].scene}. ${STYLE_END}`,
  ].join('\n\n');
}
