// Muse Image likeness assets. This module owns prompts and deterministic image
// post-processing, while its caller owns the actual Meta API adapter. Keeping
// that edit call injectable lets the pipeline record usage/cost and apply its
// retry policy without coupling likeness rendering to job storage.
import sharp from 'sharp';
import { PORTRAIT_SIZE } from '@sparkade/shared';
import type {
  MetaImageCallOptions,
  MetaImageEditRequest,
  MetaImageResult,
} from '../providers/meta-image';
import { PAINTED_PICTURE_LOOK, type SpriteStyle } from '../assets/sprite-style';
import type { FaceFeatures } from './features';

/** Runner-injectable seam around MetaImageAdapter.edit(). */
export type LikenessImageEdit = (
  request: MetaImageEditRequest,
  options?: MetaImageCallOptions,
) => Promise<MetaImageResult>;

export interface LikenessImageGenerationOptions {
  /** Muse Image output size/aspect-ratio hint. */
  size?: string;
  /** Stable request owner, when the caller wants Meta-side attribution. */
  user?: string;
  /** Model, timeout, and abort controls forwarded to MetaImageAdapter.edit(). */
  callOptions?: MetaImageCallOptions;
  /** View authored for directional in-game head slots. Defaults to front. */
  direction?: GeneratedHeadDirection;
  /** Design-stage canonical game-world wardrobe. Portraits use the visible
   * collar and shoulders to match story and gameplay art. */
  heroConcept?: string;
  /** Boards anchor likeness to the photo and rendering style to key art.
   * Adventure additionally supplies its approved gameplay hero. */
  referenceLayout?: 'photo' | 'game-hero-board' | 'adventure-hero-board';
  /** `painted`: in the painted look of a V2 game's cover, and kept at
   * PAINTED_PORTRAIT_SIZE. `pixel` (the default): the older games' pixel art. */
  style?: SpriteStyle;
}

/** The story card's portrait box is PORTRAIT_SIZE units wide and the screen has
 * two pixels to the unit, so a painted portrait is seen pixel for pixel. Any
 * kiosk draws one of this size: it scales whatever it is given to the box. */
export const PAINTED_PORTRAIT_SIZE = PORTRAIT_SIZE * 2;

export const GENERATED_PORTRAIT_PROMPT_VERSION = 'generated-portrait-v6';
export const GENERATED_DEFEAT_PORTRAIT_PROMPT_VERSION = 'generated-defeat-portrait-v6';

function boardInstruction(
  layout: LikenessImageGenerationOptions['referenceLayout'],
  style?: SpriteStyle,
): string {
  if (layout === 'adventure-hero-board') {
    return 'Use the attached labeled Adventure hero board. TOP LEFT is the exact player photo and immutable neck-up likeness truth. TOP RIGHT is the canonical key-art hero and immutable portrait rendering-style and wardrobe truth. BOTTOM is the selected gameplay hero and immutable costume, palette, and body-proportion truth.';
  }
  if (layout === 'game-hero-board') {
    // A painted game's board has no words on it (buildCharacterArtReference).
    return `Use the attached ${style === 'painted' ? 'board of two pictures side by side' : 'labeled game hero board'}. LEFT is the exact player photo and immutable neck-up likeness truth. RIGHT is the canonical key art and immutable rendering-style, palette, and wardrobe truth. Render only the player portrait; do not copy the board layout, other characters, or scenery.`;
  }
  return '';
}

const boardStyleInstruction = (style: SpriteStyle | undefined) =>
  `Match the key art's ${style === 'painted' ? 'painting technique' : 'pixel technique'}, outline weight, color ramps, shading, and level of facial detail. The source photo remains authoritative for apparent age, head proportions, likeness, and accessories even if the key art simplifies them. Change composition for a portrait, never change the character into a younger, cuter, or more cartoonish interpretation.`;
/** The picture in the size the story card draws it at. */
export const portraitPicture = (image: Buffer, style: SpriteStyle | undefined): Promise<Buffer> => {
  const side = style === 'painted' ? PAINTED_PORTRAIT_SIZE : PORTRAIT_SIZE;
  return sharp(image).resize(side, side, { fit: 'cover', kernel: 'lanczos3' }).png().toBuffer();
};

