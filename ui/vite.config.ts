import { defineConfig } from 'vite';
// @ts-expect-error It is plain JavaScript.
import { hears } from './tools/hears.mjs';
export default defineConfig({ base: './', plugins: [hears()], server: { host: '127.0.0.1' }, build: { target: 'es2023', assetsInlineLimit: 0 } });
