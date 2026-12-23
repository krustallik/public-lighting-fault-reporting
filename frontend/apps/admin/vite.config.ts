import { defineConfig } from 'vite';
import { viteAppConfig } from '../../viteAppConfig.ts';

export default defineConfig(({ mode }) => viteAppConfig('admin', { port: 5174, alias: '@admin' }, mode));
