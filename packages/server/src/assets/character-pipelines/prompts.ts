// Prompts for the character pipelines. With a photo, no description and a
// body whose heads are not small on the game's sprite, the text is what
// scripts/character-lab.mts has sent since the facing sentence was last
// changed (2026-12-04: a standing body's head turned right, not to camera).
// The small-head words were changed the same day: with the earlier "the face
// is the largest and clearest part of the head" the run boards' faces came
// back at a median 0.73-1.0 of the ball (target 0.6; three of fifteen boards
// retried for it), and with "strong contrast" the hair darker and the beard
// heavier than in the photo. Rewordings tried live: "no heavier, no darker
// and no fuller" drew plain cartoon faces whose stubble was a few dots, lost
// at game size (facial hair is now asked for as a solid shade); "the head,
// hair included, is the size of the ball and no larger" left some heads
// without a neck, floating above the body; "no darker" hair came back paler
// than the photo (now: the same hue and lightness).
//
// 2026-12-04, likeness words: with a photo measured locally (head-tones.ts
// `photoWords`; the platformer2 hero asks for it, the lab does not), the
// small-head words name the hair colour, ask for measured stubble as one soft
// shade between the skin and the outline (a judge read a dark jaw band as a
// gaunt face, and a lighter one as clean-shaven),
// and for long hair keep its volume and waves in front of the shoulder as well
// as down the back (it came back as a flat sheet swept back like a tail).
// Nothing is said that was not measured; without words the text is unchanged.
// 2026-12-04, key-art picture: the facial-hair words for a photo ("exactly as
// light and as full as in the reference") drew a full beard on a clean-shaven
// key-art face (no-photo w6); a picture's words keep a clean-shaven face so.
//
// 2026-12-27, headwear: every V2 painter was told "bare-headed", also with a
// photo, so a bald player photographed in a cap raced with no cap and a full
// head of invented hair. What headwear covers cannot be known, so a photo is
// kept as it is from the neck up (`NECK_UP`), and only a hero who was made up
// is bare-headed.
import type { PhotoWords } from './head-tones';
import type { HeadReference } from './types';

/** What of a player's photo a painter keeps: all there is above the neck. */
export const NECK_UP =
  'Keep everything from the neck up exactly as the photo shows it: apparent adult age, face shape, skin tone, eye colour, hair colour, hair texture, hairstyle and hair length, facial hair, glasses, and whatever is worn on the head. A hat, cap, beanie, headband, headscarf or turban in the photo belongs to the person: the same one, in the same shape and colours and worn the same way round, stays on the head in every picture of them, also from the side and from behind. Never take it off, and never guess at what it covers: the only hair that shows is hair that can be seen in the photo, so where none is seen below the headwear, none is painted. A bald or shaved head stays bald. Nothing is put on a head that is bare in the photo.';
/** What an outfit says of the head. No picture is named, so that it can stand
 * in any prompt the outfit goes into. */
export const headWorn = (fromPhoto: boolean): string =>
  fromPhoto
    ? "The head is the player's own: headwear they are shown in stays on, with no hair invented under or around it, and nothing else is put on the head."
    : 'Bare-headed: no hat, helmet, hood or mask, so the face and hair show.';
/** Of a head painted over the template's ball. */
const HEAD_SIZE =
  'Each head is the same size as the ball it replaces; what is worn on it may reach a little beyond.';

export const STYLE =
  'clean 2D game sprite, flat cel shading with two or three tones per colour, a bold dark outline';
export const FACING =
  'The character faces the right side of the image in every frame, so every face looks toward the right, also when a fist is raised in front of it and also when the body stands turned partly toward the camera, where the head is turned three-quarters toward the right; no face looks straight out of the image.';
/** Below this head size on the game's sprite (pixels across at scale 1) the
 * prompt asks for a face drawn to read at that size. The bodies with heads
 * this small are the slimmer ones (8.5 px radius); ninja-01's is 11.7. */
export const SMALL_HEAD_PIXELS = 20;
/** For a head shown only a few pixels across in the game: what survives
 * the reduction is shape and contrast, not fine lines. */
