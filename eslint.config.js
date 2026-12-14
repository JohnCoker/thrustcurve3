'use strict';

const js = require('@eslint/js'),
      globals = require('globals');

module.exports = [
  {
    ignores: [
      'api/',
      'mobile/',
      'tmp/',
      'logs/',
      '**/out/',
      'playwright-report/',
      'test-results/',
      'coverage/',
      // un-ignoring a file only works if its directory is not ignored
      'public/*',
      '!public/javascripts/',
      'public/javascripts/*',
      '!public/javascripts/main.js',
      '!public/sw.js',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: {
      'no-var': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-prototype-builtins': 'warn',
      'prefer-object-has-own': 'warn',
      'no-useless-escape': 'warn',
      'no-useless-assignment': 'warn',
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['**/spec/**/*.js'],
    languageOptions: {
      globals: globals.jasmine,
    },
  },
  {
    files: ['public/sw.js'],
    languageOptions: {
      sourceType: 'script',
      globals: globals.serviceworker,
    },
  },
  {
    files: ['public/javascripts/main.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.jquery, _: 'readonly' },
    },
    rules: {
      // top-level functions are called from the views
      'no-unused-vars': ['warn', { vars: 'local', args: 'none', caughtErrors: 'none' }],
    },
  },
];
