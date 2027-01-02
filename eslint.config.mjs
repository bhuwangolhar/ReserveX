// @ts-check
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const MODULE_BOUNDARY = 'Import another module only through its index.ts.';

export default defineConfig(
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/src/generated/**',
    '**/coverage/**',
    'e2e/report/**',
    'e2e/test-results/**',
    '.husky/_/**',
    'apps/web/src/components/ui/**',
  ]),
  js.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'no-console': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  // A module's public API is its index.ts. Nothing outside reaches past it.
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/modules/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: 'modules/[^/]+/(?!index$).+', message: MODULE_BOUNDARY }] },
      ],
    },
  },
  {
    files: ['apps/api/src/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            // A sibling module: '../name/file'. Paths that climb further ('../../') are not.
            { regex: '^\\.\\./(?!\\.\\./)[^/]+/(?!index$).+', message: MODULE_BOUNDARY },
            { regex: 'modules/[^/]+/(?!index$).+', message: MODULE_BOUNDARY },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  // k6 runs these, not Node: it provides the globals and the `k6` modules.
  {
    files: ['load/k6/**/*.js'],
    languageOptions: {
      globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly', open: 'readonly' },
    },
  },
);
