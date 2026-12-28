// Every prompt an adventure2 game is painted with, of either idea. What is fixed here is
// what the first paintings taught (2026-12-26): a ground is painted over a plan
// of flat colours that says what each colour is; the other world's ground is
// painted over its own plan, with only a close-up of the first for its
// materials, because a painter who sees the whole of the first one copies its
// walls too; a figure is painted standing first, over a mannequin, and then
// move by move over filmed ones (2026-12-27), after that first picture of it.
// What each game looks like comes from its world (adventure2-world.ts).
import type { Adventure2Weapon } from '@sparkade/shared';
import type { BoardName } from '../assets/adventure2-boards';
import { NECK_UP } from '../assets/character-pipelines/prompts';
import type { StoryArtRole } from '../assets/game-art';
import type { Adventure2Face, Adventure2WorldLook } from './adventure2-world';
import { said, upper } from './shooter2-prompts';

/** Bump when the wording or the cutting changes: a retry then pays again. */
export const ADVENTURE2_ART_VERSION = 'adventure2-art-v6';

// ----------------------------------------------------------------- grounds

const STYLE =
  'A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork, sharp small details and smooth shading. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering.';
const CAMERA =
  'one fixed camera, looking down at the floor from the south at a steep angle: the floor lies flat and square-on, and each wall shows its flat top and, just below that top, its upright front';
const KEY =
  'Pale grey is floor. Blue is the top of a wall. Dark navy, just under the blue, is the upright front of that wall; every front is equally tall. Black is a deep open drop with no floor. Brown along the upper edge of the black is the inner side of the drop.';
const KEEP =
  'KEEP THE PLAN EXACTLY: every wall, floor and drop stays where it is, at the same size, with the same outline and the same gaps. Do not add, remove, widen, narrow, join or shift any wall, pillar, ledge, doorway or drop. A narrow strip stays that narrow. Every pale grey piece inside or beside the black, however small, is solid ground to stand on: paint each one, exactly where it is, also the ledges that reach in from the left and right. Every small blue shape standing alone on the floor is a solid block that rises UP from the floor, with a lit top and a front, never a hole or a dent. A large area that is wholly blue is one solid mass: paint it as plain unbroken wall top, with no room in it. No blue, navy, grey or brown plan colour is left.';
const READ =
  'A PLAYER MUST READ IT AT A GLANCE: the floor is calm, even and low in contrast, in middling tones, because small characters run on it; walls are clearly darker or stronger in colour than the floor, so the line between them is always sharp; a drop is by far the darkest thing in the picture. Growth stays on the walls; at most very short tips hang over the floor. Nothing that looks solid or useful lies on the floor: no furniture, crates, stones to trip over, rugs, plants, stairs, signs or symbols.';
const NONE =
  'No characters, creatures, pickups, doors, text, letters, UI, frame or border. Same canvas, same framing, same scale.';

/** An area, painted over its plan. `detail`: @Image2 is a close-up of the same
 * area as its first world has it. */
export function groundPrompt(face: Adventure2Face, detail: boolean): string {
  const place = `${said(face.is)}. Floor: ${said(face.floor)}. Walls: ${said(face.walls)}. Drops: ${said(face.drop)}. Light: ${said(face.light)}, falling evenly over all rooms.`;
  const plan = detail ? '@Image1' : 'The attached picture';
  return [
    `${plan} is the plan of one area of a top-down action adventure game: rooms in two columns and three rows, seen by ${CAMERA}. ${KEY}`,
    `Repaint the whole ${detail ? 'of @Image1' : 'plan'} as one finished place: ${place} All rooms belong to this one place and share its materials, colours and light, painted as one continuous picture, not as tiles: no grid lines and no repeated pieces.`,
    ...(detail
      ? [
          '@Image2 is only a close-up of the materials of this place as it was before it changed: the same kind of floor, the same kind of wall and the same brushwork. Take from it how the floor and walls are built, never its layout, its size, its colours or its light: where things stand comes from @Image1 alone.',
        ]
      : []),
    KEEP,
    READ,
    STYLE,
    NONE,
  ].join('\n\n');
}

