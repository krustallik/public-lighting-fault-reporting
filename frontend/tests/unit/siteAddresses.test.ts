import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The addresses the application itself draws, taken from its routes. */
function routesOf(app: string): string[] {
  const paths = [...read(`apps/${app}/src/App.tsx`).matchAll(/ path="([^"*]+)"/g)].map(([, path]) => path);
  return ['/', ...paths.filter((path) => path !== '/').map((path) => `/${path.replace(':id', '5')}`)];
}

/** Nginx answers 200 only to the addresses this map knows. */
function knownTo(host: 'PUBLIC_HOST' | 'ADMIN_HOST'): (address: string) => boolean {
  const pattern = new RegExp(`"~\\^\\$\\{${host}\\}([^"]+)" /index\\.html;`).exec(
    read('nginx/default.conf.template'),
  )?.[1];
  if (!pattern) throw new Error(`No pages of ${host} in the template.`);
  return (address) => new RegExp(`^${pattern}`).test(address);
}

describe.each([
  ['public', 'PUBLIC_HOST'],
  ['admin', 'ADMIN_HOST'],
] as const)('the addresses of the %s site', (app, host) => {
  it('are all known to Nginx', () => {
    const isKnown = knownTo(host);
    const routes = routesOf(app);
    expect(routes.length).toBeGreaterThan(3);
    expect(routes.filter((route) => !isKnown(route))).toEqual([]);
  });

  it('do not include anything else', () => {
    const isKnown = knownTo(host);
    for (const address of ['/.env', '/nonsense', '/map/x', '/mapa', '/street-lights/abc', '/wp-login.php']) {
      expect(isKnown(address)).toBe(false);
    }
  });
});
