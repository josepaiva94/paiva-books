import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { exampleBuild } from '../shared/build';

export default defineConfig({
  plugins: [react()],
  build: exampleBuild,
});