// ----------------------------------------------------------------- figures

const LOOK =
  'a polished hand-painted 2D game character illustration: clean confident linework with a thin dark outline around the whole figure, smooth cel shading with three or four tones per colour, visible folds and material detail, expressive readable silhouette, sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering';
const SEEN =
  'The camera looks down at a steep angle, so the top of the head and the shoulders show and the body is foreshortened, exactly as in the template';
const TEMPLATE =
  'Each figure is a pose template, a plain gray mannequin whose head is a magenta ball; a cyan patch on the ball marks the FACE. Its own LEFT half is a little darker gray only so that the two sides can be told apart: that is no colour of the character';
const GREEN_LEFT = 'The background stays perfectly flat pure green (#00ff00)';
/** What the painter leaves nothing of. */
const REPLACED =
  'No magenta, cyan or bare gray mannequin is left, and there is no bright green in the character';
/** The cut takes out whatever is green, so nothing may show the green. */
const SOLID =
  'Nothing on the character is see-through: glass, ice, wings and veils are drawn milky or dark, and no background shows through them';

/** What the rod in the mannequin's hand becomes, and what its drawn head says
 * of the weapon's own (adventure2-boards.ts). */
const HEAD: Readonly<Record<Adventure2Weapon, string>> = {
  sword:
    "the whole orange rod beyond the hand is the weapon's blade or striking length, and the rod's far tip is the weapon's tip",
  axe: "the shaft runs along the rod, and the flat orange blade at its far end marks exactly where the weapon's head is, how large it is, and to which side its cutting edge points: the blade's wide side is the edge",
  hammer:
    "the shaft runs along the rod, and the orange block across its far end marks exactly where the weapon's heavy head is, how large it is and how it is turned",
  staff:
    "the shaft runs along the rod, and the orange ball at its far end marks exactly where the weapon's end piece is and how large it is",
};
export interface HeldWeapon {
  kind: Adventure2Weapon;
  look: string;
}
const holding = ({ kind, look }: HeldWeapon) =>
  `The yellow and orange thing in its RIGHT fist stands in for the hero's one weapon. Repaint it as this very thing: ${said(look)}. The grip is where the yellow is, inside the closed hand; ${HEAD[kind]}. The weapon keeps this place, angle, length and side, and is drawn with the same outline, light and shading as the hero. It is the only thing held: the left hand is empty, and no second weapon hangs anywhere`;

/** The hero from three sides, painted over mannequins. `photo`: @Image2 is the
 * player, whose face the hero has. */
export function heroSheetPrompt(hero: string, weapon: HeldWeapon, photo: boolean): string {
  return [
    `${photo ? '@Image1' : 'The attached picture'} shows one mannequin three times on flat green, for a top-down action adventure game. ${TEMPLATE}. ${SEEN}. LEFT: facing the viewer. MIDDLE: turned to the right, a profile. RIGHT: seen from behind (no cyan patch: no face shows).`,
    ...(photo
      ? [
          `@Image2 is a photo of the PLAYER, and the hero is this very person, drawn as a game character, of the same build. ${NECK_UP} Take nothing else from the photo: not its clothes from the neck down, pose, background, light or look.`,
        ]
      : []),
    `Repaint all three as the same single character: ${said(hero)}.${photo ? ' Where these words and the photo disagree about face, hair, skin or what is on the head, the photo is right.' : ''} Adult proportions with a slightly large head, exactly as large as the ball it replaces; what is worn on it may reach a little beyond. Every piece of the outfit shows in every view where it would be visible, and both arms and both legs match. Each figure keeps its place, size, pose and viewing angle.`,
    `${holding(weapon)}.`,
    `Art style: ${LOOK}. ${GREEN_LEFT}, with no floor, shadow, text or labels. ${REPLACED}, and no plain yellow or orange stand-in.`,
  ].join('\n\n');
}

