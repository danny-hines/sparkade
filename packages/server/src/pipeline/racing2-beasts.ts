// The animals of a race on their backs, in words: for the text model that says
// what each becomes in this game (racing2-world.ts) and for the painter
// (`beastPrompt`). What the guides show was modelled once; what is painted on
// one can be any animal of that shape. The wording was worked out on two
// paintings of each of the ten (2026-12-29); what each odd sentence is there for
// is said beside it.
import { RACING2_BEASTS, type Racing2Beast, type Racing2Creatures } from '@sparkade/shared';

export interface BeastTemplate {
  /** What one of this shape is called when its own name is missing. */
  called: string;
  /** What the model is, without colours. */
  is: string;
  /** Animals that can be painted on it. */
  suits: string;
  /** How it was painted when it was worked out: an example of how much to say,
   * and what is painted when a game's own words are missing. */
  like: string;
  /** What changes from view to view. */
  moves: string;
  /** What the first paintings of it got wrong, said outright. */
  mind?: string;
  /** A picture for every angle: on one sheet with turned ones, those seen from
   * straight behind came back turned as well, however it was asked for. */
  byAngle?: true;
  /** How to know it in a design's own words. */
  named: RegExp;
}

export const BEASTS: Record<Racing2Beast, BeastTemplate> = {
  horse: {
    called: 'horse',
    is: 'a galloping horse: a strong round rump, a long full tail, four long slim legs, an arched neck with a mane, two upright ears',
    suits: 'horses, ponies, unicorns, zebras, donkeys, camels, deer, giant dogs, wolves, big cats',
    like: 'a bay racehorse: a glossy reddish-brown coat over real muscle, black lower legs ending in dark hooves, a long flowing near-black tail, a dark mane, pricked ears, under a gold saddle cloth with teal piping',
    moves:
      "The legs gallop: each leg, knee and foot is exactly where the template has it, long, short or folded, and the tail streams exactly the way the template's tail does.",
    named:
      /\b(horses?|pon(y|ies)|stallions?|mares?|mustangs?|unicorns?|zebras?|donkeys?|mules?|camels?|llamas?|alpacas?|giraffes?|deer|reindeer|stags?|moose|elks?|goats?|sheep|cows?|bulls?|bison|dogs?|corgis?|wol(f|ves)|fox(es)?|cats?|lions?|tigers?|leopards?|cheetahs?|panthers?|jaguars?)\b/i,
  },
  ostrich: {
    called: 'ostrich',
    is: 'a big running bird: a round feathered body with a wide fan of tail plumes, a short wing folded at each side, a long bare neck with a small head, two long bare legs with big knees and long toes',
    suits:
      'ostriches, emus, giant chickens and roosters, geese, flamingos and other birds that run',
    like: 'a racing ostrich: a round body of deep, soft, glossy black feathers with a wide fan of loose white plumes at the tail, a long bare pinkish neck, a small nearly bald head, long strong bare pinkish legs with big knees and two-toed feet, under a small saddle cloth in teal',
    moves:
      'The two long legs run: each leg, knee and foot is exactly where the template has it, long, short or folded, and the wings are held as in the template.',
    byAngle: true,
    named:
      /\b(ostrich(es)?|emus?|chickens?|hens?|roosters?|ducks?|geese|goose|penguins?|flamingos?|turkeys?|birds?)\b/i,
  },
  hamster: {
    called: 'giant hamster',
    is: 'a giant round furry animal: one ball of fur with two small round ears, a stub of a tail and four short little feet',
    suits: 'hamsters, guinea pigs, mice, hedgehogs, rabbits, bears, pigs, frogs, elephants',
    like: 'a giant hamster: a round body of thick, fluffy golden-orange fur with real tufts and a cream belly, small round pink ears, a tiny pink stub of a tail, little pink feet with toes, under a teal saddle cloth',
    moves:
      'The little feet scurry: each foot is exactly where the template has it, and the whole round body bobs and tilts as in the template.',
    mind: "In the top row both ears show, one at the left and one at the right of the rider, the little tail is exactly in the middle, and no side of the body, face or whiskers can be seen. The animal's back is one smooth round ball: there is no line, seam, crease or cleft down the middle of it.",
    named:
      /\b(hamsters?|guinea pigs?|mouse|mice|rats?|squirrels?|hedgehogs?|raccoons?|rabbits?|bunn(y|ies)|hares?|bears?|pigs?|boars?|elephants?|mammoths?|rhinos?|hippos?|frogs?|toads?)\b/i,
  },
  beetle: {
    called: 'giant beetle',
    is: 'a giant beetle: a high, domed, smooth wing case with one seam down the middle, a small head with two feelers, six jointed legs',
    suits: 'beetles, ladybirds, ants, spiders, crabs, snails, giant tortoises',
    like: 'a giant ladybird beetle: a high, domed, glossy bright red wing case with round black spots and a dark seam down the middle, a black head with two feelers, six strong jointed shiny black legs, under a small cream saddle cloth',
    moves: 'The six legs scuttle: each leg and joint is exactly where the template has it.',
    named:
      /\b(beetles?|ladybugs?|ladybirds?|ants?|spiders?|scorpions?|insects?|bugs?|grasshoppers?|caterpillars?|snails?|tortoises?|crabs?|bees?)\b/i,
  },
  dino: {
    called: 'two-legged dinosaur',
    is: 'a two-legged reptile as big as a horse: a long heavy tail pointing back at us that swings as it runs, two strong hind legs with clawed feet, two small arms, a raised neck and a big head, a row of plates down the spine and tail',
    suits: 'raptors and other dinosaurs, dragons without wings, giant lizards, kangaroos',
    like: 'a two-legged raptor-like dinosaur: terracotta-orange pebbled scaly hide with dark plum stripes across the back and tail, a row of dark plates down the spine and tail, a cream underside, a long heavy tail, two strong hind legs with three-toed clawed feet, small arms, under a small sand-coloured saddle cloth',
    moves:
      'The two legs run: each leg, knee and clawed foot is exactly where the template has it, and the long tail swings exactly as in the template.',
    mind: 'Watch the tail, which swings from side to side as it runs. In the top row, column 1: the tip points straight at us; columns 2, 3 and 4: it swings to the RIGHT; column 5: straight at us; columns 6, 7 and 8: it swings to the LEFT; column 9: it hangs down the middle; column 10: it sticks up; column 11: straight at us. The saddle cloth is a small flat blanket on top of the back, under the rider only: the hindquarters, hips and thighs are bare hide, with no cloth, strap or band on them.',
    named:
      /\b(dinosaurs?|dinos?|(veloci)?raptors?|t[- ]?rex(es)?|tyrannosaur(us|s)?|triceratops|dragons?|lizards?|geckos?|crocodiles?|alligators?|kangaroos?)\b/i,
  },
  dolphin: {
    called: 'dolphin',
    is: 'a big, sleek swimmer: smooth all over, a curved fin on its back behind the rider, two side flippers, a broad flat tail fluke that beats up and down',
    suits: 'dolphins, porpoises, orcas, seals and sea lions',
    like: 'a big bottlenose dolphin: smooth wet steel-blue skin with soft light reflections, a slightly darker back and a pale belly, a curved fin on its back, two side flippers, a broad horizontal tail fluke, with a teal and gold strap round its body',
    moves:
      'The tail beats up and down: the tail and its fluke are exactly where the template has them, wide, flat, edge-on, raised or lowered.',
    named: /\b(dolphins?|porpoises?|orcas?|killer whales?|seals?|sea lions?|walrus(es)?)\b/i,
  },
  shark: {
    called: 'shark',
    is: 'a big, lean fish: a tall three-cornered fin on its back behind the rider, long pointed side fins, a tall upright tail fin that sweeps from side to side',
    suits: 'sharks, swordfish, giant goldfish and other fish',
    like: 'a big, friendly-looking shark: rough matt slate-grey skin with a pale underside and a few old scars, a tall three-cornered back fin, long pointed side fins, a tall upright tail fin, with a red strap round its body',
    moves:
      'The tail sweeps from side to side: the body, the tail and its upright fin are exactly where the template has them.',
    named: /\b(sharks?|swordfish|gold ?fish|fish(es)?|tunas?|salmons?|piranhas?)\b/i,
  },
  whale: {
    called: 'whale',
    is: 'a broad, round, mighty swimmer: a wide smooth back, a tiny fin far back, two long side flippers, a huge broad flat tail fluke that beats slowly up and down',
    suits: 'whales, narwhals, manatees',
    like: 'a small, round, mighty whale: a broad deep-blue back with a soft sheen, a few pale barnacle marks, a pale grooved belly, a tiny fin far back, two long side flippers, a huge broad tail fluke with a pale edge, with a brass-coloured strap round its body',
    moves:
      'The tail beats slowly up and down: the tail and its fluke are exactly where the template has them, wide, flat, edge-on, raised or lowered.',
    named: /\b(whales?|narwhals?|manatees?)\b/i,
  },
  turtle: {
    called: 'giant sea turtle',
    is: 'a giant sea turtle: a broad, low, domed shell with large plates, two long front flippers like wings, two short rear flippers, a small tail',
    suits: 'sea turtles, manta rays, giant crabs and lobsters',
    like: 'a giant sea turtle: a broad, low, domed amber-brown shell with large patterned plates and a golden rim, green leathery skin with fine darker scales, two long front flippers and two short rear flippers, a small tail, under a teal saddle cloth',
    moves:
      'The flippers row: each flipper is exactly where the template has it, raised, lowered or spread.',
    named: /\b((sea ?)?turtles?|(manta|sting) ?rays?|lobsters?|crabs?)\b/i,
  },
  serpent: {
    called: 'sea serpent',
    is: 'a long winding swimmer: a tall upright neck with a dragon-like head and a fan of frills, a row of fins down its back and tail, two side fins, a long winding tail with a fin at its tip',
    suits: 'sea serpents, water dragons, eels, lake monsters, giant sea horses, krakens',
    like: 'a graceful sea serpent, half dragon: smooth deep-blue scales, a golden underside, a row of dark blue fins down its back and tail, a long upright neck, a dragon-like head crowned with a fan of dark blue frill spines, two side fins, a long winding tail with a fin at its tip, with a gold strap round its body',
    moves:
      'The long body winds: the neck, the body, the tail and its fin are exactly where the template has them.',
    mind: "The rider sits on it in ALL views, in columns 9, 10 and 11 too, astride just behind the long neck. The rider is small beside the animal, exactly as small as in the template: the neck rises far above the rider's head, and the animal's head is above and in front of the rider, never beside. Keep every animal exactly as small as in the template, with wide empty background on every side.",
    named:
      /\b(serpents?|dragons?|eels?|monsters?|sea ?horses?|octopus(es)?|squids?|krakens?|snakes?)\b/i,
  },
};

