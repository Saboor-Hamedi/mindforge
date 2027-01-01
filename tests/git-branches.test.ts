import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLocalNameFromRemoteBranch,
  parseGitBranchesOutput,
} from '../src/features/git/gitCommitGraph';

test('parseGitBranchesOutput parses git branch -a output and separates local and remote branches', () => {
  const sample = [
    '* master',
    '  remotes/origin/HEAD -> origin/master',
    '  remotes/origin/feature/inline-editor',
    '  remotes/origin/master',
    '  remotes/origin/mind-forge-polish',
    '  remotes/origin/neovim-engine',
  ].join('\n');

  const parsed = parseGitBranchesOutput(sample, 'master');
  assert.deepEqual(parsed.localBranches, ['master']);
  assert.deepEqual(parsed.remoteBranches, [
    'origin/feature/inline-editor',
    'origin/mind-forge-polish',
    'origin/neovim-engine',
  ]);
});

test('parseGitBranchesOutput parses git for-each-ref output and puts active branch first', () => {
  const sample = [
    'refs/heads/develop',
    'refs/heads/master',
    'refs/remotes/origin/HEAD',
    'refs/remotes/origin/develop',
    'refs/remotes/origin/feature/inline-editor',
    'refs/remotes/origin/master',
    'refs/remotes/origin/mind-forge-polish',
    'refs/remotes/origin/neovim-engine',
    'refs/remotes/upstream/master',
  ].join('\n');

  const parsed = parseGitBranchesOutput(sample, 'master');
  assert.deepEqual(parsed.localBranches, ['master', 'develop']);
  assert.deepEqual(parsed.remoteBranches, [
    'origin/feature/inline-editor',
    'origin/mind-forge-polish',
    'origin/neovim-engine',
    'upstream/master',
  ]);
});

test('getLocalNameFromRemoteBranch strips remote prefix cleanly including slashes in branch name', () => {
  assert.equal(getLocalNameFromRemoteBranch('origin/feature/inline-editor'), 'feature/inline-editor');
  assert.equal(getLocalNameFromRemoteBranch('remotes/origin/mind-forge-polish'), 'mind-forge-polish');
  assert.equal(getLocalNameFromRemoteBranch('refs/remotes/origin/neovim-engine'), 'neovim-engine');
  assert.equal(getLocalNameFromRemoteBranch('master'), 'master');
});
