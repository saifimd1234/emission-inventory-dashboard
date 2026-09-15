/* Publishes the production build to the gh-pages branch, which GitHub Pages
   serves. Uses a throwaway worktree so dist/ stays free of git metadata. */
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, existsSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { stdio: 'inherit' });
const gitOut = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

if (!existsSync('dist/index.html')) {
  console.error('dist/ is empty — run `npm run build` first.');
  process.exit(1);
}

const wt = mkdtempSync(join(tmpdir(), 'ghpages-'));
rmSync(wt, { recursive: true, force: true });

try {
  git('worktree', 'add', '--quiet', wt, 'gh-pages');
  // Drop the old build so deleted files don't linger on the live site.
  for (const f of gitOut('-C', wt, 'ls-files').split('\n').filter(Boolean)) {
    rmSync(join(wt, f), { force: true });
  }
  cpSync('dist', wt, { recursive: true });
  git('-C', wt, 'add', '-A');
  const changed = gitOut('-C', wt, 'status', '--porcelain');
  if (!changed) {
    console.log('No changes to deploy.');
  } else {
    git('-C', wt, 'commit', '--quiet', '-m', `Deploy site build ${new Date().toISOString()}`);
    git('-C', wt, 'push', '--quiet', 'origin', 'gh-pages');
    console.log('Deployed → https://saifimd1234.github.io/emission-inventory-dashboard/');
  }
} finally {
  try { git('worktree', 'remove', '--force', wt); } catch {}
  rmSync(wt, { recursive: true, force: true });
}
