import type {DummyRuleMap} from 'vite-plus/lint';

/**
 * The TypeScript rules for every script, in Oxlint's names. Oxlint applies them to `.ts` files
 * (`lint` in vite.config.ts), and ESLint to the `<script>` of Vue components (eslint.config.js), since
 * Oxlint's type-aware rules and `no-unused-vars` skip components. Both read this list, so a component's
 * script is held to the same rules as a `.ts` file.
 */
export const scriptRules = {
  'curly': ['error', 'all'],
  // Destructuring a property out on purpose (`{omitted: _omitted, ...rest}`) is not a mistake.
  'no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_'}],
  // The rest of typescript-eslint's recommended rules, which are not in Oxlint's correctness category.
  'no-array-constructor': 'error',
  'no-empty': 'error',
  'prefer-const': 'error',
  'typescript/ban-ts-comment': 'error',
  'typescript/no-empty-object-type': 'error',
  'typescript/no-explicit-any': 'error',
  'typescript/no-namespace': 'error',
  'typescript/no-require-imports': 'error',
  'typescript/no-unnecessary-type-constraint': 'error',
  'typescript/no-unsafe-function-type': 'error',
} satisfies DummyRuleMap;

/**
 * ESLint's name for an Oxlint rule. typescript-eslint replaces the core `no-unused-vars` and
 * `no-array-constructor` with versions that understand types.
 */
export function eslintRuleName(oxlintName: string): string {
  if (oxlintName === 'no-unused-vars' || oxlintName === 'no-array-constructor') {
    return `@typescript-eslint/${oxlintName}`;
  }

  return oxlintName.replace(/^typescript\//, '@typescript-eslint/');
}
