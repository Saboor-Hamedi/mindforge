/**
 * @file tests/explorer-header-footer.test.ts
 * @description Unit tests for the partitioned ExplorerHeader, ExplorerFooter,
 * ExplorerChrome barrel re-exports, and project label formatting helper.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ExplorerHeader,
  ExplorerSubHeader,
  ExplorerViewSwitcher,
} from '../src/features/explorer/ExplorerHeader';
import {
  ExplorerFooter,
  ExplorerMetadataFooter,
  getExplorerProjectLabel,
} from '../src/features/explorer/ExplorerFooter';
import * as ExplorerChrome from '../src/features/explorer/ExplorerChrome';

test('getExplorerProjectLabel resolves Windows, POSIX, trailing-slash, and empty paths cleanly', () => {
  assert.equal(getExplorerProjectLabel('a:\\rust\\mindforge'), 'mindforge');
  assert.equal(getExplorerProjectLabel('/Users/dev/projects/mindforge/'), 'mindforge');
  assert.equal(getExplorerProjectLabel('mindforge'), 'mindforge');
  assert.equal(getExplorerProjectLabel(''), 'No project');
  assert.equal(getExplorerProjectLabel(undefined), 'No project');
  assert.equal(getExplorerProjectLabel(null), 'No project');
});

test('ExplorerHeader and ExplorerFooter are cleanly exported and re-exported from ExplorerChrome', () => {
  assert.ok(ExplorerHeader);
  assert.ok(ExplorerViewSwitcher);
  assert.ok(ExplorerSubHeader);
  assert.ok(ExplorerFooter);
  assert.equal(ExplorerMetadataFooter, ExplorerFooter);

  assert.equal(ExplorerChrome.ExplorerHeader, ExplorerHeader);
  assert.equal(ExplorerChrome.ExplorerViewSwitcher, ExplorerViewSwitcher);
  assert.equal(ExplorerChrome.ExplorerSubHeader, ExplorerSubHeader);
  assert.equal(ExplorerChrome.ExplorerFooter, ExplorerFooter);
  assert.equal(ExplorerChrome.ExplorerMetadataFooter, ExplorerFooter);
  assert.equal(ExplorerChrome.getExplorerProjectLabel, getExplorerProjectLabel);
});
