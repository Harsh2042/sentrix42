import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function readAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    return typeof pkg.version === 'string' && pkg.version ? pkg.version : 'Unknown';
  } catch {
    return 'Unknown';
  }
}

function readLastUpdatedDate() {
  try {
    return (
      execSync('git log -1 --format=%cs', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim() || 'Unknown'
    );
  } catch {
    return 'Unknown';
  }
}

function readCommitSha() {
  const envSha = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '').trim();
  if (/^[0-9a-f]{7,40}$/i.test(envSha)) return envSha.slice(0, 7);
  try {
    return (
      execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim() || 'unknown'
    );
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_COMMIT__: JSON.stringify(readCommitSha()),
    __APP_VERSION__: JSON.stringify(readAppVersion()),
    __APP_LAST_UPDATED__: JSON.stringify(readLastUpdatedDate()),
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: false,
      },
      '/ws/client': {
        target: 'ws://127.0.0.1:3001',
        ws: true,
        changeOrigin: false,
      },
    },
  },
});
