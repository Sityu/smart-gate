import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', '.wrangler/**', '.idea/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
);
