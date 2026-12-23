import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import { viteAppConfig } from '../../viteAppConfig.ts';

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig(({ mode }) =>
  mergeConfig(viteAppConfig('public', { port: 5173, alias: '@' }, mode), {
    // The guide is plain HTML, so that every search engine can read it.
    build: {
      rolldownOptions: {
        input: [page('index.html'), page('ako-nahlasit-poruchu.html'), page('how-to-report-a-fault.html')],
      },
    },
  }),
);
