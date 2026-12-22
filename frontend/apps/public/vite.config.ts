import { defineConfig } from 'vite';
import { viteAppConfig } from '../../viteAppConfig';

export default defineConfig(({ mode }) => viteAppConfig('public', { port: 5173, alias: '@' }, mode));