export function smallHeadWords(
  headPixels: number,
  words: PhotoWords = {},
  picture = false,
): string {
  const facialHair = words.stubble
    ? 'the short stubble on the jaw, chin and upper lip as one soft, even shade, clearly darker than the skin but far lighter than the outline (not dots, and not a dark band or line along the jaw)'
    : picture
      ? 'facial hair only if the face in the picture has it, as a solid, even shaded area (not dots or lines) no fuller than there; a clean-shaven face in the picture stays clean-shaven, with no beard or stubble added'
      : 'any facial hair as a solid, even shaded area (not dots or lines) exactly as light and as full as in the reference, no heavier';
  const hair = words.hairColour
    ? `the hair ${words.hairColour} as in the reference, the same hue and lightness`
    : 'the hair the same hue and lightness as in the reference';
  const shape = words.longHair
    ? 'the hair frames the face without covering it and keeps its length, volume and loose waves: it falls past the shoulders, in locks in front of the shoulder that frame the face as well as down the back, and hangs and sways with the body when running or jumping instead of streaming out behind or lying flat like a swept-back sheet.'
    : 'the hair frames the face without covering it and lies close to the head instead of puffing out around it.';
  return `In the game each head is shown only about ${Math.round(headPixels)} pixels across, so draw every face to stay recognisable at that size: strong contrast between skin and features; a clearly shaped jaw and chin; eyes and eyebrows as distinct dark marks; ${facialHair}; ${hair}, shaded in two or three tones that follow its strands, with its highlights; and a dark outline around the head and hair like the body's. Draw the face at a natural size for the head, with the neck joining the body below it: ${shape}`;
}

/** How the prompt names the reference in the top-left corner. */
function words(head: HeadReference) {
  const description = head.description?.trim();
  if (head.kind === 'photo')
    return {
      intro: `TOP LEFT is a reference photo of the player${description ? `: ${description}` : ''}.`,
      upper: 'PHOTO',
      lower: 'photo',
      who: 'the person in the photo',
    };
  return {
    intro: `TOP LEFT is a reference picture of the hero${description ? `: ${description}` : ''}.`,
    upper: 'PICTURE',
    lower: 'picture',
    who: 'the hero in the picture',
  };
}

export function headEditPrompt(
  count: number,
  withReference: boolean,
  head: HeadReference,
  headPixels?: number,
  likeness?: PhotoWords,
): string {
  const w = words(head);
  const small =
    headPixels !== undefined && headPixels < SMALL_HEAD_PIXELS
      ? ` ${smallHeadWords(headPixels, likeness, head.kind === 'picture')}`
      : '';
  return [
    `This image is a sprite sheet for a 2D video game. ${w.intro}${withReference ? ` BELOW THE ${w.upper} is the same person already drawn as this character, in the art style of the game.` : ''} The rest shows ${count} frames of one animated character on a flat green background. In every frame the character's head is a plain magenta ball: a placeholder.`,
    `Replace each magenta ball with the head of ${w.who}, drawn in the same art style as the body: ${STYLE}. Keep their likeness: hair colour, hairstyle and hair length, skin tone, facial hair, face shape and apparent age.${head.kind === 'photo' ? ` ${headWorn(true)}` : ''}${withReference ? ` Every head matches the drawn reference below the ${w.lower} exactly: the same hair colour, hairstyle, headwear if any, skin tone and face.` : ''} ${HEAD_SIZE} It joins the neck naturally. ${FACING} Long hair falls naturally over the shoulders and back.${small} The head and hair look the same in every frame: same face, same hairstyle, same size, nothing added.`,
    `Change nothing else. Every body keeps exactly its pose, position, size, outfit, gloves, colours and outline. A hand or arm that passes in front of the ball stays in front of the head. The background stays the same flat pure green. No magenta remains. The ${w.lower} stays where it is. No text.`,
  ].join('\n\n');
}

