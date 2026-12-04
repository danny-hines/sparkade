// Prompts for the character pipelines. With a photo and no description the
// text is exactly what scripts/character-lab.mts has always sent, so stored
// lab results stay valid.
import type { HeadReference } from './types';

export const STYLE =
  'clean 2D game sprite, flat cel shading with two or three tones per colour, a bold dark outline';
export const FACING =
  'The character faces the right side of the image in every frame, so every face looks toward the right, also when a fist is raised in front of it; only a body that is turned toward the camera has its face turned toward the camera too.';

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

export function headEditPrompt(count: number, withReference: boolean, head: HeadReference): string {
  const w = words(head);
  return [
    `This image is a sprite sheet for a 2D video game. ${w.intro}${withReference ? ` BELOW THE ${w.upper} is the same person already drawn as this character, in the art style of the game.` : ''} The rest shows ${count} frames of one animated character on a flat green background. In every frame the character's head is a plain magenta ball: a placeholder.`,
    `Replace each magenta ball with the head of ${w.who}, drawn in the same art style as the body: ${STYLE}. Keep their likeness: hair colour, hairstyle and hair length, skin tone, facial hair, face shape and apparent age.${withReference ? ` Every head matches the drawn reference below the ${w.lower} exactly: the same hair colour, hairstyle, skin tone and face.` : ''} Each head is the same size as the ball it replaces and joins the neck naturally. ${FACING} Long hair falls naturally over the shoulders and back. The head and hair look the same in every frame: same face, same hairstyle, same size, nothing added.`,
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
    `Redraw the character in every frame as this hero: ${character}. Replace the magenta ball with the head of ${w.who}, keeping their likeness: hair colour, hairstyle and hair length, skin tone, facial hair, face shape and apparent age. Replace the whole placeholder body, hands, feet, the darker far arm and the darker far leg included, with the hero in their outfit: both arms are dressed alike and both legs are dressed alike, and none of the placeholder's own surface is left in any frame.${withReference ? ` Every frame shows exactly the hero drawn below the ${w.lower}: the same head, the same outfit, the same colours and the same accessories, with nothing added and nothing left off.` : ''} The hero looks identical in every frame: same outfit, same colours, same accessories, same head, same proportions. Nothing is added or removed between frames, and nothing new appears: no effects, flames, trails or props.`,
    `Each frame keeps exactly its pose: every limb, hand and foot stays where it is, at the same angle and the same size. Do not move, resize, rotate or re-pose any figure, and keep each figure in the same place in the image. Each head is the same size as the ball it replaces. ${FACING}`,
    `Art style: ${STYLE}. The background stays the same flat pure green. No magenta remains. The ${w.lower} stays where it is. No text.`,
  ].join('\n\n');
}
