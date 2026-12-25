import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { extensionGames } from './vite.extensions.ts'
import { reviewPlugin } from './tools/review/plugin.ts'

export default defineConfig({
  root: 'client',
  plugins: [preact(), extensionGames(), reviewPlugin()],
})
