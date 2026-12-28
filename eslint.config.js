import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

// The module table in AGENTS.md › Module boundaries.
const modules = (...names) => names.flatMap((name) => [`**/${name}`, `**/${name}/**`]);
// A regex, so only the package itself matches, not a file path such as three's licence text.
const boundary = (folder, group, { three = false } = {}) => {
  const message = `${folder} must not import this (AGENTS.md).`;
  const patterns = [];
  if (group.length) patterns.push({ group, message });
  if (three) patterns.push({ regex: '^three(/|$)', message });
  return {
    files: [`${folder}/**/*.ts`],
    rules: { 'no-restricted-imports': ['error', { patterns }] },
  };
};

export default defineConfig(
  { ignores: ['dist/', 'public/', 'playwright-report/', 'test-results/'] },
  tseslint.configs.recommended,
  boundary('src/geo', modules('world', 'sim', 'render', 'input', 'ui'), { three: true }),
  boundary('src/world', modules('sim', 'render', 'input', 'ui'), { three: true }),
  boundary('src/sim', modules('render', 'input', 'ui'), { three: true }),
  boundary('src/render', modules('input', 'ui')),
  boundary('src/input', modules('geo', 'world', 'render', 'ui'), { three: true }),
  boundary('src/ui', [], { three: true }),
  boundary('tools/map-builder', modules('render', 'ui')),
);