export function fullEditPrompt(
  count: number,
  withReference: boolean,
  character: string,
  head: HeadReference,
): string {
  const w = words(head);
  return [
    `This image is a sprite sheet for a 2D video game. ${w.intro}${withReference ? ` BELOW THE ${w.upper} is the finished hero, already drawn in the art style of the game.` : ''} The rest shows ${count} frames of one animated character on a flat green background. The character is a pose template: its head is a plain magenta ball and its body is a placeholder, a blank mannequin or a stand-in outfit. Its arm and leg farther from the viewer are drawn darker only so that the two sides can be told apart.`,
    `Redraw the character in every frame as this hero: ${character}. Replace the magenta ball with the head of ${w.who}, keeping their likeness: hair colour, hairstyle and hair length, skin tone, facial hair, face shape and apparent age.${head.kind === 'photo' ? ` ${headWorn(true)}` : ''} Replace the whole placeholder body, hands, feet, the darker far arm and the darker far leg included, with the hero in their outfit: both arms are dressed alike and both legs are dressed alike, and none of the placeholder's own surface is left in any frame.${withReference ? ` Every frame shows exactly the hero drawn below the ${w.lower}: the same head, the same outfit, the same colours and the same accessories, with nothing added and nothing left off.` : ''} The hero looks identical in every frame: same outfit, same colours, same accessories, same head, same proportions. Nothing is added or removed between frames, and nothing new appears: no effects, flames, trails or props.`,
    `Each frame keeps exactly its pose: every limb, hand and foot stays where it is, at the same angle and the same size. Do not move, resize, rotate or re-pose any figure, and keep each figure in the same place in the image. ${HEAD_SIZE} ${FACING}`,
    `Art style: ${STYLE}. The background stays the same flat pure green. No magenta remains. The ${w.lower} stays where it is. No text.`,
  ].join('\n\n');
}

// ---------------------------------------------------------------------------
// sheet-repaint (2026-12-08): the wording of the character-bible experiment
// (scripts/character-bible-lab.mts, variant D, the one judged best on the
// pirate case), with the pirate's own garments taken out of the fixed text:
// the outfit now arrives only through `character`.

/** The look asked of the model sheet and of every repainted frame. */
export const PIXEL_STYLE =
  'polished 16-bit SNES-era platformer pixel art: crisp square pixel clusters, hard edges, a dark one-pixel-style outline around the whole figure, rich shading with three or four tones per colour (light, mid, shadow, deep shadow), visible folds and material detail in the cloth and leather, small metal highlights, expressive readable silhouette, limited palette, no antialiasing, blur, gradients or photorealism';

/** The same, hand-painted (`platformer2.heroStyle: painted`). The pixel-art
 * sentence makes a model spend the picture's real pixels on large fake ones
 * (2026-12-16: Muse Image 2.0 drew blocky figures with it and clean, finely
 * detailed ones with this). */
export const PAINTED_STYLE =
  'a polished hand-painted 2D game character illustration, like the hero of a modern hand-drawn platformer: clean confident linework with a thin dark outline around the whole figure, smooth cel shading with three or four tones per colour (light, mid, shadow, deep shadow), visible folds and material detail in the cloth and leather, small metal highlights, expressive readable silhouette, sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering';

/** How a redrawn hero is rendered. */
export const HERO_STYLES = ['pixel', 'painted'] as const;
export type HeroStyle = (typeof HERO_STYLES)[number];
/** Each style's sentence, its name inside a sentence, and what its frames
 * are likened to. */
const HERO_STYLE_WORDS: Record<HeroStyle, { look: string; rendering: string; like: string }> = {
  pixel: {
    look: PIXEL_STYLE,
    rendering: 'pixel-art rendering',
    like: "one SNES game's sprite",
  },
  painted: {
    look: PAINTED_STYLE,
    rendering: 'painted rendering',
    like: "one hand-drawn game's animation",
  },
};

/** Words in a design's hero concept that describe the head, not the outfit. */
const HEAD_WORDS =
  /\b(hair|haired|ponytail|pigtails?|braids?|braided|bun|bangs|fringe|beard|bearded|moustache|mustache|stubble|goatee)\b/i;
/** And what it puts on the head. A hood is not here: it hangs from a coat that
 * must stay. */
const HEADWEAR_WORDS =
  /\b((?<!toe[ -])cap(?! sleeves?)|hats?|helmets?|beanies?|berets?|bonnets?|bandanas?|headbands?|headscar(f|ves)|headdress|headgear|turbans?|tiaras?|goggles|visors?|masks?)\b/i;

/** The hero's outfit as the model sheet and the repaint are told it, from the
 * design's hero concept (a photo job's is written to the player: "You wear a
 * crimson captain coat…"). The hands stay empty: the game draws shots and
 * swings itself, and a held blade changes from frame to frame. So would a hat
 * the painter made up, and a hero from the key art has none; a player's own
 * stays on. */
