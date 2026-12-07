/**
 * The RACE OR DIE visual identity.
 *
 * A bold, high-contrast arcade palette: black, yellow, white and red,
 * with a supporting blue for secondary information. The typography is
 * deliberately chunky and uppercase so it stays readable at a glance
 * while the track zooms past.
 */

export const PALETTE = {
  /** Primary background, near-black with a blue cast. */
  black: 0x101218,
  /** Deeper black used for panels and shadows. */
  ink: 0x08090d,
  /** The signature yellow. */
  yellow: 0xf2c314,
  /** Warm yellow used for highlights. */
  yellowLight: 0xffe15a,
  /** Off-white text. */
  white: 0xf4f4f0,
  /** Muted text. */
  grey: 0x9aa1b2,
  /** Danger / the player's colour. */
  red: 0xe23b3b,
  /** Secondary information. */
  blue: 0x2f66d6,
  /** Success. */
  green: 0x2fb14a,
  /** Panel fill. */
  panel: 0x1b1f29,
  /** Panel border. */
  panelEdge: 0x39404f,
} as const;

/** The stroke widths and font sizes used by the interface. */
export const UI: {
  fontXL: number;
  fontL: number;
  fontM: number;
  fontS: number;
  fontXS: number;
  radius: number;
  pad: number;
} = {
  /** Big headline, e.g. the race position. */
  fontXL: 58,
  /** Section headings. */
  fontL: 30,
  /** Body text and menu items. */
  fontM: 22,
  /** Small labels. */
  fontS: 16,
  /** Very small labels. */
  fontXS: 13,
  /** Corner radius of panels. */
  radius: 8,
  /** Standard panel padding. */
  pad: 18,
};

/**
 * The font stack.
 *
 * The game ships with no font files, so it uses a heavy system stack. The
 * first available font is a heavy grotesque on every platform the game
 * targets, which keeps the look consistent without a download.
 */
export const FONT = '"Arial Black", "Arial Bold", Impact, "Segoe UI Black", system-ui, sans-serif';
export const FONT_TEXT =
  '"Segoe UI", Roboto, "Helvetica Neue", Arial, system-ui, sans-serif';

/** Colours used for the AI opponents, in a fixed order. */
export const OPPONENT_COLORS = [
  'blue',
  'green',
  'yellow',
  'orange',
  'purple',
  'white',
  'black',
] as const;
