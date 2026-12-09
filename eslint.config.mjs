// ESLint flat config (ESLint 9+): the former .eslintrc.json + .eslintignore.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'declarations/', 'docs/', 'test/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Keep the levels of ESLint 8 / typescript-eslint 5: rules added or raised since then are
    // warnings or off, so the code that linted clean before still does.
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'preserve-caught-error': 'off',
      'no-useless-assignment': 'off',
    },
  },
);
