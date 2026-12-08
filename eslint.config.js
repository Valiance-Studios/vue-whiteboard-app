import pluginVue from 'eslint-plugin-vue';
import {defineConfig, globalIgnores} from 'eslint/config';
import tseslint from 'typescript-eslint';
import {eslintRuleName, scriptRules} from './lint-rules.ts';

// Vue components only. Oxlint (vite.config.ts) lints everything else, and Oxfmt formats. Oxlint reads only a
// component's script, and its type-aware rules and `no-unused-vars` skip components, so ESLint lints the
// templates and holds each script to the same rules as a `.ts` file (lint-rules.ts).
export default defineConfig([
  globalIgnores(['**/dist/**', '**/coverage/**', 'playwright-report/**', 'test-results/**']),
  {
    files: ['**/*.vue'],
    // typescript-eslint first, so Vue's parser, which hands scripts to typescript-eslint's, wins.
    extends: [tseslint.configs.recommended, pluginVue.configs['flat/recommended']],
    languageOptions: {
      parserOptions: {parser: tseslint.parser},
    },
    rules: {
      // Formatting rules off: Oxfmt formats.
      ...pluginVue.configs['no-layout-rules'].rules,
      ...Object.fromEntries(Object.entries(scriptRules).map(([name, setting]) => [eslintRuleName(name), setting])),
    },
  },
]);