const BUILD = {
  foe: 'the broad hunched trunk, the thick arms, the large closed fists and the short thick legs',
  guardian:
    'a chest as broad as a door, massive arms, gigantic closed fists with fingers, and short, very thick legs with big flat feet',
} as const;
const SIDES =
  'Its parts have the same colours in every view, the left ones exactly as the right ones';

/** A foe from three sides, or the guardian standing and bent over, painted over
 * mannequins: what every one of its boards is painted after. */
export function creatureSheetPrompt(kind: 'foe' | 'guardian', who: string): string {
  const views =
    kind === 'foe'
      ? 'three times on flat green, for a top-down action adventure game. LEFT: facing the viewer. MIDDLE: turned to the right, a profile. RIGHT: seen from behind (no cyan patch: no face shows), so whatever grows on or hangs over its back lies ON TOP of the back there, in full view'
      : 'twice on flat green, for a top-down action adventure game. LEFT: standing, facing the viewer. RIGHT: bent far forward over both fists, which rest on the ground in front of it, so that the viewer looks down on its BACK and the head hangs low';
  return [
    `The attached picture shows one mannequin ${views}. ${TEMPLATE}. ${SEEN}.`,
    `Repaint ${kind === 'foe' ? 'all three' : 'both'} as the same single character: ${said(who)}. ${SIDES}. Its build is that of the template: ${BUILD[kind]}. The arms, the fists, the legs and the feet are always in full view: nothing that it wears or that grows on it covers them. It has exactly two arms, and both hands are empty. The head is exactly as large as the ball it replaces. Each figure keeps its place, size, pose and viewing angle.`,
    `Art style: ${LOOK}. ${GREEN_LEFT}, with no floor, shadow, text or labels. ${SOLID}. ${REPLACED}.`,
  ].join('\n\n');
}

const FRONT =
  'It faces the viewer: the cyan patch on the magenta ball is its FACE, seen from the front in every frame';
const SIDE =
  'It faces RIGHT, seen from its right side: its FACE is a profile looking to the right edge of the picture in EVERY frame, also where no cyan shows';
const BEHIND =
  'It faces AWAY from the viewer and is seen from BEHIND in every frame: the plain magenta ball is the back of its head, and no eyes and no face ever show';
const ONE_CUT = 'Frames 2 to 7 are ONE wide, level cut';
const FOE_WALK = 'Frames 1 to 8, the first two rows, are ONE heavy stomping walk cycle';
/** What each board shows. The words follow the filmed frames: a painter told
 * only "a running cycle" draws one step eight times. */
const MOVES: Readonly<
  Record<Exclude<BoardName, `${string}-sheet`>, { view: string; moves: string }>
