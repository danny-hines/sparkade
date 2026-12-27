// Where things are in the gym, in pixels of its painted back wall (`GYM_WALL`),
// which is an arena like those of the painted fight: the floor is its lowest
// part, and the fighters stand on its `feet` row. scripts/gym-art.mts paints
// the wall over a plan drawn from the same numbers.

export const GYM_WALL = { width: 2048, height: 640, floorTop: 499, feet: 572 } as const;

/** The glass of the monitor on the wall: the tournament's fight card. */
export const MONITOR = { x: 744, y: 113, w: 560, h: 169 } as const;
/** The opening of the gate, down to the floor, and the lamp above it. */
export const GATE = { x: 1380, y: 165, w: 290, h: 334, lamp: { x: 1530, y: 125 } } as const;
/** The middles of the pipes in the ceiling the sparring robots come out of. */
export const CHUTES = [200, 580, 1024, 1468, 1850] as const;
export const CHUTE = { w: 190, bottom: 78 } as const;
