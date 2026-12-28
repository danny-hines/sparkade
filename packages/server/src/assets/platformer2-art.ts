// platformer2 presentation art (key art, player portraits, story scenes): the
// hero the game actually plays. A platformer2 hero is a library body in a
// fixed outfit with the player's head drawn on, so these pictures must draw
// that outfit, and nothing the sprite lacks, with the head bare. Everything
// here is local and deterministic: the words come from the design and the
// chosen body's catalogue entry, and the reference picture is composed with
// sharp from the body's own sheet (no paid call).
import { readFile } from 'node:fs/promises';
import sharp, { type OverlayOptions } from 'sharp';
import type { PlatformerPlayStyle } from '@sparkade/shared';
import type { BodyEntry } from './body-library';

/** What the key art's reference is for a platformer2 hero:
 *  - `photo-board`: the player's photo (left) beside the body frame (right);
 *  - `body`: the body frame alone (no photo). */
export type LibraryHeroReferenceKind = 'photo-board' | 'body';

/** Words that dress, arm or cover a hero rather than describe the person. */
const COSTUME_WORDS =
  /\b(?:hooded|helmeted|masked|armou?red|cloaked|caped|robed|suited|uniformed|hatted|visored|goggled|costumed|outfitted|equipped|armed|wielding|carrying|holding)\b/gi;
/** Where a no-photo hero concept moves from the person to the clothing. */
const CLOTHING_CUE =
  /(?:,|;|:|\.|\s)\s*(?:wearing|wears|wear|dressed|clad|sporting|garbed|outfitted|equipped|armed|wielding|carrying|holding|who wears|in (?:a|an|the|his|her|their)\b)/i;

/** The person in a design's hero concept, without the costume: for a photo
 * job nothing (the photo rules the person, and the design was asked for the
 * outfit alone); otherwise the words before the first clothing cue ("Adult
 * astronaut Mira Voss with short dark hair, wearing a white spacesuit…" ->
 * "Adult astronaut Mira Voss with short dark hair"), with dressing words
 * ("hooded", "armoured") taken out. Never a paid call: a concept that is all
 * costume simply gives nothing, and the outfit rule covers the rest. */
export function libraryHeroPersonWords(heroConcept: string, hasPhoto: boolean): string {
  if (hasPhoto) return '';
  const concept = heroConcept.replace(/\s+/g, ' ').trim();
  if (/^from the neck down\b/i.test(concept)) return '';
  const cue = CLOTHING_CUE.exec(concept);
  const person = (cue ? concept.slice(0, cue.index) : concept)
    .replace(COSTUME_WORDS, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:.]+$/, '')
    .trim();
  // A long remainder with no cue is a costume description, not a person;
  // "You wear …" leaves only a pronoun.
  if ((!cue && person.length > 120) || /^(?:you|he|she|they|i|the hero)$/i.test(person)) return '';
  // "Adult astronaut …" reads on after "The hero is"; a name keeps its capital.
  const lead = /^(?:a|an|the|adult|young|old|elderly|teenage|middle-aged)\b/i.test(person)
    ? person[0]!.toLowerCase() + person.slice(1)
    : person;
  return lead.slice(0, 160).trim();
}

/** How the play style shows in the hero's hands; the body holds nothing. */
function handsRule(playStyle: PlatformerPlayStyle | undefined): string {
  return playStyle === 'runAndGun'
    ? 'No gun or weapon in hand: shots fire from an open hand.'
    : 'Nothing held in the hands.';
}

/** The exact-outfit rule every platformer2 art prompt carries. */
export const LIBRARY_HERO_OUTFIT_RULE =
  'Exactly this outfit in every picture, nothing added: no armour, cape, emblem, headgear or carried gear.';

/**
 * The hero as the platformer2 art prompts describe it, in place of the
 * design's hero concept: the person (no-photo jobs only), the chosen body's
 * outfit sentence, the exact-outfit rule, a bare-head rule and what the hands
 * hold. Kept short: the portrait prompts keep only the first 500 characters
 * of a hero concept (no person words there: portraits need a photo), and the
 * hands rule, which a head-and-shoulders portrait needs least, comes last.
 */
export function libraryHeroArtConcept(input: {
  /** The design's (or validated spec's) hero concept. */
  heroConcept: string;
  hasPhoto: boolean;
  /** `describeBodyForArt(entry)`: "The hero is dressed as …". */
  artDescription: string;
  playStyle?: PlatformerPlayStyle;
}): string {
  const person = libraryHeroPersonWords(input.heroConcept, input.hasPhoto);
  return [
    person ? `The hero is ${person}.` : '',
    input.artDescription.trim(),
    LIBRARY_HERO_OUTFIT_RULE,
    input.hasPhoto
      ? 'Head as in the photo: headwear stays on, no hair guessed under it; no other hat, helmet, mask or hood.'
      : 'Head bare, face clearly visible: no helmet (it is off and out of sight), visor, mask, hood or hat.',
    handsRule(input.playStyle),
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\.$/, '');
}