> = {
  'hero-run-down': {
    view: `It runs straight TOWARD the viewer. ${FRONT}`,
    moves:
      'The frames are one running cycle of two steps. In frames 1, 2 and 8 the foot at the RIGHT of the figure is down, low in the picture, and the other leg is folded up behind its own thigh; in frames 4, 5 and 6 the foot at the LEFT is down and the other leg is folded up; in frames 3 and 7 the legs change over, both feet hang at nearly the same height, and nothing touches the ground',
  },
  'hero-run-right': {
    view: `It runs to the RIGHT of the picture. ${SIDE}`,
    moves:
      'The frames are one running cycle of two steps. Frame 1: the near leg stands, bent, a little behind, and the far knee comes up in front. Frame 2: the near leg pushes off far behind and the far leg reaches forward. Frame 3: the far heel lands far in front and the near foot kicks up behind. Frame 4: the far leg stands under the body and the near lower leg is folded back. Frame 5: the far leg is a little behind and the near knee comes up in front. Frame 6: the far leg pushes off far behind and the near leg reaches forward. Frame 7: the near heel lands far in front and the far foot kicks up behind. Frame 8: the near leg stands under the body and the far lower leg is folded back',
  },
  'hero-run-up': {
    view: `It runs straight AWAY from the viewer. ${BEHIND}`,
    moves:
      'The frames are one running cycle of two steps. In frames 1, 2 and 8 the foot at the RIGHT of the figure is down and the other foot is lifted behind; in frames 4, 5 and 6 the foot at the LEFT is down and the other foot is lifted behind, its sole toward the viewer; in frames 3 and 7 the legs change over',
  },
  'hero-act-down': {
    view: FRONT,
    moves: `Frame 1: it stands at ease, both feet on the ground, the weapon held out at the LEFT. ${ONE_CUT}, the hero striding toward the viewer: 2 and 3, drawn back, the weapon points LEFT; 4, the arm reaches at the viewer and the weapon points straight at the viewer, strongly foreshortened, its far end nearest and largest; 5, it comes round to the lower right; 6 and 7, the arm lies across the chest and the weapon points RIGHT. Frame 8: it is knocked back by a blow, both arms flung up, one foot off the ground, eyes squeezed shut`,
  },
  'hero-act-right': {
    view: SIDE,
    moves: `Frame 1: it stands at ease, both feet on the ground, the weapon held out in front. ${ONE_CUT}, the hero striding to the right: 2 and 3, drawn back, the weapon points LEFT behind it; 4, the fist passes in front of the belly, the weapon still trailing to the left; 5 and 6, the arm is stretched out to the RIGHT, the weapon far ahead; 7, the arm bends across, the weapon points up beside the head. Frame 8: it is knocked back to the left by a blow, leaning far back, both arms flung up, eyes squeezed shut`,
  },
  'hero-act-up': {
    view: BEHIND,
    moves: `Frame 1: it stands at ease, both feet on the ground; the right elbow is BENT, the fist at the waist close to its side, and the weapon slants UP and to the right, so that its far end is as high as the shoulder. ${ONE_CUT} away from the viewer, the hero stepping forward: 2, the weapon points RIGHT; 3 and 4, arm and weapon reach up and to the right; 5, the weapon points UP the picture beyond the head; 6, up and to the left; 7, the right arm reaches forward across the chest, on the far side of the body: the head and the back HIDE the forearm, the hand and most of the weapon, and only its far end comes out from BEHIND the head at the LEFT. In frames 5, 6 and 7 the whole head, with all that is on it, is in FRONT of the arm and the weapon: neither is ever painted over it. Frame 8: it is knocked back toward the viewer by a blow, both arms flung up, one leg kicked back`,
  },
  'hero-hook-down': {
    view: `It throws a line with its LEFT hand, the one at the RIGHT of the picture, toward the viewer. ${FRONT}`,
    moves:
      'Frame 1: it draws back, the left elbow bent, the fist at its side. Frame 2: the left arm swings down and forward. Frames 3 and 4: the left arm is stretched out AT THE VIEWER, so that it hangs straight down the picture in front of the leg, strongly foreshortened, its large hand the nearest thing. Frame 5: it pulls, the left fist in front of its chest, one foot lifted. Frame 6: it leans back and heaves, the left fist beside the shoulder. Frames 7 and 8: it FLIES toward the viewer, head first, lying level in the air and seen from above: the head is in the middle and hides the trunk, the left arm reaches straight DOWN the picture, both legs stretch UP the picture behind it, the soles at the very top, and nothing touches the ground',
  },
  'hero-hook-right': {
    view: `It throws a line with its LEFT hand, the arm on the far side of the body, to the RIGHT of the picture. ${SIDE}`,
    moves:
      'Frame 1: the far arm comes up in front, bent. Frame 2: it swings forward, the hand still low. Frame 3: the far arm is stretched out level to the RIGHT, the hand open. Frame 4: the same, the hand closed to a fist. Frames 5 and 6: it leans far BACK to the left, the knees bent, and heaves, the far fist drawn up to its chin. Frames 7 and 8: it FLIES to the right, stretched out almost level in the air, the head and the far arm first, both legs trailing at the left; the near arm hangs down under the chest and holds the weapon, which lies along the body and is mostly HIDDEN behind it, so only its grip and a little of its end show; nothing touches the ground',
  },
  'hero-hook-up': {
    view: `It throws a line with its LEFT hand, the one at the LEFT of the picture, away from the viewer. ${BEHIND}`,
    moves:
      'Frame 1: the left arm is swung out to the side, one foot lifted. Frames 2, 3 and 4: the left arm is stretched straight UP the picture, far beyond the head. Frame 5: it pulls, the left elbow bent, the fist above the head. Frame 6: it crouches and heaves, both knees bent, the left fist at the shoulder. Frames 7 and 8: it FLIES away from the viewer: the left fist reaches up beside the head, which is half hidden by the shoulders, the back and both soles are turned to the viewer, and the right arm trails low at the right with the weapon pointing DOWN to the lower right; nothing touches the ground',
  },
  'foe-down': {
    view: FRONT,
    moves: `${FOE_WALK} toward the viewer, and the two legs take turns: in frames 1 and 2 the foot at the RIGHT is down in front and the other is behind; in 3 the feet are nearly level; in 4 the leg at the LEFT reaches far down the picture; in 5 and 6 the foot at the LEFT is down in front; in 7 the feet are nearly level; in 8 the leg at the RIGHT reaches far down the picture. The arms swing against the legs. Frame 9: it stands ready. Frame 10: it is coiled to strike, the fist at the LEFT raised beside its head, the other forearm across its chest. Frame 11: that fist comes round, low and wide, at the LEFT. Frame 12: it has punched toward the viewer: bent far forward, the arm at the left of the head reaches straight DOWN the picture and its fist is the lowest thing in the frame; the other arm is flung up behind at the right`,
  },
  'foe-right': {
    view: SIDE,
    moves: `${FOE_WALK} to the right, and the two legs take turns: in 1 it stands on the near leg; in 2 the far foot lifts in front; in 3 it takes a wide stride with the FAR leg in front and the near leg stretched back; in 4 the far foot is down in front; in 5 the legs pass; in 6 the near foot lifts in front; in 7 it takes a wide stride with the NEAR leg in front; in 8 it stands on the near leg. The arms swing against the legs. Frame 9: it stands ready. Frame 10: it is coiled to strike, the near fist raised high BEHIND its head at the left, the far fist in front of its chest. Frame 11: the near arm is raised and its fist passes in front of the face. Frame 12: it has punched: the trunk lies almost level, the near arm is stretched out straight to the RIGHT, far ahead of the head, the back leg stretched out to the left`,
  },
  'foe-up': {
    view: BEHIND,
    moves: `${FOE_WALK} away from the viewer, and the two legs take turns: in 1 and 2 the foot at the LEFT is nearest to the viewer and pushes off, its sole showing; in 3 the foot at the LEFT is lifted and it stands on the right one; in 4 and 5 the foot at the RIGHT is nearest to the viewer; in 6 it pushes off, its sole showing; in 7 it is lifted and the figure stands on the left foot; in 8 the foot at the LEFT is nearest again. The arms swing against the legs. Frame 9: it stands ready. Frame 10: it is coiled to strike, turned a little, the fist at the RIGHT raised beside its head. Frame 11: that fist goes up and forward beside the head at the right. Frame 12: it has punched away from the viewer: the arm at the RIGHT reaches straight UP the picture and its fist is the highest thing in the frame, beyond the head; the other arm is flung down at the left. The viewer looks at its BACK: whatever the right figure of @Image2 has on its back lies ON TOP of the back in ALL the frames, in front of the trunk, just as there, never behind the trunk and never peeping out behind the arms`,
  },
  'guardian-walk': {
    view: FRONT,
    moves:
      'The frames are ONE slow, crushing walk cycle toward the viewer, and the two legs take turns: in frame 1 it stands on the foot at the RIGHT, the other one behind; in 2 the feet are nearly level; in 3 the foot at the LEFT comes down in front, its toes up; in 4 its whole weight is on that foot at the LEFT, the lowest thing in the frame, and the fist at the right hangs low; in 5 it stands on the foot at the LEFT, the other one behind; in 6 the feet are nearly level; in 7 the foot at the RIGHT comes down in front, its toes up; in 8 its whole weight is on that foot at the RIGHT, and the fist at the left hangs low. The body tips and the head moves over the foot that stands. In every frame the chest shows',
  },
  'guardian-charge': {
    view: 'It charges like a bull, bent forward, the head low. Each row is ONE stride. ROW 1 (frames 1 to 4) runs straight TOWARD the viewer: its FACE, where the cyan patch is, is seen from the front. ROW 2 (frames 5 to 8) runs to the RIGHT, seen from its right side: its face is a profile looking to the right edge of the picture. ROW 3 (frames 9 to 12) runs AWAY and is seen from BEHIND: its broad back, no eyes and no face',
    moves:
      'Row 1, frame 1: both fists drawn back at its sides, it stands on the leg at the RIGHT; 2: the leg at the LEFT reaches far down the picture and the fist at the RIGHT swings low in front; 3: both fists drawn back, it stands on the leg at the LEFT; 4: the leg at the RIGHT reaches far down the picture and the fist at the LEFT swings low in front. Row 2, frame 5: the near leg reaches forward, the far foot is kicked up behind, the near arm hangs back; 6: it stands on the near leg and the near fist swings forward, low; 7: a wide stride, the near leg stretched back to the left, the near fist far ahead at the right, the far fist far behind at the left; 8: the legs pass under the body, the near fist before the knee. Row 3, frame 9: the foot at the LEFT is nearest to the viewer, its sole showing, and the fist at the RIGHT hangs low and wide; 10: it stands on the leg at the RIGHT, the other foot lifted; 11: the foot at the RIGHT is nearest to the viewer and the fist at the LEFT hangs low and wide; 12: it stands on the leg at the LEFT, the other foot lifted, its sole showing. Whatever the right figure of @Image2 has on its back lies ON TOP of the back in row 3',
  },
  'guardian-slam': {
    view: FRONT,
    moves:
      'Frame 1: both arms swing outward, the fists low and wide. Frame 2: both arms stretched out to the sides at the height of the shoulders. Frame 3: both forearms upright, the fists high and wide apart. Frame 4: both fists high above the head, close together. Frame 5: both fists come crashing down past the two sides of the head. Frame 6: it has smashed both fists into the ground: bent double, the head hangs over the fists, the great round BACK bulges above the head, the arms curve down at both sides, and the two fists lie side by side at the bottom. Frame 7: still bent double, the fists on the ground, but the back raised high by a deep breath. Frame 8: still bent forward, it pulls both fists off the ground, one at each side. In frames 6, 7 and 8 the viewer looks down on its back, as on the right figure of @Image2, and the chest hardly shows',
  },
};
export type MoveBoard = keyof typeof MOVES;

