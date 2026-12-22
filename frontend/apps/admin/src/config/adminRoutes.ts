/** Address of an admin page, e.g. adminPath('street-lights', 5) → /street-lights/5. */
export function adminPath(...segments: (string | number)[]): string {
  return `/${segments.filter((segment) => segment !== '').join('/')}`;
}
