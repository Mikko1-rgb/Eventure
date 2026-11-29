import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default [
  // The build output is generated, and editing it is not the point of a lint run.
  { ignores: ['public/**', 'node_modules/**'] },

  js.configs.recommended,

  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    rules: {
      // `_unused` is the convention for a parameter that has to be declared but
      // is not read, such as Express's four-argument error handler.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },

  {
    files: ['*.js', '*.mjs', 'src/**/*.js', 'scripts/**/*.js', 'test/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.node } },
  },

  {
    // The rules that catch the bug: a hook called conditionally or in a loop,
    // and an effect whose dependency list has gone stale.
    files: ['client/**/*.{js,jsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
];
