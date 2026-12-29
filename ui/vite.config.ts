import { defineConfig } from 'vite';
export default defineConfig({ base: './', server: { host: '127.0.0.1', fs: { allow: ['..'] } }, build: { target: 'es2023', assetsInlineLimit: 0 } });