export function repaintOutfitWords(
  heroConcept: string,
  /** `headFromPhoto`: the head is the player's own, so the parts of the
   * concept that describe hair, a beard or headwear are dropped. A gardener's concept
   * ended "a straw sun hat worn over tied-back hair", and a player with short
   * hair was drawn with a ponytail in every frame. */
  options: { headFromPhoto?: boolean } = {},
): string {
  let concept = heroConcept
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^You wear\b/i, 'They wear')
    .replace(/^You are\b/i, 'They are')
    .replace(/\byour\b/g, 'their')
    .replace(/[.\s]+$/, '');
  if (options.headFromPhoto) {
    const parts = concept.split(/,\s*(?:and\s+)?/);
    const kept = parts.filter((part) => !HEAD_WORDS.test(part) && !HEADWEAR_WORDS.test(part));
    // Nothing but head words would leave no outfit at all: keep the text then.
    if (kept.length && kept.length < parts.length) concept = kept.join(', ');
  }
  return `${concept ? `${concept}. ` : ''}${headWorn(!!options.headFromPhoto)} Hands empty: any weapon stays sheathed or holstered at the body and nothing is held.`;
}

/** The one image call that draws the hero's model sheet: front, side and back
 * on green. `source` is what the attached image is: the player's photo, or a
 * picture of the hero (the game's key art). */
export function characterSheetPrompt(input: {
  source: 'photo' | 'picture';
  /** `repaintOutfitWords(heroConcept)`. */
  outfit: string;
  /** Default `pixel`. */
  style?: HeroStyle;
}): string {
  const photo = input.source === 'photo';
  const who = photo
    ? `The character is the person in the attached photo as the hero of a video game. ${NECK_UP} Short hair stays just as short and cut the same way, and is not lengthened, tied back or restyled; long hair stays as long and falls over the shoulders and down the back. A beard, moustache or stubble in the photo stays; none is added when the photo has none. The head comes only from the photo: where the outfit text below mentions hair, a face or anything worn on the head, ignore that part. The clothes in the photo from the neck down are not the outfit. Adult proportions, not chibi.`
    : 'The character is the PLAYER HERO of the attached picture, the key art of a video game: its large central figure, not the villain or anyone else in it. Keep that hero from the neck up exactly as painted: apparent age, face shape, skin tone, hair colour, hairstyle and hair length, and facial hair only if the picture shows it. Adult proportions, not chibi.';
  return [
    'Create a CHARACTER MODEL SHEET (turnaround) for a 2D side-scrolling platform game: the same single character drawn three times, side by side in one row, full body from the top of the hair or headwear to the soles of the feet, each figure the same height and standing on the same ground line, evenly spaced with a wide gap between them.',
    'LEFT: FRONT view, facing the viewer. MIDDLE: SIDE view in strict profile facing RIGHT (this is the view used in the game; draw it largest in detail and clearest). RIGHT: BACK view, seen from behind.',
    'All three in the same neutral standing pose: feet slightly apart, arms relaxed at the sides, hands empty.',
    who,
    `Outfit, identical in all three views: ${input.outfit} Every piece shows in every view where it would be visible: each garment's length, cut, collar, cuffs and trim, belts and what hangs from them, and the footwear.`,
    `Art style: ${HERO_STYLE_WORDS[input.style ?? 'pixel'].look}.`,
    `Background: perfectly flat solid #00ff00 green everywhere, no floor, shadow, scenery, frame, labels, text, letters, arrows or colour swatches. Do not use bright green in the character${photo ? '; headwear that is bright green in the photo becomes a dark, dull green' : ''}.`,
  ].join('\n\n');
}

/** How the reference panel cut from a model sheet is laid out, for the
 * repaint prompt (`HeadReference.description`). */
export const SHEET_PANEL_THREE_VIEWS =
  'the large figure is the hero from the SIDE facing right (the view to copy in every frame), and the two small figures beside it are the same hero from the front and from the back';
export const SHEET_PANEL_WHOLE =
  'the same hero drawn from more than one side; the figure in profile facing right is the view to copy in every frame';

/** What each animation's frames show, so a board is not redrawn as the pose
 * of the reference beside it: a board of run-and-shoot frames came back as
 * plain running figures, larger and without the outstretched arm. */
