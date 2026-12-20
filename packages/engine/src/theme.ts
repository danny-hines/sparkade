// Per-game UI theme. The substrate chrome (HUD, story cards, pause menu, boss
// bar, score/leaderboard screens) used to be one fixed navy/gold look. These
// roles are derived from the game's own 16-color palette so each game's shell
// feels like *that* game. Roles map to palette slots; the palette-legibility
// system guarantees these slots stay readable against one another, so
// re-tinting the chrome is safe.
import type { UiScheme } from './ui-kit';

export interface UiTheme {
  heading: string; // titles, score, keys — palette gold (13)
  text: string; // primary text — near-white (15)
  dim: string; // secondary text — light (14)
  accent: string; // (A) prompts, portrait frame, active bars — bg-light (4)
  cursor: string; // selection caret — warm (12)
  danger: string; // boss-bar fill, game-over accent — hazard (11)
  bossName: string; // boss name — enemy secondary (9)
  barBg: string; // bar/track backgrounds — outline (1)
  barMid: string; // inactive bar fill — bg-mid (3)
  panelBg: string; // overlay panel fill — darkened bg-dark (2)
  panelBorder: string; // overlay panel border — bg-light (4)
  screenBg: string; // full-screen clears (tally/leaderboard) — darkened bg-dark
  panelHi: string; // a panel's lit edge (bevelled frames)
  panelLo: string; // a panel's shaded edge
  screenAlt: string; // the second tone of a backdrop pattern
  hudBand: string; // the arcade header's band over the playfield
  screenText: string; // small text on the screen itself, outside any panel
}

type Rgb = [number, number, number];

function rgb(color: string): Rgb {
  const hex = /^#([0-9a-f]{6})/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const parts = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(color);
  return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : [128, 128, 128];
}