/** The lead of a platformer2 key-art prompt, naming what its reference is. */
export function libraryHeroKeyArtLead(kind: LibraryHeroReferenceKind): string {
  return kind === 'photo-board'
    ? "The reference board has two panels. LEFT: the player's photo: immutable identity from the neck up (face and head shape, skin tone, hair, facial hair, glasses, headwear); headwear stays on and no hair is invented under it; keep their apparent adult age and never replace them with a generic character. RIGHT: the game's pixel-art hero body, the outfit to draw, exactly: same garments, colours, sleeves, trim and footwear, and nothing added; its head is an empty dashed circle, only a placeholder. Paint the person on the LEFT as the PLAYER HERO wearing exactly the RIGHT outfit. Do not copy the board layout, its plain backgrounds, the labels or the reference pose."
    : "The reference image is the game's pixel-art hero body, the outfit to draw, exactly: same garments, colours, sleeves, trim and footwear, and nothing added. Its head is an empty dashed circle, only a placeholder: give the hero a real, distinctive adult face and hair. Create the PLAYER HERO of this game wearing exactly this outfit. Do not copy the plain background or the reference pose.";
}

/** The conservative (policy fallback) form of `libraryHeroKeyArtLead`. */
export function libraryHeroKeyArtFallbackLead(kind: LibraryHeroReferenceKind): string {
  return kind === 'photo-board'
    ? 'Render the adult person in the LEFT panel of the reference board as the friendly player character, preserving their face, skin tone, hair and headwear, dressed exactly in the outfit of the pixel-art figure in the RIGHT panel (its empty dashed head is a placeholder). Do not copy the board layout.'
    : 'Create one friendly adult player character dressed exactly in the outfit of the pixel-art figure in the reference image; its empty dashed head is a placeholder, so give the character a real face and hair. Do not copy the plain background.';
}

const BODY_BACKGROUND = '#b9bdc6';
/** The head slot: an empty dashed circle in the background colour, so it
 * reads as a placeholder and not as a helmet or a bald head. */
const BLANK_HEAD_EDGE = '#5d616b';
/** The side of the square body frame (a key-art reference on its own). */
export const BODY_FRAME_SIZE = { width: 1024, height: 1024 } as const;
/** A board panel (`buildCharacterArtReference`'s layout): the body frame for a photo job. */
export const BODY_PANEL_SIZE = { width: 480, height: 880 } as const;

type BodyJson = {
  canvas: { width: number; height: number };
  animations: Record<
    string,
    { row: number; frames: { column: number; head?: { x: number; y: number; r: number } | null }[] }
  >;
};

/**
 * The chosen body's idle frame as a picture an art model can read: cut from
 * the body's largest sheet (the near-arm layer drawn over it), the magenta
 * head ball the head step would see replaced by an empty dashed outline, on a
 * plain background, enlarged with nearest-neighbour (no smoothing) to fill a
 * `size` picture. Deterministic for a given body and size.
 */
