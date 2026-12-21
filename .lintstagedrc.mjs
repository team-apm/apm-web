const prettierCommand = 'prettier --write';

/** @type {import('lint-staged').Config} */
export default {
  '*.{ts,tsx}': [
    () => 'tsc --incremental false --noEmit',
    'eslint --fix',
    prettierCommand,
  ],
  '*.{js,jsx}': ['eslint --fix', prettierCommand],
  '*.{json,yml,md,html,css,scss}': prettierCommand,
};
