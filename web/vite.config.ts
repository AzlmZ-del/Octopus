import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    'import.meta.env.VITE_APP_VERSION': JSON.stringify('source-candidate'),
    'import.meta.env.VITE_GITHUB_REPO': JSON.stringify('https://github.com/bestruirui/octopus'),
  },
  plugins: [react(), {
    name: 'candidate-input-manifest',
    generateBundle(_options, bundle) {
      const relativeInput = (id: string) => {
        const value = path.relative(import.meta.dirname, id).replaceAll('\\', '/');
        if (value.includes('/legacy/') || value.startsWith('../') || path.isAbsolute(value)) throw new Error('Candidate build escaped its source directory');
        return value;
      };
      const inputs = [...this.getModuleIds()].filter(id => !id.startsWith('\0')).map(relativeInput).sort();
      const chunks = Object.values(bundle).filter(output => output.type === 'chunk').map(chunk => ({
        fileName: chunk.fileName,
        modules: Object.keys(chunk.modules).filter(id => !id.startsWith('\0')).map(relativeInput).sort(),
      })).sort((a, b) => a.fileName.localeCompare(b.fileName));
      const outputModules = [...new Set(chunks.flatMap(chunk => chunk.modules))].sort();
      this.emitFile({ type: 'asset', fileName: 'source-inputs.json', source: JSON.stringify({ entry: 'src/client.tsx', modelFactoryCanonicalSource: '../lib/model-config-ui.js', inputs, chunks, outputModules, scope: 'inputs are processed modules; outputModules are chunk membership records, not byte-level attribution' }, null, 2) + '\n' });
    },
  }],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: {
    outDir: path.resolve(import.meta.dirname, './dist'),
    emptyOutDir: true,
    minify: false,
    sourcemap: true,
    lib: { entry: path.resolve(import.meta.dirname, './src/client.tsx'), formats: ['es'], fileName: () => 'client.js' },
  },
});