/** One board of a figure's moves, painted over mannequins after @Image2, the
 * figure's own sheet. `weapon`: it is the hero, who holds this. */
export function boardPrompt(name: MoveBoard, who: string, weapon?: HeldWeapon): string {
  const { view, moves } = MOVES[name];
  const foe = name.startsWith('foe');
  const three = foe || name === 'guardian-charge';
  const count = three ? 12 : 8;
  const sheet = name.startsWith('guardian')
    ? 'at the left it stands, at the right it is bent over and its back shows; seen by the same camera'
    : 'from the front, from the side and from behind, seen by the same camera';
  return [
    `@Image1 is a sprite sheet for a top-down action adventure game: ${count} frames of one animated character on a flat green background, ${three ? 'three' : 'two'} rows of four, read from left to right and from top to bottom. ${view}. ${TEMPLATE}. ${SEEN}. @Image2 is the CHARACTER SHEET of this character: ${sheet}.`,
    `Redraw the figure in every frame of @Image1 as the character of @Image2: ${said(who)}. It is the same character in all ${count} frames and the very one of @Image2: same head and face, colours, materials, markings, proportions, outline weight and shading, and whatever it wears or grows sits in the same place and has the same size in every frame.${weapon ? ' Where these words and @Image2 disagree about the head, @Image2 is right.' : ''} The whole mannequin is replaced, hands, feet and the darker limbs included, and the left arm and leg have exactly the colours of the right ones. ${
      weapon
        ? 'Clothes hang and swing with the body but never hide the lower legs or the feet.'
        : `Its build is that of @Image1: ${BUILD[foe ? 'foe' : 'guardian']}. The arms and the legs are always in full view: nothing that it wears or that grows on it covers a fist or a foot. It has exactly two arms, and both hands are empty.`
    }`,
    ...(weapon
      ? [
          `${holding(weapon)}. It is the very weapon of @Image2, the same size and the same way round in every frame.`,
        ]
      : []),
    `Each frame keeps exactly its pose and its viewing angle: every limb, knee, hand and foot stays where it is, at the same angle, length and size, and every figure keeps its place in the picture. ${moves}. All ${count} frames differ; every one is redrawn. Each head is the same size as the ball it replaces.`,
    `Art style: ${LOOK}. ${GREEN_LEFT}. ${SOLID}. ${REPLACED}${weapon ? ', and no plain yellow or orange stand-in' : ''}. No effects, motion lines, swoosh, trails, dust, floor or shadows. No text.`,
  ].join('\n\n');
}

