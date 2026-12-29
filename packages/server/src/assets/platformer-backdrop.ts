import sharp from 'sharp';
import type { GeneratedGameAssetRole } from '@sparkade/shared';

export const GENERATED_PLATFORMER_BACKDROPS = ['level1', 'level2', 'level3', 'boss'] as const;
export type GeneratedPlatformerBackdrop = (typeof GENERATED_PLATFORMER_BACKDROPS)[number];

export const PLATFORMER_BACKDROP_ASSET_ROLES = {
  level1: 'platformerBackdropLevel1',
  level2: 'platformerBackdropLevel2',
  level3: 'platformerBackdropLevel3',
  boss: 'platformerBackdropBoss',
} as const satisfies Record<GeneratedPlatformerBackdrop, GeneratedGameAssetRole>;

export const PLATFORMER_BACKDROP_WIDTH = 1536;
export const PLATFORMER_BACKDROP_HEIGHT = 600;
export const PLATFORMER_BACKDROP_ASPECT_HINT = '2048x1024';
export const PLATFORMER_BACKDROP_PROMPT_VERSION = 'platformer-backdrop-v2';

/** A painted plate (platformer2's `backdrops: painted`): one 4:1 panorama,
 * stored at about the density the painted ground is drawn at (36 pixels a tile
 * shown at 64, so a 600-pixel screen is 340 pixels of painting). The game
 * stretches it to the screen's height, which makes it 2.3 screens wide, and
 * travels its whole width over a level. */
export const PLATFORMER_PAINTED_BACKDROP_WIDTH = 1360;
export const PLATFORMER_PAINTED_BACKDROP_HEIGHT = 340;
export const PLATFORMER_PAINTED_BACKDROP_ASPECT_HINT = '4096x1024';
export const PLATFORMER_PAINTED_BACKDROP_PROMPT_VERSION = 'platformer-backdrop-painted-v1';

export interface PlatformerBackdropPromptOptions {
  gameTitle: string;
  tagline: string;
  role: GeneratedPlatformerBackdrop;
  sceneName: string;
  sceneBeat: string;
  backdrop: string;
  colors: string;
  /** The painted plate only: ask outright for a light lower half (the image
   * model's profile, `art.spelledOut`). */
  spelledOut?: boolean;
}

function clean(value: string, max = 500): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function buildPlatformerBackdropPrompt(options: PlatformerBackdropPromptOptions): string {
  const finale = options.role === 'boss';
  return [
    'Create an extra-wide panoramic BACKGROUND PLATE for side-scrolling platform gameplay. This must be a completely empty environment with no foreground subject.',
    "Use the attached key art only as a visual reference for the environment's era, architecture, materials, atmosphere, palette, and crisp pixel-art technique. Ignore every hero, villain, creature, vehicle, face, silhouette, or other subject in the reference. Never copy, repeat, enlarge, memorialize, or allude to one of those subjects in the scenery.",
    `Game: ${clean(options.gameTitle, 80)} — ${clean(options.tagline, 120)}.`,
    finale
      ? 'Final-stage arena environment. Build the climax entirely from dramatic weather, lighting, architecture, terrain, scale, and atmospheric effects. Do not depict or visually reference the opponent.'
      : `Level ${options.role.slice(-1)} backdrop: ${clean(options.sceneName, 100)}. Scene direction: ${clean(options.sceneBeat, 360)}.`,
    `Authored environment family: ${clean(options.backdrop, 80)}. Color direction: ${clean(options.colors, 300)}.`,
    'Match the key art world while making this location visually distinct from the other stages.',
    'Compose a continuous very-wide landscape with rich DISTANT scenery and clear depth: sky or ceiling, far landmarks, a middle-distance skyline or ridgeline, atmospheric details, and occasional background objects. Keep all important landmarks away from the extreme left and right crop edges.',
    finale
      ? 'Leave the actual combat plane empty. No central subject or character-shaped landmark: no giant figure, eye, face, head, body, statue, monument, mural, portrait, hologram, shadow, constellation, cloud formation, plant, machine, or architecture resembling a living being or the opponent.'
      : 'Express this level beat through the environment alone; create a strong sense of travel and discovery without depicting the story characters.',
    'GAMEPLAY READABILITY IS MANDATORY: keep the lower third simpler, darker, and lower contrast than the upper scenery so bright collision tiles, the player, enemies, pickups, projectiles, and HUD remain immediately readable. Do not paint a playable floor, foreground platform, ledge, bridge, wall, hazard, doorway, or collision geometry near the camera.',
    'Polished high-density 16-bit SNES-era pixel art with crisp square pixel clusters, hard edges, limited flat color ramps, deliberate dithering, and no photorealism, blur, smooth vector shapes, or 3D rendering.',
    'Environment only. No player hero, face, character, person, creature, enemy, boss, vehicle, detached item, gameplay sprite, shadow-casting foreground subject, text, letters, numbers, title, logo, caption, UI, watermark, signature, frame, border, or checkerboard.',
    'Fill the entire canvas with opaque scenery. This is one panoramic background image, not a sprite sheet, collage, concept-art page, or multi-panel layout.',
  ].join(' ');
}

const PAINTED_BACKDROP_STYLE =
  'A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork and smooth shading. This is NOT pixel art: no visible square pixels, no blocky clusters, no dithering, no retro game look; no photorealism or 3D rendering.';

