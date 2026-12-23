import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/client.ts'],
  format: ['esm'],
  clean: true,
  banner: {
    js: '#!/usr/bin/env node',
  },
  dts: false,
});