// ----------------------------------------------------------------- objects

const NUMBER: Readonly<Record<number, string>> = { 5: 'FIVE', 7: 'SEVEN' };
/** What stands about in the rooms, in the order the game cuts it apart. */
export function propsPrompt(world: Adventure2WorldLook): string {
  const hook = world.idea === 'hook';
  const block =
    'a heavy square block seen STRAIGHT ON, never turned: its top is an upright square with one edge running level along the back and one edge running level along the front, its two sides straight up and down, and below the top only ONE face shows, the flat front, half as tall as the top is deep; no corner points at the viewer; it is of';
  const things = [
    `${said(world.pool)}, lying flat on the ground`,
    `${block} ${said(world.stone)}`,
    `${said(world.tool.look)}, ${hook ? 'standing upright, its points at the top, with no line or rope tied to it' : 'standing upright'}`,
    said(world.shard.look),
    `${said(world.shield)}: ONE shield alone, upright, taller than wide, its front turned squarely to the viewer, nobody holding it`,
    ...(hook
      ? [
          `${said(world.post)}: ONE post, upright, short and thick, its foot at the bottom`,
          `${said(world.ring)}, seen exactly from the front`,
        ]
      : []),
  ];
  return `Paint a tidy row of exactly ${NUMBER[things.length]} separate objects for a top-down action adventure game, evenly spaced with wide empty margins, all seen by the same camera, looking down at a steep angle so that the top and the front of each show. From left to right: ${things.map((thing, n) => `${n + 1}, ${thing}.`).join(' ')} Each is drawn at the same size, centred in its ${hook ? 'seventh' : 'fifth'} of the row, and none touches another. Art style: ${LOOK}. The background is perfectly flat pure green (#00ff00) everywhere, with no floor, shadow or text, and no bright green in the objects.`;
}

