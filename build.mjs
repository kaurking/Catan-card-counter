// Builds the extension into dist/. Load dist/ in chrome://extensions ("Load unpacked").
//   node build.mjs           one-off build
//   node build.mjs --watch   rebuild on every change
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const watch = process.argv.includes('--watch');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

function copyStatic() {
  cpSync('static', 'dist', { recursive: true });
}

const options = {
  entryPoints: {
    content: 'src/content/content.ts',
    'service-worker': 'src/background/service-worker.ts',
    panel: 'src/panel/panel.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
  plugins: [
    {
      name: 'copy-static',
      setup(build) {
        build.onEnd(() => copyStatic());
      },
    },
  ],
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}
