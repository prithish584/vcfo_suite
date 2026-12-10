/**
 * Official site for each act in the catalogue, keyed by the act's name exactly as `FormSpec.act`
 * spells it. Only hosts confirmed to be the issuing department's own site are listed; an act
 * with no entry shows no "Official portal" link rather than a guessed one.
 */
export interface ActSource {
  url: string;
  /** The site's name, for the tooltip. */
  site: string;
}

const CENTRAL: ActSource = { url: 'https://labour.gov.in/', site: 'Ministry of Labour and Employment' };
const KERALA: ActSource = { url: 'https://lc.kerala.gov.in/', site: 'Kerala Labour Commissionerate' };
const KARNATAKA: ActSource = {
  url: 'https://ekarmika.karnataka.gov.in/ekarmika/Static/Home.aspx',
  site: 'Karnataka Labour Department (e-Karmika)',
};

export const ACT_SOURCES: Readonly<Record<string, ActSource>> = {
  'Code on Wages, 2019': CENTRAL,
  'Occupational Safety, Health and Working Conditions Code, 2020': CENTRAL,
  'Ease of Compliance to Maintain Registers under Various Labour Laws Rules, 2017': CENTRAL,
  'Minimum Wages Act, 1948': CENTRAL,
  'Equal Remuneration Act, 1976 (repealed 21 November 2025)': CENTRAL,
  'Telangana Shops and Establishments Act, 1988': {
    url: 'https://labour.telangana.gov.in/',
    site: 'Telangana Labour Department',
  },
  'Punjab Shops and Commercial Establishments Act, 1958 (as applicable to Haryana)': {
    url: 'https://hrylabour.gov.in/',
    site: 'Haryana Labour Department',
  },
  // Checked 11 Dec 2026: the Labour Commissionerate's own site, where Kerala registers shops.
  'Kerala Shops and Commercial Establishments Act, 1960': KERALA,
  'Kerala Shops and Commercial Establishments Rules': KERALA,
  // Checked 11 Dec 2026: e-Karmika, the Labour Department portal for registration and renewal.
  'Karnataka Shops and Commercial Establishments Act, 1961': KARNATAKA,
  'Karnataka Shops and Commercial Establishments Rules, 1963': KARNATAKA,
};

export function actSource(act: string): ActSource | undefined {
  return ACT_SOURCES[act];
}
