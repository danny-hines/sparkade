// The looks a V2 fighter can be painted in. A game has one for everything in
// it: its fighters, its arenas and its story cards. A look is only words to the
// painter; how a body is built and how it moves comes from the mannequin, so a
// look with other proportions (big-headed chibi fighters) would need a
// mannequin of its own.
//
// `offered` looks are dealt to games. One that nobody has seen painted yet is
// kept out until it has been.
import { PAINTED_STYLE } from '../assets/character-pipelines/prompts';

interface Look {
  /** For the text model that chooses among them. */
  suits: string;
  /** How a fighter is painted, on the model sheet and in every frame. */
  figure: string;
  /** The same for a whole picture with a place in it. */
  scene: string;
  /** For a picture painted over the game's own figures: what is plain to see in
   * them, and what a painter makes of it if not told. Without it, `figure`. */
  match?: string;
  offered: boolean;
}

const NOT =
  'This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look';

export const FIGHTER2_LOOKS = {
  painted: {
    suits: 'a hand-painted adventure with a touch of anime: fits nearly everything',
    figure: PAINTED_STYLE,
    scene: `${PAINTED_STYLE.split(',')[0]!.replace('character illustration', 'illustration')}: clean confident linework, smooth cel shading with three or four tones per colour, rich colour and clear shapes. ${NOT}; no photorealism or 3D rendering`,
    match:
      "an even, confident dark outline around every shape, smooth cel shading with three or four tones per colour, rich solid colours, realistic proportions and faces. NOT anime or manga, NOT a children's cartoon, NOT pixel art, NOT a photograph, NOT 3D",
    offered: true,
  },
  anime: {
    suits: 'high drama, rivals, tournaments, supernatural powers',
    figure: `a frame of a modern, high-budget anime film: thin, precise dark linework that varies in weight, large flat areas of clear bright colour with exactly one crisp-edged shadow tone and small sharp white highlights, glossy hair drawn in solid pointed locks, expressive eyes, everyone still of adult proportions, sharp detail at the full resolution of this picture. ${NOT}; no photorealism, soft airbrush shading or 3D rendering`,
    scene: `a background painting of a modern, high-budget anime film: luminous gouache-like colour, crisp architecture, glowing light and dramatic sky. ${NOT}; no photograph, no 3D rendering`,
    offered: false,
  },
  cel: {
    suits: 'streets, crime, comic-book heroes, bold modern stories',
    figure: `a bold inked comic-book figure with hard cel shading: thick black outlines, heavy solid black shadows, two flat tones per colour with razor-sharp edges, a few strokes of hatching, strong saturated colours, sharp detail at the full resolution of this picture. ${NOT}; no gradients, no photorealism, no soft 3D rendering`,
    scene: `a bold inked comic-book panel without its frame: thick black outlines, solid black shadows, flat strong colours with razor-sharp edges. ${NOT}; no gradients, no photograph, no printed dots`,
    offered: false,
  },
  realistic: {
    suits: 'grounded, serious or historical stories, martial arts drama',
    figure: `a realistic oil painting of a person for the cover of a fighting game: true human anatomy and proportions, natural skin, believable weight and folds of real cloth and leather, soft directional light from the upper left, controlled brushwork, no outlines, and clear shapes that still read at a small size, sharp detail at the full resolution of this picture. It is plainly a painting and not a photograph. ${NOT}; no cartoon features`,
    scene: `a realistic oil painting with true perspective, natural light, real materials and air between near and far. It is plainly a painting and not a photograph. ${NOT}; no outlines`,
    offered: false,
  },
  cartoon: {
    suits: 'comedy, silly premises, food, animals, family fun',
    figure: `a lively modern television cartoon figure: simple bold rounded shapes, one even, thick, dark coloured outline, bright flat colours with a single soft shadow tone, big readable expressions, simplified hands and folds, adult proportions kept, sharp detail at the full resolution of this picture. ${NOT}; no photorealism, texture or 3D rendering`,
    scene: `a background of a lively modern television cartoon: simple bold rounded shapes, playful slightly crooked buildings, bright flat colours with soft shadows and little detail. ${NOT}; no photograph, no 3D rendering`,
    offered: false,
  },
} as const satisfies Record<string, Look>;
export type Fighter2Look = keyof typeof FIGHTER2_LOOKS;
export const FIGHTER2_LOOK_NAMES = Object.keys(FIGHTER2_LOOKS) as Fighter2Look[];

/** The looks a game may choose from: at most three, others for every game, so
 * that a text model with a favourite still makes games that differ. */
export function looksFor(
  seed: number,
  looks: readonly Fighter2Look[] = FIGHTER2_LOOK_NAMES.filter((id) => FIGHTER2_LOOKS[id].offered),
): Fighter2Look[] {
  const from = seed % looks.length;
  return [...looks.slice(from), ...looks.slice(0, from)].slice(0, 3);
}
