const js = require('@eslint/js');
const tsPlugin = require('@typescript-eslint/eslint-plugin');
const tsParser = require('@typescript-eslint/parser');
const jsoncPlugin = require('eslint-plugin-jsonc');
const prettierConfig = require('eslint-config-prettier');
const path = require('path');
const fs = require('fs');

// Detect workspace context and determine appropriate tsconfig
function getTsConfigPath() {
  const cwd = process.cwd();

  // Check if we're in shared workspace (has tsconfig.eslint.json)
  const eslintTsConfig = path.join(cwd, 'tsconfig.eslint.json');
  if (fs.existsSync(eslintTsConfig)) {
    return './tsconfig.eslint.json';
  }

  // Default to standard tsconfig
  return './tsconfig.json';
}

module.exports = [
  js.configs.recommended,
  ...jsoncPlugin.configs['flat/recommended-with-jsonc'],
  {
    files: ['tests/e2e/**/*.ts', 'scripts/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2020,
        sourceType: 'module',
        // Don't use project-based type checking for E2E files and scripts
        // They have their own tsconfig and are not part of the main project
      },
      globals: {
        console: 'readonly',
        process: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        global: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearTimeout: 'readonly',
        clearInterval: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-console': 'off', // Allow console in E2E scripts and scripts
    },
  },
  {
    files: ['**/*.ts'],
    ignores: ['**/*.test.ts', 'tests/e2e/**/*.ts', 'scripts/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2020,
        sourceType: 'module',
        project: getTsConfigPath(),
      },
      globals: {
        console: 'readonly',
        process: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        global: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/explicit-function-return-type': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      // Function source must log via the shared structured logger
      // (src/shared/logger.ts), not bare console.*.
      'no-console': 'error',
    },
  },
  {
    files: ['**/*.test.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2020,
        sourceType: 'module',
        // Disable type checking for test files to reduce memory usage
        // Type safety is still enforced by TypeScript compiler and Jest
      },
      globals: {
        console: 'readonly',
        process: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        global: 'readonly',
        jest: 'readonly',
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
    },
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: 'commonjs',
      globals: {
        module: 'writable',
        require: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        process: 'readonly',
        console: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearTimeout: 'readonly',
        clearInterval: 'readonly',
        Buffer: 'readonly',
      },
    },
    rules: {
      'no-undef': 'error',
    },
  },
  prettierConfig,
  {
    // ESLint 10 dropped .eslintignore; these patterns live here instead.
    ignores: [
      'node_modules/',
      'dist/',
      'build/',
      'coverage/',
      'terraform/',
      '.terraform/',
      '.tmp/',
      'tmp/',
      '.vscode/',
      '.idea/',
      '*.js.map',
      '*.d.ts',
      '*.tfstate',
      '*.tfstate.backup',
      '*.swp',
      '*.swo',
      '*.log',
      'npm-debug.log*',
      // Compiled JavaScript output — only the .ts source is linted.
      'index.js',
      'index.test.js',
      // The Docusaurus user-docs site is a standalone project with its own
      // toolchain; the root linters must not reach into it.
      'docs/',
      // Lean build output of spec/lean.
      '**/.lake/',
    ],
  },
];