export const beastsOf = (ride: Racing2Creatures): readonly Racing2Beast[] => RACING2_BEASTS[ride];

/** The shape the words are about, or the one at `n` in turn. */
export function beastFor(ride: Racing2Creatures, words: string | undefined, n = 0): Racing2Beast {
  const all = beastsOf(ride);
  return all.find((beast) => BEASTS[beast].named.test(words ?? '')) ?? all[n % all.length]!;
}

/** What an animal is called: its description starts with that and a colon. */
export function nameOf({ vehicle, beast }: { vehicle: string; beast?: Racing2Beast }): string {
  const name = /^(?:(?:an?|the|one) )?([^:;,.]{3,48}):/i.exec(vehicle.trim())?.[1];
  return name ?? (beast ? BEASTS[beast].called : 'animal');
}

/** What the two rides on animals are, for the text model. */
export const creaturesSaid = (ride: Racing2Creatures, suits: string, riders: string): string =>
  `"${ride}" (riding an animal that ${ride === 'mount' ? 'runs' : 'swims'}). For ${suits}. Its models are the riders:\n${riders}\nThe shapes its animals have, one for each racer's "beast":\n${beastsOf(
    ride,
  )
    .map((beast) => `- ${beast}: ${BEASTS[beast].is}. For ${BEASTS[beast].suits}`)
    .join('\n')}`;