export async function bodyReferenceFrame(
  entry: Pick<BodyEntry, 'id' | 'bodyJson' | 'sheets' | 'front'>,
  size: { width: number; height: number } = BODY_FRAME_SIZE,
): Promise<Buffer> {
  const body = JSON.parse(await readFile(entry.bodyJson, 'utf8')) as BodyJson;
  const largest = <T extends { scale: number }>(list: T[]) =>
    [...list].sort((a, b) => b.scale - a.scale)[0];
  const sheet = largest(entry.sheets);
  if (!sheet) throw new Error(`body ${entry.id} has no sheet`);
  const front = entry.front.find((f) => f.scale === sheet.scale);
  const idle = body.animations['idle'];
  const frame = idle?.frames[0];
  if (!idle || !frame) throw new Error(`body ${entry.id} has no idle frame`);
  const scale = sheet.scale;
  const cw = Math.round(body.canvas.width * scale);
  const ch = Math.round(body.canvas.height * scale);
  const rect = { left: frame.column * cw, top: idle.row * ch, width: cw, height: ch };
  const cut = async (path: string) =>
    sharp(await readFile(path))
      .extract(rect)
      .png()
      .toBuffer();
  const layers: OverlayOptions[] = [{ input: await cut(sheet.path), left: 0, top: 0 }];
  if (frame.head) {
    const r = frame.head.r * scale;
    const edge = Math.max(1, Math.round(scale));
    const dash = Math.max(2, Math.round(r / 3));
    layers.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}"><circle cx="${frame.head.x * scale}" cy="${frame.head.y * scale}" r="${r}" fill="${BODY_BACKGROUND}" stroke="${BLANK_HEAD_EDGE}" stroke-width="${edge}" stroke-dasharray="${dash} ${dash}" shape-rendering="crispEdges"/></svg>`,
      ),
      left: 0,
      top: 0,
    });
  }
  if (front) layers.push({ input: await cut(front.path), left: 0, top: 0 });
  // The figure on a transparent cell, then trimmed to the figure.
  const figure = await sharp({
    create: { width: cw, height: ch, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(layers)
    .png()
    .toBuffer();
  const trimmed = await sharp(figure)
    .trim({ threshold: 0 })
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = trimmed.info;
  const k = Math.max(
    1,
    Math.floor(Math.min((size.width * 0.86) / width, (size.height * 0.86) / height)),
  );
  const big = await sharp(trimmed.data)
    .resize(width * k, height * k, { kernel: sharp.kernel.nearest })
    .png()
    .toBuffer();
  return sharp({
    create: { width: size.width, height: size.height, channels: 3, background: BODY_BACKGROUND },
  })
    .composite([
      {
        input: big,
        left: Math.round((size.width - width * k) / 2),
        top: Math.round((size.height - height * k) / 2),
      },
    ])
    .removeAlpha()
    .png()
    .toBuffer();
}

/**
 * The key art's reference for a platformer2 hero: with a photo, one board
 * with the photo (left) beside the body frame (right), in the layout
 * `buildCharacterArtReference` uses; without one, the body frame alone.
 */
export async function libraryHeroKeyArtReference(
  bodyFrame: Buffer,
  photo?: Buffer,
): Promise<{ kind: LibraryHeroReferenceKind; image: Buffer }> {
  if (!photo) return { kind: 'body', image: bodyFrame };
  const background = '#10131f';
  const panel = (image: Buffer, kernel: 'nearest' | 'lanczos3') =>
    sharp(image).rotate().resize(480, 880, { fit: 'contain', background, kernel }).png().toBuffer();
  const [identity, outfit] = await Promise.all([
    panel(photo, 'lanczos3'),
    panel(bodyFrame, 'nearest'),
  ]);
  const labels = Buffer.from(
    '<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><text x="256" y="48" text-anchor="middle" fill="#f5f7ff" font-family="monospace" font-size="22" font-weight="bold">LEFT · PHOTO · FROM THE NECK UP</text><text x="768" y="48" text-anchor="middle" fill="#f5f7ff" font-family="monospace" font-size="22" font-weight="bold">RIGHT · OUTFIT TO DRAW, EXACTLY</text></svg>',
  );
  const image = await sharp({ create: { width: 1024, height: 1024, channels: 3, background } })
    .composite([
      { input: identity, left: 16, top: 80 },
      { input: outfit, left: 528, top: 80 },
      { input: labels, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
  return { kind: 'photo-board', image };
}

/** What a platformer2 game's art is told and shown about its hero. */
export interface LibraryHeroArt {
  /** The hero concept the key art, portrait and story prompts get. */
  heroConcept: string;
  /** The key art's reference and what it is; null keeps today's (the photo,
   * or none) because there is no body to show or its frame could not be made. */
  reference: { kind: LibraryHeroReferenceKind; image: Buffer } | null;
}

/**
 * The hero for a platformer2 game's art. A chosen body with an outfit gives
 * `libraryHeroArtConcept`'s words and the photo-and-body board (or the body
 * frame alone without a photo); a body without an outfit sentence (the
 * built-in mannequin, a plain library mannequin) keeps the design's hero
 * concept and today's reference. Never throws: a frame that cannot be made
 * keeps today's reference with the new words.
 */
export async function libraryHeroArt(input: {
  entry: BodyEntry | null;
  artDescription: string | null;
  heroConcept: string;
  photo?: Buffer;
  playStyle?: PlatformerPlayStyle;
  /** The body frame (`bodyReferenceFrame`), injected so the caller can share it. */
  frame?: (entry: BodyEntry, size: { width: number; height: number }) => Promise<Buffer>;
}): Promise<LibraryHeroArt> {
  if (!input.artDescription) return { heroConcept: input.heroConcept, reference: null };
  const heroConcept = libraryHeroArtConcept({
    heroConcept: input.heroConcept,
    hasPhoto: !!input.photo,
    artDescription: input.artDescription,
    ...(input.playStyle ? { playStyle: input.playStyle } : {}),
  });
  if (!input.entry) return { heroConcept, reference: null };
  try {
    const size = input.photo ? BODY_PANEL_SIZE : BODY_FRAME_SIZE;
    const frame = await (input.frame ?? bodyReferenceFrame)(input.entry, size);
    return { heroConcept, reference: await libraryHeroKeyArtReference(frame, input.photo) };
  } catch {
    return { heroConcept, reference: null };
  }
}