export function describeVisibleTraits(feat: FaceFeatures | null): string {
  if (!feat) {
    return 'every visible identity trait in the reference, including skin tone, hair texture and style, accessories, head shape, and facial proportions';
  }
  const bits: string[] = [];
  bits.push(
    feat.hairStyle === 'hidden'
      ? 'scalp hair fully hidden by the headwear; do not invent visible hair'
      : (feat.hairColor ?? '').trim().toLowerCase() === 'none' || feat.hairStyle === 'bald'
        ? 'bald'
        : `${feat.hairStyle ?? 'visible'} hair`,
  );
  if (feat.facialHair && feat.facialHair !== 'none') bits.push(`a ${feat.facialHair}`);
  if (feat.glasses) bits.push('glasses');
  if (feat.headwear) bits.push('their headwear');
  return bits.join(', ');
}

function wardrobeInstruction(heroConcept: string | undefined): string {
  const concept = heroConcept?.replace(/\s+/g, ' ').trim().slice(0, 500);
  return concept
    ? `The source photo's clothing below the neck is not identity. Dress the visible neck, collar, and shoulders in this canonical game-world outfit: ${concept}.`
    : '';
}

async function requestImageEdit(
  photo: Buffer,
  prompt: string,
  edit: LikenessImageEdit,
  options: LikenessImageGenerationOptions,
): Promise<MetaImageResult> {
  // Normalize the input so arbitrary uploads are never mislabeled upstream.
  const board = !!boardInstruction(options.referenceLayout);
  const side = board ? 1024 : 512;
  const png = await sharp(photo)
    .rotate()
    .resize(side, side, { fit: 'contain', background: '#10131f' })
    .png()
    .toBuffer();
  return edit(
    {
      prompt,
      image: png,
      imageMimeType: 'image/png',
      imageFilename:
        options.referenceLayout === 'adventure-hero-board'
          ? 'adventure-hero-reference-board.png'
          : board
            ? 'game-hero-reference-board.png'
            : 'player-photo.png',
      outputFormat: 'png',
      size: options.size ?? '1024x1024',
      ...(options.user ? { user: options.user } : {}),
    },
    options.callOptions,
  );
}

/** It is seen small, on a card, where the happy and the sad one take turns. */
const CLOSE_CROP =
  'The head, with all that is worn on it, is whole and fills about two thirds of the height, centred. The shoulders run off the bottom edge of the picture, with no ragged or faded paint edge. The clothes are exactly those the hero wears in the key art when it is attached: the same garments, colours and collar, nothing added or changed.';

/** Generate one stylised portrait from the photo; returns a PNG of
 * PORTRAIT_SIZE, or of PAINTED_PORTRAIT_SIZE in the painted style. */
export async function generatePortrait(
  photo: Buffer,
  feat: FaceFeatures | null,
  edit: LikenessImageEdit,
  options: LikenessImageGenerationOptions = {},
): Promise<Buffer> {
  const adventureBoard = options.referenceLayout === 'adventure-hero-board';
  const board = boardInstruction(options.referenceLayout, options.style);
  const prompt = [
    board ||
      `Redraw the person in this photo as a ${options.style === 'painted' ? 'hand-painted' : '16-bit pixel-art arcade'} video-game character —`,
    'a front-facing head-and-shoulders portrait bust.',
    adventureBoard
      ? `Preserve the TOP-LEFT person's recognizable likeness from the neck up: ${describeVisibleTraits(feat)}, their skin tone, face shape, facial proportions, and expression. Match the TOP-RIGHT key art's high-density pixel technique, natural heroic adult proportions, outline weight, color ramps, and level of facial detail.`
      : `Preserve their exact adult likeness from the neck up: ${describeVisibleTraits(feat)}, their apparent age, face and head shape, jaw, cheek structure, eye size and spacing, nose, mouth, skin tone, hairline, and expression.`,
    'Preserve visible glasses, headwear, hair, facial hair, and other head accessories exactly. Never remove or replace an accessory that is present, and never invent one that is absent.',
    board ? boardStyleInstruction(options.style) : '',
    wardrobeInstruction(options.heroConcept),
    'The portrait must look like the same adult person—not a younger or generic mascot interpretation. Use normal adult head-to-shoulder proportions. No chibi, super-deformed, oversized head, oversized anime eyes, tiny shoulders, rounded baby-like face, doll proportions, childlike anatomy, de-aging, or cute caricature.',
    board
      ? "Use a simple plain dark background; preserve the game's rendering style."
      : 'Clean flat colours, a bold dark outline, a simple plain dark background.',
    options.style === 'painted'
      ? `${PAINTED_PICTURE_LOOK} NOT photorealistic. ${CLOSE_CROP}`
      : 'Retro SNES game art, stylised and characterful, NOT photorealistic.',
  ].join(' ');

  const generated = await requestImageEdit(photo, prompt, edit, options);
  // Into the retro portrait slot the story card already renders (pixelated).
  return portraitPicture(generated.image, options.style);
}

