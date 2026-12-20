import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { exampleConfig } from '../shared/build';

export default defineConfig({
  ...exampleConfig,
  plugins: [react(), ...exampleConfig.plugins],
});
