/** A CIN: L or U, five digits for the industry, the state, the year, the class and six digits. */
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

export function isValidCin(input: string): boolean {
  return CIN_REGEX.test(input.trim().toUpperCase());
}