/** Generate a story-aware losing expression without changing the player's identity. */
export async function generateDefeatPortrait(
  photo: Buffer,
  feat: FaceFeatures | null,
  defeatContext: string,
  edit: LikenessImageEdit,
  options: LikenessImageGenerationOptions = {},
): Promise<Buffer> {
  const context = defeatContext.replace(/\s+/g, ' ').trim().slice(0, 800);
  const accessoryInstruction = feat
    ? feat.glasses
      ? 'Preserve their glasses exactly.'
      : 'The person is not wearing eyewear. Do not add glasses, sunglasses, goggles, lenses, or frames.'
    : 'Preserve accessories exactly as visibly shown in the reference photo. Add no accessory that is absent.';
  const adventureBoard = options.referenceLayout === 'adventure-hero-board';
  const board = boardInstruction(options.referenceLayout, options.style);
  const prompt = [
    board ||
      `Redraw the exact person in this photo as a ${options.style === 'painted' ? 'hand-painted' : '16-bit pixel-art arcade'} video-game character —`,
    'a front-facing head-and-shoulders portrait bust for a game defeat story card.',
    `Defeat context: ${context || 'The hero has lost this round.'}`,
    'Give them a clearly readable, natural expression of disappointment, worry, sadness, or concern that best fits this specific setback. Keep the emotion sympathetic and resilient, not comedic or exaggerated.',
    adventureBoard
      ? `Preserve the TOP-LEFT person's recognizable likeness: ${describeVisibleTraits(feat)}, their skin tone, hair, face shape, facial proportions, and all visible identity cues. Match the TOP-RIGHT key art's high-density pixel technique, natural heroic adult proportions, outline weight, color ramps, and facial detail. ${accessoryInstruction}`
      : `Preserve their exact adult likeness: ${describeVisibleTraits(feat)}, their apparent age, face and head shape, jaw, cheek structure, eye size and spacing, nose, mouth, skin tone, hairline, hair, facial proportions, and all visible identity cues. ${accessoryInstruction}`,
    wardrobeInstruction(options.heroConcept),
    board ? boardStyleInstruction(options.style) : '',
    'The portrait must look like an alternate expression of the same adult person—not a younger or generic mascot interpretation. Use normal adult head-to-shoulder proportions. No chibi, super-deformed, oversized head, oversized anime eyes, tiny shoulders, rounded baby-like face, doll proportions, childlike anatomy, de-aging, or cute caricature.',
    'Change only the expression; do not add injuries, wounds, bruises, gore, tears streaming down the face, or signs of death.',
    board
      ? "Use a simple plain dark background; preserve the game's rendering style."
      : 'Clean flat colours, a bold dark outline, a simple plain dark background.',
    `${options.style === 'painted' ? `${PAINTED_PICTURE_LOOK} NOT photorealistic. ${CLOSE_CROP}` : 'Polished retro SNES game art, stylised and characterful, NOT photorealistic.'} No text, caption, border, or watermark.`,
  ].join(' ');

  const generated = await requestImageEdit(photo, prompt, edit, options);
  return portraitPicture(generated.image, options.style);
}

export const GENERATED_HEAD_SIZES = [12, 16, 20, 24, 28] as const;
export type GeneratedHeadSize = (typeof GENERATED_HEAD_SIZES)[number];
export type GeneratedHeadDirection = 'front' | 'side' | 'back';
export const GENERATED_HEAD_PROMPT_VERSION = 'generated-heads-v3';

export interface GeneratedHeadSprites {
  /** Full-resolution, square, transparent-background source for inspection. */
  master: Buffer;
  heads: Record<GeneratedHeadSize, Buffer>;
}

/**
 * Remove near-neon green-screen pixels, including regions that the model
 * accidentally encloses behind its dark outline. The narrow key preserves
 * emerald/dark-green hair and accessories while the exact #00ff00 prompt keeps
 * the background separable. The remaining head is cropped into a padded square.
 */