/** What a world with animals in it must know of them. */
export const ANIMALS_SAID = `ANIMALS: in "mount" and "swimmer" everyone rides an animal as big as a horse, and "beast" is the shape it is painted over. When the race is of one kind of animal, such as a horse race, all five have the same shape and differ in coat, colours and markings; when it is not, give each racer another one. "vehicle" starts with the name of the animal in this game and a colon ("a giant hamster: ..."), and then says what each part of its shape is, with colours and what it is covered in: coat, feathers, shell, hide, mane, tail, ears, legs, fins. It ends with what it wears: a small saddle cloth, or a strap round the body of one that swims, in its rider's colours. Nothing else is on it, and it carries nothing. It is a real, living, healthy animal, or one from a fairy tale, seen from BEHIND: say nothing of its face. In the other ways of moving "beast" is "none".`;

/** Seen straight from behind it must look the same left and right, and it must
 * be fit for children: its rear is all we see. */
const DECENT = "The animal's rear is smooth and decent, as in a children's film.";

export interface BeastAsk {
  ride: Racing2Creatures;
  beast: Racing2Beast;
  /** The animal and its rider as the painter is to see them. */
  vehicle: string;
  person: string;
  player: boolean;
  turns: readonly number[];
  colour: string;
  /** No green, or no pink, in it. */
  notIn: string;
  head: string;
  clay: string;
  style: string;
}

