// The order in which a platformer2 cloud job takes in its pictures while the
// game is not opened yet (`platformer2.openEarly`, see `answersHeld` in
// durable-pass.ts). A pass works on every picture it is given before the job
// asks for the next ones, and the hero and the key art have others waiting for
// them: every move is drawn after the hero's run, and the foes, the pickups and
// the backdrops after the key art.

/** What level 1 is opened with, then what other pictures are painted after (the
 * boss, after the story's picture of it). */
const TURNS = [
  /^(level$|boss$|keyArt$|portrait$|storyIntro$|story-sheet$|hero-repaint|platformer2-terrain-level-1$|platformerBackdropLevel1$|platformer-(enemy|prop|fixture|item)-)/,
  /^storyBoss$/,
];

export const platformer2Turn = (role: string): number => {
  const at = TURNS.findIndex((which) => which.test(role));
  return at < 0 ? TURNS.length : at;
};