const ACTION_WORDS: Record<string, string> = {
  idle: 'standing still, upright, arms at the sides',
  run: 'running',
  jump: 'jumping: crouched to leap, stretched upward, and tucked in the air',
  attack: 'throwing a punch with the near arm',
  shoot: 'standing upright with the near arm stretched straight forward at shoulder height',
  'jump-shoot':
    'jumping with the near arm stretched straight forward at shoulder height in every frame',
  'run-shoot':
    'running with the near arm stretched straight forward at shoulder height in every frame; only the legs and the far arm move',
};

/** The sentence naming what a board's frames show (empty when unknown). */
export function boardActionWords(animations: readonly string[] = []): string {
  const known = animations.flatMap((name) => (ACTION_WORDS[name] ? [ACTION_WORDS[name]!] : []));
  if (!known.length) return '';
  return ` The frames here show the hero ${known.join('; and ')}. An arm stretched forward in the template stays stretched forward, exactly as long and exactly as high.`;
}

export function sheetRepaintPrompt(
  count: number,
  withReference: boolean,
  character: string,
  head: HeadReference,
  animations: readonly string[] = [],
  style: HeroStyle = 'pixel',
): string {
  const layout = head.description?.trim() || SHEET_PANEL_WHOLE;
  const words = HERO_STYLE_WORDS[style];
  return [
    `This image is a sprite sheet for a 2D video game. TOP LEFT is the CHARACTER MODEL SHEET of the hero: ${layout}.${withReference ? ' BELOW IT is the finished hero already drawn in a running pose in the art style of the game.' : ''} The rest shows ${count} frames of one animated character on a flat green background. The character is a pose template: its head is a plain magenta ball and its body is a blank grey mannequin. Its arm and leg farther from the viewer are drawn darker only so that the two sides can be told apart.`,
    `Redraw the character in every frame as this hero: ${character} Draw exactly the hero of the model sheet in every frame: the same face, hair colour, hairstyle and hair length, the same headwear if the sheet shows any, skin tone, the same outfit pieces in the same colours and the same places (each garment's length, cut, collar, cuffs and trim; belts and what hangs from them; the footwear), the same proportions and the same ${words.rendering}, outline weight and shading. Copy the side view for the way the hero looks from the side. Replace the whole mannequin, hands, feet, the darker far arm and the darker far leg included, with the hero in their outfit: both arms are dressed alike and both legs are dressed alike, and none of the mannequin's own grey surface is left in any frame.${withReference ? ' Every frame matches the hero drawn below the model sheet exactly.' : ''} The hero looks identical in every frame: same outfit, same colours, same accessories, same head, same proportions. Nothing is added or removed between frames, and nothing new appears: no effects, flames, trails or props.`,
    `Each frame keeps exactly its pose: every limb, hand and foot stays where it is, at the same angle and the same size. Do not move, resize, rotate or re-pose any figure, and keep each figure in the same place in the image: the poses come from the templates, never from the model sheet or the hero drawn below it.${boardActionWords(animations)} Every one of the ${count} frames is redrawn; none is left out or left as a mannequin. ${HEAD_SIZE} ${FACING}`,
    `Art style: ${words.look}. Every frame is drawn in this same ${words.rendering}, with the same outline weight and the same shading, like the frames of ${words.like}. The background stays the same flat pure green. No magenta remains. The model sheet at the top left stays where it is. No text.`,
  ].join('\n\n');
}

/** The paragraph added to a repaint board's prompt when further pictures go
 * with it (a model that takes several: `ImageEditRequest.references`): the
 * hero's whole model sheet, and the player's photo when there is one. The
 * small sheet in the board's corner alone lost the likeness with Muse Image
 * 2.0 (2026-12-16: generic faces without these, the photo's with them). */
export function sheetRepaintReferenceWords(withPhoto: boolean): string {
  return [
    'Further pictures are attached as references only: @Image1 is the sprite sheet to repaint, as described above.',
    '@Image2 is the full-size character model sheet of the hero (front, side and back): every figure is this exact character, with the same face, hair, headwear if any, skin tone, outfit and colours.',
    withPhoto
      ? '@Image3 is a photo of the real person the hero is: in every frame the head stays recognisably this person (same face shape, hairstyle, hair colour, facial hair and glasses), drawn in the style of the model sheet. A hat, cap or other headwear in the photo stays on in every frame, and no hair is invented under it. Do not invent a different or generic face.'
      : '',
    'Do not copy the layout or background of the reference pictures; only the sprite sheet is repainted.',
  ]
    .filter(Boolean)
    .join(' ');
}