const cap = (words: string) => words[0]!.toUpperCase() + words.slice(1);
const steps = (ride: Racing2Creatures, view: string) =>
  ride === 'swimmer'
    ? `${view}s 1 to 8 are the eight steps of one swimming stroke, in order; ${view} 9 is leaping up out of the sea, nose up, tail hanging low; ${view} 10 is level at the top of the leap; ${view} 11 is diving nose first, tail high in front of the rider`
    : `${view}s 1 to 8 are the eight steps of one running stride, in order; ${view} 9 is a leap, front up; ${view} 10 is a stumble, front down; ${view} 11 is standing still`;
const bare = (ride: Racing2Creatures) =>
  ride === 'swimmer'
    ? 'There is no water anywhere: no spray, foam, drops, bubbles or splash. The whole animal shows, down to its belly and the tip of its tail, as in the template.'
    : 'No ground, dust, grass or shadow under the feet.';

/** All 33 views of a racer on one sheet. */
export function beastPrompt(ask: BeastAsk): string {
  const { ride, beast, vehicle, player, turns } = ask;
  const { moves, mind } = BEASTS[beast];
  const name = nameOf(ask);
  const small = turns[1]! < 10;
  return [
    `@Image1 is an animation sheet for an arcade racing game in which people ride animals: 33 views of one ${name} and its rider, three rows of eleven, on a ${ask.colour} background, as a plain smooth grey model. The camera is always BEHIND the animal and only a little above it, as in the race itself: we look at its ${ride === 'swimmer' ? 'tail' : 'hindquarters'} and at the rider's back, and it ${ride === 'swimmer' ? 'swims' : 'runs'} away from us. In every row, ${steps(ride, 'column')}. The rows: the top row is seen from exactly behind, ${small ? 'the middle row with the animal turned a little to the right, the bottom row turned a little further to the right' : 'the middle row with the animal turned to the right, the bottom row turned twice as far to the right'}.${player ? ' @Image2 shows the person who rides it: front, side and back.' : ''}`,
    `Repaint the animal and rider in every view of @Image1 as finished art. The animal: ${vehicle}. The rider: ${ask.person}. It is exactly the same animal and the same person in all 33 views: the same colours, markings, build, clothes and size, lit the same way.`,
    `This will be played as an animation, so each view must match the template exactly: same camera, same angle, same outline, same size, same place. ${moves} The rider's head, shoulders, back, arms and legs stay where they are and as large as they are. No view is swapped, repeated, evened out or left out, and no part of one reaches into the next. A part that looks short in the template points towards or away from us: keep it just as short.`,
    `Animal and rider always face away from us and look straight ahead, never back at us. In the top row animal and rider are seen from EXACTLY behind, straight and symmetrical, as in the template: its left and right side look alike, neither flank shows, and the rider's left and right leg, arm and shoulder show equally.${ask.head} ${ask.clay} The animal is a living one with real anatomy and its own real coat, feathers, skin, shell or scales. Give the rider a natural adult neck, shoulders and back, in loose clothes with real folds that cover the hips and seat completely in every view, never skin-tight. ${DECENT}`,
    ...(mind ? [mind] : []),
    `${bare(ride)} No scenery, motion lines, text, numbers or logos. No ${ask.notIn} in animal or rider. The background stays the same ${ask.colour} everywhere, right up to the outline and also in every gap between ${ride === 'swimmer' ? 'fins, tail, arms' : 'legs, tail, arms'} and body.`,
    `Art style: ${ask.style}`,
  ].join('\n\n');
}