/** For a model that makes "quiet haze" dark at night, where a dark-clothed hero
 * is lost in front of it. */
const LIGHT_LOWER_HALF =
  "The characters are dark-outlined and stand in front of the lower half of this picture, so that half must be LIGHT, at night and indoors as well: from the middle of the picture down, the scenery dissolves into a pale glowing mist, lit by the place's own light and clearly brighter than the sky above it, with nothing dark and nothing important in it.";

/** The painted plate's prompt: the far scenery of the place only, hazier with
 * distance and fading out where the ground will cover it, so the painted
 * ground and the characters in front stand out without the game darkening
 * the picture. (Trials 2026-12-13: the stored prompt with only its style
 * sentence swapped paints near plants and walls that read as ground, and
 * without the key art the picture loses the game's world.) */
export function buildPaintedPlatformerBackdropPrompt(
  options: PlatformerBackdropPromptOptions,
): string {
  const finale = options.role === 'boss';
  return [
    'Paint a very wide panoramic BACKGROUND PLATE for a side-scrolling platform game: the far scenery of one place, seen from the side, with nobody in it.',
    `Use the attached key art only as a reference for the world: its era, architecture, materials, mood and colours. ${options.spelledOut ? 'Take nothing else from it.' : 'Do NOT copy its drawing technique; it is pixel art and this picture is not.'} Ignore every hero, villain, creature, vehicle, face or other subject in it, and never repeat or allude to one of them in the scenery.`,
    `Game: ${clean(options.gameTitle, 80)} — ${clean(options.tagline, 120)}.`,
    finale
      ? 'This is the final arena: build the climax from dramatic weather, light, architecture and scale alone. Do not show or hint at the opponent: no giant figure, eye, face, statue, mural, shadow or shape resembling a living being.'
      : `Level ${options.role.slice(-1)}: ${clean(options.sceneName, 100)}. Scene direction: ${clean(options.sceneBeat, 360)}. Show this through the place alone, not through characters.`,
    `Kind of place: ${clean(options.backdrop, 80)}. Colour direction: ${clean(options.colors, 300)}.`,
    "The game's ground, platforms, hero and enemies are painted separately and drawn IN FRONT of this picture, so paint only what is FAR AWAY. Top to bottom: sky (or ceiling) with weather and light; far landmarks; a middle-distance band of scenery. Nothing near the camera: no close plants, rocks, fences, floor, ledge, platform or anything a player could stand on.",
    'Use strong atmospheric perspective: the farther a thing is, the paler, hazier and softer it is. Keep the whole picture softer, lower in contrast and less saturated than a foreground painting would be, with no hard dark outlines, so the sharp colourful ground and characters in front stand out against it at a glance.',
    `${options.spelledOut ? LIGHT_LOWER_HALF : 'The bottom third is mostly hidden behind the ground: let the scenery fade there into simple quiet haze with nothing important in it.'} The picture scrolls sideways as the player travels: spread the landmarks along its whole width, and keep them away from the far left and right edges.`,
    PAINTED_BACKDROP_STYLE,
    'Scenery only. No hero, person, creature, enemy, vehicle, item, text, letters, numbers, logo, UI, watermark, signature, frame or border.',
    'One continuous picture filling the whole canvas edge to edge. Not a sprite sheet, collage or set of panels.',
  ].join(' ');
}

/** A painted plate as the game stores it: the picture's middle band at the
 * plate's 4:1 shape (the whole picture when the model kept to the shape asked
 * for), in full colour. A painting does not survive the 128-colour palette
 * the pixel-art plates are saved with. */
export async function normalizePaintedPlatformerBackdrop(image: Buffer): Promise<Buffer> {
  const decoded = sharp(image).rotate();
  const metadata = await decoded.metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('generated platformer backdrop is not a decodable image');
  }
  if (metadata.width / metadata.height < 1.2) {
    throw new Error(
      `generated platformer backdrop is not landscape (${metadata.width}x${metadata.height})`,
    );
  }

  return decoded
    .resize(PLATFORMER_PAINTED_BACKDROP_WIDTH, PLATFORMER_PAINTED_BACKDROP_HEIGHT, {
      fit: 'cover',
      position: 'centre',
      kernel: sharp.kernel.lanczos3,
    })
    .flatten({ background: '#10131f' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

/** Normalize Muse's free-form landscape output into the fixed panoramic plate
 * consumed by the renderer. The extra horizontal room lets the camera pan
 * gently without tiling or revealing a seam. */
export async function normalizePlatformerBackdrop(image: Buffer): Promise<Buffer> {
  const decoded = sharp(image).rotate();
  const metadata = await decoded.metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('generated platformer backdrop is not a decodable image');
  }
  if (metadata.width / metadata.height < 1.2) {
    throw new Error(
      `generated platformer backdrop is not landscape (${metadata.width}x${metadata.height})`,
    );
  }

  return decoded
    .resize(PLATFORMER_BACKDROP_WIDTH, PLATFORMER_BACKDROP_HEIGHT, {
      fit: 'cover',
      position: 'centre',
      kernel: sharp.kernel.lanczos3,
    })
    .flatten({ background: '#10131f' })
    .png({ compressionLevel: 9, adaptiveFiltering: true, palette: true, colors: 128, dither: 0 })
    .toBuffer();
}