function hex(c: Rgb): string {
  return `#${c
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** `a` moved toward `b` by `t` (0 = a, 1 = b). */
function blend(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

function darken(color: string, f: number): string {
  const c = rgb(color);
  return `rgb(${Math.round(c[0] * f)},${Math.round(c[1] * f)},${Math.round(c[2] * f)})`;
}

function luminance(color: string): number {
  const [r, g, b] = rgb(color).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `fg`, pushed toward white or black until it reads on `bg` at `min`. */
function readable(fg: string, bg: string, min: number): string {
  if (contrastRatio(fg, bg) >= min) return fg;
  const toward =
    contrastRatio('#ffffff', bg) >= contrastRatio('#000000', bg) ? '#ffffff' : '#000000';
  for (let t = 0.15; t < 1; t += 0.15) {
    const next = blend(fg, toward, t);
    if (contrastRatio(next, bg) >= min) return next;
  }
  return toward;
}

/** `bg`, darkened until white text reads on it comfortably. A palette whose
 * "dark" colours are pale still gives a dark panel. */
function deep(bg: string): string {
  let color = hex(rgb(bg));
  for (let i = 0; i < 24 && contrastRatio('#ffffff', color) < 8; i++)
    color = blend(color, '#000000', 0.12);
  return color;
}

/** The colours of one scheme, from the game's palette. Text, headings and
 * secondary text are each made to read on the panel they sit on. */
function schemeTheme(pal: readonly string[], scheme: UiScheme): UiTheme {
  const g = (i: number, fallback: string): string => hex(rgb(pal[i] ?? fallback));
  const outline = g(1, '#1a1c2c');
  const bgDark = g(2, '#29366f');
  const bgMid = g(3, '#3b5dc9');
  const bgLight = g(4, '#41a6f6');
  const hero = g(5, '#38b764');
  const rival = g(8, '#b13e53');
  const rivalLight = g(9, '#ef7d57');
  const earth = g(10, '#5d275d');
  const hazard = g(11, '#e04040');
  const warm = g(12, '#ffa300');
  const gold = g(13, '#ffd75e');
  const light = g(14, '#94b0c2');
  const white = g(15, '#f4f4f4');

  // Each scheme: the panel, the screen behind it, and its raw colours.
  const raw = {
    night: {
      panel: blend(bgDark, '#000000', 0.5),
      screen: blend(bgDark, '#000000', 0.7),
      border: bgLight,
      heading: gold,
      accent: bgLight,
      cursor: warm,
      barBg: outline,
      barMid: bgMid,
    },
    ink: {
      panel: blend(outline, '#000000', 0.55),
      screen: blend(bgMid, '#000000', 0.5),
      border: gold,
      heading: warm,
      accent: gold,
      cursor: hazard,
      barBg: blend(bgDark, '#000000', 0.3),
      barMid: bgMid,
    },
    ember: {
      panel: deep(hero),
      screen: blend(bgDark, '#000000', 0.6),
      border: gold,
      heading: gold,
      accent: warm,
      cursor: white,
      barBg: blend(deep(hero), '#000000', 0.4),
      barMid: blend(hero, '#000000', 0.2),
    },
    rival: {
      panel: deep(rival),
      screen: blend(outline, '#000000', 0.25),
      border: rivalLight,
      heading: gold,
      accent: rivalLight,
      cursor: warm,
      barBg: blend(deep(rival), '#000000', 0.4),
      barMid: rival,
    },
    dusk: {
      panel: deep(bgMid),
      screen: blend(outline, '#000000', 0.2),
      border: white,
      heading: white,
      accent: gold,
      cursor: gold,
      barBg: blend(deep(bgMid), '#000000', 0.45),
      barMid: bgLight,
    },
    paper: {
      panel: luminance(white) > 0.7 ? white : blend(white, '#ffffff', 0.6),
      screen: blend(bgDark, '#000000', 0.35),
      border: earth,
      heading: hero,
      accent: hero,
      cursor: hazard,
      barBg: blend(white, earth, 0.28),
      barMid: blend(white, earth, 0.55),
    },
  }[scheme];

  // Every scheme but paper is light text on a dark panel, on a dark screen.
  const panel = scheme === 'paper' ? raw.panel : deep(raw.panel);
  const screen = deep(raw.screen);
  const onLight = luminance(panel) > 0.4;
  const text = readable(onLight ? outline : white, panel, 7);
  return {
    heading: readable(raw.heading, panel, 4.5),
    text,
    dim: readable(onLight ? blend(outline, panel, 0.35) : light, panel, 4.5),
    accent: readable(raw.accent, panel, 3),
    cursor: readable(raw.cursor, panel, 3),
    danger: readable(hazard, raw.barBg, 2),
    bossName: readable(rivalLight, panel, 4.5),
    barBg: raw.barBg,
    barMid: raw.barMid,
    panelBg: panel,
    panelBorder: readable(raw.border, panel, 2.5),
    screenBg: screen,
    panelHi: blend(panel, onLight ? '#ffffff' : white, onLight ? 0.6 : 0.3),
    panelLo: blend(panel, '#000000', onLight ? 0.25 : 0.45),
    screenAlt: blend(screen, '#ffffff', 0.09),
    hudBand: `${panel}ee`,
    screenText: readable(light, screen, 4.5),
  };
}

export function makeUiTheme(
  pal: readonly string[],
  family?: import('@sparkade/shared').PresentationFamily,
  scheme?: UiScheme,
): UiTheme {
  if (scheme) return schemeTheme(pal, scheme);
  const g = (i: number, fallback: string): string => pal[i] ?? fallback;
  const bgDark = g(2, '#29366f');
  const theme = {
    heading: g(13, '#ffd75e'),
    text: g(15, '#f4f4f4'),
    dim: g(14, '#94b0c2'),
    accent: g(4, '#41a6f6'),
    cursor: g(12, '#ffa300'),
    danger: g(11, '#e04040'),
    bossName: g(9, '#ef7d57'),
    barBg: g(1, '#1a1c2c'),
    barMid: g(3, '#3b5dc9'),
    panelBg: darken(bgDark, 0.5),
    panelBorder: g(4, '#41a6f6'),
    screenBg: darken(bgDark, 0.3),
    panelHi: g(4, '#41a6f6'),
    panelLo: g(1, '#1a1c2c'),
    screenAlt: darken(bgDark, 0.4),
    hudBand: '#05070eef',
    screenText: g(14, '#94b0c2'),
  };
  if (family === 'storybook')
    return {
      ...theme,
      heading: '#743c27',
      text: '#332a22',
      dim: '#66513b',
      accent: '#96502d',
      cursor: '#a63c29',
      danger: '#ad302d',
      bossName: '#743c27',
      barBg: '#d4bb86',
      barMid: '#b49969',
      panelBg: '#f3e4bf',
      panelBorder: '#b28243',
      screenBg: '#30281f',
      panelHi: '#fff6dc',
      panelLo: '#b49969',
      screenAlt: '#3a3126',
      screenText: '#66513b',
    };
  return theme;
}

/** Default (the original navy/gold) — used before a game's palette is set. */
export const DEFAULT_THEME: UiTheme = makeUiTheme([
  '#000000',
  '#1a1c2c',
  '#29366f',
  '#3b5dc9',
  '#41a6f6',
  '#38b764',
  '#a7f070',
  '#ffcd75',
  '#b13e53',
  '#ef7d57',
  '#5d275d',
  '#e04040',
  '#ffa300',
  '#ffd75e',
  '#94b0c2',
  '#f4f4f4',
]);
