import path from 'node:path';
import { Font } from '@react-pdf/renderer';
import { logoPng, type LogoName } from '../assets';
import { FONT_FAMILY, FONT_FILES } from '../tokens';

const FONT_DIR = path.join(process.cwd(), 'public', 'fonts');
let ready = false;

/** Register Roboto 400/500/700 once, with hyphenation off so amounts and names stay whole. Safe to call again. */
export function registerFonts(): void {
  if (ready) return;
  Font.register({
    family: FONT_FAMILY,
    fonts: FONT_FILES.map((f) => ({ src: path.join(FONT_DIR, f.file), fontWeight: f.weight })),
  });
  Font.registerHyphenationCallback((word) => [word]);
  ready = true;
}

/** A logo as a PNG data URI for react-pdf's Image (it draws PNG and JPEG, not WebP). Null when missing. */
export function logoSrc(which: LogoName): string | null {
  const png = logoPng(which);
  return png ? `data:image/png;base64,${png.toString('base64')}` : null;
}
