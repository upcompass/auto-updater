const js = require('@eslint/js')
const globals = require('globals')
const tseslint = require('typescript-eslint')

const nodeGlobals = {
  ...globals.node,
}

module.exports = tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  {
    ...js.configs.recommended,
    files: ['**/*.js'],
    languageOptions: {
      ...(js.configs.recommended.languageOptions || {}),
      ecmaVersion: 'latest',
      globals: nodeGlobals,
      sourceType: 'commonjs',
    },
  },
  {
    files: ['__tests__/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: {
        ...globals.jest,
        ...nodeGlobals,
      },
      sourceType: 'commonjs',
    },
  },
  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: ['src/**/*.ts'],
    languageOptions: {
      ...(config.languageOptions || {}),
      ecmaVersion: 'latest',
      globals: nodeGlobals,
      sourceType: 'module',
    },
  })),
)
