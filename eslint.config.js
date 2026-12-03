import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      '.wrangler/**',
      '.auth/**',
      '.idea/**',
      'device/private-exports/**',
      'frontend/**',
    ],
  },
  {
    files: ['src/auth/client.js'],
    languageOptions: {
      globals: {
        document: 'readonly',
        location: 'readonly',
        history: 'readonly',
        URLSearchParams: 'readonly',
        fetch: 'readonly',
      },
    },
  },
  js.configs.recommended,
  tseslint.configs.recommended,
);
