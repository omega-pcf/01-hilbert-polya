/**
 * The release configuration must LOAD at runtime, not merely type-check.
 *
 * `.release-it.ts` lives outside the tsconfig program, so a backtick template
 * in a hook — `...${version}` — sails through `tsc` and is EVALUATED when c12
 * imports the file: `version is not defined`, swallowed by release-it as
 * "Invalid configuration file at .release-it". release-it substitutes
 * `${version}` itself, and only in plain strings, exactly as the family's
 * `after:bump` hooks have always done. Importing the config here pulls it into
 * the program (tsc now sees it too) and fails loudly on either mistake.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the release-it configuration loads and its hooks keep ${version} literal', async () => {
  const mod = (await import('../../.release-it.js')) as {
    default: { hooks?: Record<string, string | string[]> };
  };
  const hooks = mod.default.hooks;
  assert.ok(hooks, 'the configuration exposes a hooks block');
  for (const name of ['before:github:release', 'after:release'] as const) {
    const entry = hooks[name];
    assert.ok(entry, `${name} guard is wired`);
    const command = Array.isArray(entry) ? entry[0] : entry;
    assert.ok(
      command.includes('${version}'),
      `${name} must keep \${version} literal for release-it to substitute`
    );
  }
});
