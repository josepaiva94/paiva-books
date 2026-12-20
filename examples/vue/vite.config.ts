import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { exampleBuild } from '../shared/build';

export default defineConfig({
  plugins: [vue()],
  build: exampleBuild,
});
