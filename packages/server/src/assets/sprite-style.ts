// How a platformer2 game's enemies, pickups, projectiles and boss are drawn:
// `pixel` (today's low-resolution pixel art) or `painted`, to sit with painted
// levels and a painted hero. The style changes the words of the prompt, and
// how the model's picture is stored: a painted sprite is scaled down smoothly,
// in full colour, to PAINTED_SPRITE_SCALE times the pixel-art canvas; a pixel
// one is scaled to its grid without smoothing and held to a small palette.
// The game tells the two apart by the stored picture's size.
export const SPRITE_STYLES = ['pixel', 'painted'] as const;
export type SpriteStyle = (typeof SPRITE_STYLES)[number];

/** A painted sprite's canvas, as a multiple of the pixel-art one. */
export const PAINTED_SPRITE_SCALE = 2;

/** The painted look, in place of the pixel-art sentence. The pixel-art words
 * make a model spend the picture's real pixels on large fake ones (the hero's
 * PAINTED_STYLE has the history). */
export const PAINTED_SPRITE_LOOK =
  'Polished hand-painted 2D game art, like a modern hand-drawn platformer: clean confident shapes, a thin dark outline around the whole silhouette, smooth cel shading with three or four tones per colour, and sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look. No photorealism, 3D rendering, blur, or soft glow beyond the outline.';

/** The painted look of a whole picture (a cover, a story scene, a portrait),
 * for a game whose own art is painted. */
export const PAINTED_PICTURE_LOOK =
  'Polished hand-painted game illustration, like the art of a modern hand-drawn game: clean confident shapes, bold dark outlines, smooth cel shading, rich colour, and sharp fine detail at the full resolution of this picture. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look.';

/** A prompt version (or cache key part) that tells the styles apart. */
export function styledPromptVersion(version: string, style: SpriteStyle): string {
  return style === 'painted' ? `${version}+painted` : version;
}

/** The game the art director is told the sprites are for. */
export function spriteStyleGame(style: SpriteStyle): string {
  return style === 'painted'
    ? 'premium hand-painted platform game'
    : 'premium SNES-style platform game';
}
