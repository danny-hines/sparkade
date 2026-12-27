# Adventure mannequins

The moves of an adventure2 game's figures. A plain mannequin was drawn for each kind of figure (the
hero, a foe, the guardian), its moves were filmed with a video model, and the best moments of each
clip were picked by hand (2026-12-26 and 27). A painter paints every new game's own figures over
them (`packages/server/src/pipeline/adventure2-paint.ts`), so all games move alike and look
different.

One picture a board, on flat green:

| Board                     | Frames, in reading order                                                     |
| ------------------------- | ---------------------------------------------------------------------------- |
| `hero-sheet`, `foe-sheet` | Standing: from the front, from its right side, from behind                   |
| `guardian-sheet`          | Standing, and bent over its fists                                            |
| `hero-run-<way>`          | One run cycle of two steps (8)                                               |
| `hero-act-<way>`          | At ease, one wide cut (6), knocked back                                      |
| `hero-hook-<way>`         | Throwing a line with the left hand (4), heaving (2), flying after it (2)     |
| `foe-<way>`               | One walk cycle (8), standing, drawn back, throwing the fist, the fist landed |
| `guardian-walk`           | One walk cycle (8)                                                           |
| `guardian-slam`           | Arms out, spread, up, high, coming down; sunk, breathing in, pulling free    |
| `guardian-charge`         | Running at someone: toward the viewer (4), to its right (4), away (4)        |

`<way>` is where the figure faces: `down` (the viewer), `right` or `up` (away). The game mirrors
`right` for left. The hook's boards and the charge are only painted for games of the hook.

Colours say what is what: the head is magenta with a cyan face, the figure's own left side is a
little darker gray, and the hero holds a rod, yellow where it is gripped and orange beyond. The rod
has no head: the server draws the head of the game's own weapon on it.

`boards.json` measures every frame in its board's pixels, from the frame's upper left corner:
`ground` is the point on the ground under the figure, `per` how many pixels one world unit is
(across and down), and `rod` its far `tip`, with `along` (from the tip toward the hand) and `edge`
(where a cutting edge points), each as long as a weapon's head is large. `hand`, on the hook's
boards, is where the line leaves the left hand.
