// Where everything in the hangar is, in world units (the screen is 512 by 300).
// The room's art is painted over guides drawn from these numbers
// (scripts/hangar-art.mts), so a painting and the code agree on them.

/** The two monitors' glass: the left one to fly on, the right one for news. */
export const SIM = { x: 14, y: 124, w: 134, h: 138, r: 7 } as const;
export const NEWS = { x: 364, y: 124, w: 134, h: 138, r: 7 } as const;
/** The desk they stand on, in front of everything. */
export const DESK_Y = 270;
/** The big button on the desk, which lights up when the ship can leave. */
export const LAUNCH = { x: 256, y: 282, r: 10 } as const;

/** The ship stands on its pad, nose up, inside this box. */
export const BAY = { x: 256.5, foot: 236, w: 146, h: 198 } as const;
export const PAD = { x: 256.5, y: 240, w: 150, h: 20 } as const;
/** The hangar doors behind it, as they were painted. */
export const DOORS = { x: 196, y: 11, w: 121, h: 210 } as const;

/** The masts the robot arms ride up and down on; `side` is where the ship is. */
export const MASTS = [
  { x: 169, side: 1 },
  { x: 343, side: -1 },
] as const;
export const MAST = { w: 14, top: 0, bottom: 240 } as const;
/** How far up and down an arm's carriage may go. */
export const RIDE = { top: 40, bottom: 206 } as const;

/** The arm's parts, joint to joint. */
export const ARM = { upper: 42, fore: 36, torch: 13 } as const;

/** How tall a ship stands on the practice monitor. */
export const SIM_SHIP_H = 24;
