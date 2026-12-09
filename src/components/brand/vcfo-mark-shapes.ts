/**
 * The VCFO Suite mark as vector shapes, traced from `public/landing/vcfo-logo-on-white.webp`.
 * Coordinates are the logo file's own (2000 x 615), so a lockup drawn with them lines up with
 * the logo image. The landing intro and the client portal intro both build the mark from these.
 */

/** The logo file's size. */
export const LOGO_W = 2000;
export const LOGO_H = 615;

/** The three orange bars, left to right; `base` is the lowest point a bar grows up from. */
export const MARK_BARS = [
  { d: 'M429,158 L334,224 L334,326 L378,381 L429,344Z', base: 381 },
  { d: 'M544,79 L449,144 L449,333 L544,272Z', base: 333 },
  { d: 'M664,1 L565,65 L565,260 L664,199Z', base: 260 },
] as const;

/** The navy wing on the left (white on dark surfaces). */
export const MARK_WING = 'M286,598 L370,395 C292,275 142,209 1,226 C104,344 193,473 286,598Z';

/** The orange tick. It runs from its foot (293, 606) up to its tip (774, 150) at -43.5 degrees. */
export const MARK_TICK = 'M774,150 L378,403 L371,397 L288,599 L297,612 L300,613Z';
export const TICK_FOOT = { x: 293, y: 606 };
export const TICK_ANGLE = -43.5;

/** The mark's centre inside the logo. */
export const MARK_CX = 388;
export const MARK_CY = 307;

/** Brand colours of the mark. */
export const MARK_ORANGE = '#f65f00';
export const MARK_NAVY = '#011243';

/** Where the word mark and the tagline sit in the logo file (they are revealed as clipped images). */
export const WORD_BOX = { x: 730, y: 200, w: 1280, h: 215 };
export const TAG_BOX = { x: 680, y: 435, w: 1320, h: 70 };
