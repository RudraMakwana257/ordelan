import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["**/dist/**", "**/.next/**", "**/.expo/**", "**/next-env.d.ts"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
];
