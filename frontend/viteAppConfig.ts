import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv, type UserConfig } from 'vite';
import { assertFrontendModuleGraph } from './scripts/assertFrontendModuleGraph.ts';
import { assertProductionBuildConfig, type FrontendApplication } from './scripts/productionBuildConfig.ts';

const frontendRoot = fileURLToPath(new URL('.', import.meta.url));

/** Browsers from 2022 on. Named here, because the default of Vite drops older ones with every major version. */
const OLDEST_BROWSERS = ['chrome107', 'edge107', 'firefox104', 'safari16', 'ios16'];

/** The public site and the admin are two separate apps built the same way. */
export function viteAppConfig(
  app: FrontendApplication,
  options: { port: number; alias: string },
  mode: string,
): UserConfig {
  const root = path.resolve(frontendRoot, 'apps', app);
  const env = { ...loadEnv(mode, frontendRoot, 'VITE_'), ...process.env };
  if (mode === 'production') assertProductionBuildConfig(env);

  return {
    root,
    envDir: frontendRoot,
    cacheDir: path.resolve(frontendRoot, `node_modules/.vite-${app}`),
    plugins: [react(), assertFrontendModuleGraph(app)],
    resolve: {
      alias: {
        [options.alias]: path.resolve(root, 'src'),
        '@shared': path.resolve(frontendRoot, 'shared'),
      },
    },
    server: {
      host: true,
      port: options.port,
      strictPort: true,
      // In production Nginx serves the API on the same address.
      proxy: { '/api': { target: env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:5000', changeOrigin: false } },
      // File events do not reach a container from a Windows or macOS folder.
      watch: { usePolling: env.CHOKIDAR_USEPOLLING === 'true', interval: 1000 },
      fs: { allow: [frontendRoot] },
    },
    build: {
      target: OLDEST_BROWSERS,
      outDir: path.resolve(frontendRoot, 'dist', app),
      emptyOutDir: true,
    },
  };
}