// ------------------------------------------------------------ story pictures

const PICTURE =
  'Not pixel art, not a photograph. One single picture that fills the frame from edge to edge. The attached pictures are design references only: do not copy their flat backgrounds or their view from above. No words, letters, numbers, logos, frames, panels or user interface.';
const hero = (world: Adventure2WorldLook, photo: number) =>
  `THE HERO (@Image1, seen there from above) is recognisably that exact character: ${said(world.hero)}. Keep the face, hair, skin tone, what is worn on the head, every piece of clothing and all its colours; turn the figure and give it the pose this scene asks for.${photo ? ` @Image${photo} is a photo of the person the hero is: take the head from it, just as it is, and nothing else: headwear stays on, and no hair is invented under it.` : ''} In the hero's ${world.idea === 'hook' ? 'right hand' : 'hand, where a hand is free'}: ${said(world.weapon.look)}.${world.idea === 'hook' ? ` In the left hand: a long thin line, and at its far end the hero's hook, ${said(world.tool.look)}.` : ''}`;
const guardian = (world: Adventure2WorldLook, n: number) =>
  `THE GUARDIAN (@Image${n}, seen there from above) is recognisably that exact figure: ${said(world.guardian.look)}. It towers over the hero.`;
const both = ({ idea, names, areas }: Adventure2WorldLook, area: 'area1' | 'area3') =>
  idea === 'hook'
    ? `The place, "${names.here}": ${said(areas[area].here.is)}, ${said(areas[area].here.light)}, with deep open drops: ${said(areas[area].here.drop)}.`
    : `The world: one place in two worlds. "${names.here}": ${said(areas[area].here.is)}, ${said(areas[area].here.light)}. "${names.there}": ${said(areas[area].there.is)}, ${said(areas[area].there.light)}.`;