export async function extractGeneratedHead(image: Buffer, padding = 0.1): Promise<Buffer> {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const count = width * height;
  const isGreenScreen = (pixel: number): boolean => {
    const offset = pixel * 4;
    const r = data[offset]!;
    const g = data[offset + 1]!;
    const b = data[offset + 2]!;
    return g >= 190 && r <= 90 && b <= 90 && g - r >= 120 && g - b >= 120;
  };
  let removed = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let pixel = 0; pixel < count; pixel++) {
    const offset = pixel * 4;
    if (isGreenScreen(pixel)) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
      data[offset + 3] = 0;
      removed++;
    }
    if (data[offset + 3] === 0) continue;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (removed < count * 0.05)
    throw new Error('generated head did not contain a removable green background');
  if (maxX < minX || maxY < minY)
    throw new Error('generated head became empty after background removal');

  const subjectW = maxX - minX + 1;
  const subjectH = maxY - minY + 1;
  const side = Math.ceil(Math.max(subjectW, subjectH) * (1 + padding));
  const extraX = side - subjectW;
  const extraY = side - subjectH;
  return sharp(data, { raw: info })
    .extract({ left: minX, top: minY, width: subjectW, height: subjectH })
    .extend({
      left: Math.floor(extraX / 2),
      right: Math.ceil(extraX / 2),
      top: Math.floor(extraY / 2),
      bottom: Math.ceil(extraY / 2),
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
}

/** Generate one identity-preserving head master, then reduce it locally. */
export async function generateHeadSprites(
  photo: Buffer,
  feat: FaceFeatures | null,
  edit: LikenessImageEdit,
  options: LikenessImageGenerationOptions = {},
): Promise<GeneratedHeadSprites> {
  const direction = options.direction ?? 'front';
  const directionInstruction =
    direction === 'side'
      ? 'Strict RIGHT-facing profile view: show exactly one eye, the nose and mouth silhouette, one ear when visible, and the profile placement of facial hair. Do not show a three-quarter or front-facing face.'
      : direction === 'back'
        ? 'Strict view from directly BEHIND the head: show the back silhouette of hair, scalp, ears, and headwear as applicable. Show no eyes, nose, mouth, beard front, or front-facing facial features.'
        : 'Strict FRONT-facing view with a symmetrical, clearly readable face. Facial hair must preserve upper-lip, chin, and jaw coverage separately.';
  const accessoryInstruction = feat
    ? feat.glasses
      ? direction === 'side'
        ? 'Preserve the reference glasses as exactly one visible lens and its temple arm.'
        : direction === 'back'
          ? 'Preserve only the reference glasses arms that are actually visible from behind.'
          : 'Preserve the reference glasses shape around two separate visible eyes.'
      : 'The person is not wearing eyewear. Do not add glasses, sunglasses, goggles, lenses, frames, or temple arms.'
    : 'Preserve accessories exactly as visibly shown in the reference photo. Add no accessory that is absent.';
  const prompt = [
    `Redraw the exact person in the reference photo as one isolated ${direction}-view pixel-art HEAD sprite.`,
    directionInstruction,
    accessoryInstruction,
    `Preserve their recognizable visible identity, not a generic character: ${describeVisibleTraits(feat)}, their actual skin and hair colors, head proportions, headwear, and direction-appropriate identity cues.`,
    'Never invent hair hidden by headwear.',
    'HEAD ONLY from the top of hair/scalp/headwear through the bottom of the head, including ears. Absolutely no neck, shoulders, torso, collar, or clothing.',
    'Center the head and fill about 82 percent of the square without clipping.',
    'Polished SNES-era native 32x32 sprite art enlarged cleanly: deliberate square pixel clusters, crisp hard edges, limited flat colors, and a readable direction-specific silhouette.',
    'No antialiasing, blur, dithering, gradients, photorealism, text, watermark, or extra objects.',
    'The background must be perfectly flat solid #00ff00 with no shadow, glow, texture, or color variation. Do not use #00ff00 in the head.',
  ].join(' ');
  const generated = await requestImageEdit(photo, prompt, edit, options);
  const master = await extractGeneratedHead(generated.image);
  const heads = Object.fromEntries(
    await Promise.all(
      GENERATED_HEAD_SIZES.map(
        async (size) =>
          [
            size,
            await sharp(master)
              .resize(size, size, { fit: 'fill', kernel: 'nearest' })
              .png({ palette: true, colours: 16, dither: 0 })
              .toBuffer(),
          ] as const,
      ),
    ),
  ) as unknown as Record<GeneratedHeadSize, Buffer>;
  return { master, heads };
}
