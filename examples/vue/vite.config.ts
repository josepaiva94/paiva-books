import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { exampleConfig } from '../shared/build';

export default defineConfig({
  ...exampleConfig,
  plugins: [vue(), ...exampleConfig.plugins],
});