/** A story card. @Image1 is the hero; for the guardian's, @Image2 is it; the
 * player's photo, when there is one, comes last. */
export function cardPrompt(world: Adventure2WorldLook, role: StoryArtRole, photo: boolean): string {
  const boss = role === 'boss';
  const scene = upper(said(world.scenes[role])).replaceAll('{hero}', 'the hero');
  return [
    'Paint a wide story illustration for a top-down action adventure game.',
    both(world, role === 'intro' ? 'area1' : 'area3'),
    `The scene: ${scene.replace(/(^|[.!?] )the hero/g, '$1The hero')}.`,
    hero(world, photo ? (boss ? 3 : 2) : 0),
    ...(boss ? [guardian(world, 2)] : []),
    `Composition: ${
      boss
        ? 'the guardian stays in the right half, the hero in the lower middle, and the upper left quarter is calm and dark, because words go there.'
        : 'the hero is in the right two thirds of this wide low picture, whole or from the knees up, the head never cut off; the upper left quarter is calm with little in it, because words go there.'
    }`,
    `Style: the finished painted look of @Image1, with bold dark outlines, rich colour and clear shapes, on a fully painted background. ${PICTURE}`,
  ].join('\n\n');
}

/** The cover. @Image1 is the hero, @Image2 the guardian, then the photo. */
export const coverPrompt = (world: Adventure2WorldLook, photo: boolean): string =>
  (world.idea === 'hook' ? hookCover : worldsCover)(world, photo);
const COVER_STYLE = `Composition: keep the hero's whole head and hands inside the middle 60 percent of the picture's height; only scenery lies along the top and the bottom edge. Style: the finished painted look of @Image1, with bold dark outlines, rich colour, dramatic light and clear shapes. ${PICTURE}`;
const hookCover = (world: Adventure2WorldLook, photo: boolean): string =>
  [
    'Paint the cover picture of a top-down action adventure game about a hero who flies across deep drops on a hook and line.',
    both(world, 'area1'),
    'The hero is in the very middle, large, seen from the front and a little from below, FLYING through the air toward the viewer over a bottomless drop: the left arm stretched ahead and up along the taut line that pulls them, the legs trailing behind, coat blown back, determined and full of life. The line runs out of the picture past the viewer, and the ledges and walls of the place rush by on both sides. Far behind, dim and huge between the walls, looms the guardian.',
    hero(world, photo ? 3 : 0),
    guardian(world, 2),
    COVER_STYLE,
  ].join('\n\n');
const worldsCover = (world: Adventure2WorldLook, photo: boolean): string =>
  [
    'Paint the cover picture of a top-down action adventure game about one place that exists in two worlds.',
    both(world, 'area1'),
    `The picture is split between them: the left side is the place as "${world.names.here}" has it, the right side the very same place, its walls and shapes running straight on, as "${world.names.there}" has it, with its other colours, light and weather. Along the line where they meet the air breaks like glass.`,
    'The hero stands in the very middle, large, seen from the front and a little from below, caught in the step from one world into the other, lit warm or cold from each side by its own world, determined and full of life. Far behind, dim and huge between the walls, looms the guardian.',
    hero(world, photo ? 3 : 0),
    guardian(world, 2),
    COVER_STYLE,
  ].join('\n\n');
