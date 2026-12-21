import pluginJs from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default [
  {
    ignores: ['**/node_modules/'],
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...nextVitals,
  ...nextTs,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
      },

      ecmaVersion: 2022,
      sourceType: 'module',

      parserOptions: {
        project: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },

    rules: {
      'prefer-arrow-callback': 'error',
      'require-jsdoc': 'off',

      'new-cap': [
        'error',
        {
          capIsNew: false,
        },
      ],

      'react/display-name': 'off',
    },
  },
  eslintConfigPrettier,
];
