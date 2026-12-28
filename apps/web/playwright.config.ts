import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  use: { baseURL: 'http://127.0.0.1:5187', channel: process.env.BROWSER_CHANNEL },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' } },
  ],
  webServer: {
    env: { VITE_SUPABASE_URL: 'https://spatia.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' },
    command: 'npm run dev -- --host 127.0.0.1 --port 5187 --strictPort --bypass-lock --mode test',
    url: 'http://127.0.0.1:5187',
  },
})
