// MultimediaMX — GPL-3.0-or-later
import { defineConfig } from 'vite';
import legacy, { cspHashes } from '@vitejs/plugin-legacy';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    // Los TV Box económicos (S905L3, H96Max…) traen un WebView antiguo que no se actualiza:
    // sin esto el JavaScript moderno no arranca y la app se queda en negro.
    legacy({
      targets: ['chrome >= 49', 'android >= 5'],          // WebView muy viejo: versión heredada (SystemJS)
      modernTargets: ['chrome >= 64', 'edge >= 79', 'safari >= 13', 'firefox >= 67'],
      modernPolyfills: true,
      additionalModernPolyfills: ['core-js/modules/web.structured-clone.js'],
      additionalLegacyPolyfills: ['core-js/modules/web.structured-clone.js']
    }),
    {
      // La CSP solo permite scripts propios: se autorizan por hash los pequeños cargadores en línea de plugin-legacy
      name: 'mmx-csp-legacy',
      transformIndexHtml: (html) => html.replace("script-src 'self'", `script-src 'self' ${cspHashes.map((h) => `'sha256-${h}'`).join(' ')}`)
    }
  ],
  build: { outDir: 'dist', emptyOutDir: true, cssTarget: 'chrome61', chunkSizeWarningLimit: 1500 },
  server: { port: 5173, strictPort: true }
});
