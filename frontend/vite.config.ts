import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages のサブパス（/FutsalLeague/）でも動くよう相対パスにする
  base: './',
  plugins: [react()],
  server: { port: 5173 },
});
