export type FrontendApplication = 'public' | 'admin';

/** Everything in a VITE_ variable ends up in the browser, so nothing secret may be in one. */
export function assertProductionBuildConfig(env: Record<string, string | undefined>): void {
  const secrets = Object.keys(env).filter(
    (name) => env[name] && /^VITE_.*(?:API_KEY|SECRET|PASSWORD|TOKEN|PRIVATE_KEY)$/i.test(name),
  );
  if (secrets.length > 0) throw new Error(`Server secrets must not be given to the browser: ${secrets.join(', ')}`);
}
