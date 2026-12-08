import {defineConfig} from 'vite-plus';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import {scriptRules} from './lint-rules.ts';

export default defineConfig({
  plugins: [vue(), vuetify({autoImport: true})],
  resolve: {
    tsconfigPaths: true,
  },
  optimizeDeps: {
    // Auto-imported Vuetify components are discovered lazily as pages load; pre-bundling them
    // makes Vite re-optimize and reload the page mid-session whenever a new one appears.
    exclude: ['vuetify'],
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  fmt: {
    printWidth: 120,
    singleQuote: true,
    bracketSpacing: false,
    quoteProps: 'consistent',
    singleAttributePerLine: true,
    sortPackageJson: false,
    ignorePatterns: [
      // Written by hand, with unpadded tables.
      '**/*.md',
      // Vendored from upstream; updated with the skills CLI.
      '.claude/skills/**',
    ],
  },
  lint: {
    // Vue's rules come from ESLint (eslint.config.js), which can also lint templates.
    plugins: ['eslint', 'oxc', 'typescript', 'unicorn'],
    categories: {correctness: 'error'},
    jsPlugins: [{name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin'}],
    // vue-tsc type-checks (`npm run type-check`), since it understands Vue components.
    options: {typeAware: true},
    ignorePatterns: ['.claude/skills/**'],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      ...scriptRules,
    },
  },
  // Unit tests only, in jsdom; they need no emulators. `npm run test:emulator` and `npm run test:e2e` cover the rest.
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.spec.ts'],
    server: {
      deps: {
        inline: ['vuetify'],
      },
    },
  },
});