/** The eleven views of one angle: the first, straight from behind, is painted
 * from the words and the player's sheet, the others in the look of that one. */
export function anglePrompt(ask: BeastAsk, row: number): string {
  const { ride, beast, vehicle, player, turns } = ask;
  const name = nameOf(ask);
  const how =
    turns[row]! < 10
      ? 'turned only a LITTLE to the right (seven degrees): almost from behind'
      : turns[row]! < 20
        ? 'turned a little to the right (fourteen degrees): still mostly from behind'
        : 'turned to the right (twenty-eight degrees), but still seen from behind';
  const laid = `in three rows of four (the last place is empty), on a ${ask.colour} background, as a plain smooth grey model.`;
  const views = cap(steps(ride, 'view'));
  const words = row
    ? [
        `@Image1 is an animation sheet for an arcade racing game: 11 views of one ${name} and the person who rides it, ${laid} In every view the ${name} is ${how}, all 11 at the same angle. ${views}.`,
        `@Image2 shows the same ${name} and the same person as finished art, seen from exactly behind. Take the whole look from it: the person's hair or headwear, skin and clothes, the animal's covering, colours and markings, the linework and the light.`,
        `Repaint all 11 views of @Image1 as finished art in that look, at the template's angle: ${how}. The rider's back is nearly square to us; we see the back of the head, no face. The animal's neck and head show just at the right of the rider's head, seen from behind and looking away from us, exactly where and as small as the template has them. Nothing sticks up above the rider's head that @Image2 does not have. Both hands of the rider are low in front, holding short reins: no raised hand, no fingers.`,
      ]
    : [
        `@Image1 is an animation sheet for an arcade racing game: 11 views of one ${name} and the person who rides it, ${laid} Every single view is seen from EXACTLY BEHIND, dead centre, only a little from above: the ${name} runs straight away from us. ${views}.${player ? ' @Image2 shows the person who rides it: front, side and back.' : ''}`,
        `Repaint all 11 views of @Image1 as finished art. The animal: ${vehicle}. The rider: ${ask.person}. It is exactly the same animal and the same person in all 11 views: the same colours, markings, build, clothes and size, lit the same way.`,
        `In every view animal and rider are a mirror image left and right, as in the template: the tail lies across the middle of the round body, spread as far to the left as to the right; one wing edge shows at each side; the two legs hang side by side under the middle; the rider sits upright in the middle, the back square to us, one leg down each side. The animal's neck and head are straight in front of the rider, so they are completely hidden. Both hands of the rider are low in front, out of sight.${ask.head}`,
      ];
  return [
    ...words,
    `This will be played as an animation: each view matches the template exactly, the same outline, size and place. ${BEASTS[beast].moves} The animal's feet are bare, with no shoes. No view is swapped, repeated, turned or left out. ${ask.clay} Give the rider a natural adult neck, shoulders and back, in loose clothes with real folds that cover the hips and seat completely, never skin-tight. ${DECENT}`,
    `${bare(ride)} No scenery, motion lines, text, numbers or logos. No ${ask.notIn} in animal or rider. The background stays the same ${ask.colour} everywhere, right up to the outline and in every gap between legs and body, and the twelfth place stays empty.`,
    `Art style: ${ask.style}`,
  ].join('\n\n');
}
