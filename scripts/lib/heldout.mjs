// Held-out set: file layout, issue-key prefixes and integrity checks shared by bundling and scoring.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = new URL('../../', import.meta.url);
export const GOLD_COMMIT = '9832449';
const read = (path) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));

// "trailhead-mobile" -> "TM". Keys look like TM-3.
export const prefixOf = (slug) => slug.split('-').map((w) => w[0].toUpperCase()).join('');
export const slugs = () => readdirSync(new URL('data/heldout/dataset/', ROOT)).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
export const dataset = (slug) => read(`data/heldout/dataset/${slug}.json`);
export const gold = (slug) => read(`data/heldout/gold/${slug}.labels.json`);

// The frozen pipeline must match freeze.json, and the dataset and gold labels the approved commit.
export function verifyIntegrity() {
  const freeze = read('data/heldout/freeze.json');
  const changed = Object.entries(freeze.files).filter(([f, h]) => createHash('sha256').update(readFileSync(new URL(f, ROOT))).digest('hex') !== h);
  if (changed.length) throw new Error(`Frozen files changed: ${changed.map(([f]) => f).join(', ')}`);
  try {
    execFileSync(process.env.GIT ?? '/usr/bin/git', ['diff', '--quiet', GOLD_COMMIT, '--', 'data/heldout/dataset', 'data/heldout/gold'], { cwd: fileURLToPath(ROOT), stdio: 'ignore' });
  } catch {
    throw new Error(`Held-out dataset or gold labels differ from commit ${GOLD_COMMIT}.`);
  }
  return { tag: freeze.tag, frozenFiles: Object.keys(freeze.files).length, goldCommit: GOLD_COMMIT };
}
