// Deliberate failure, to test that the deployed /dev/ preview survives a broken dev branch.
// Reverted right after the test.
import test from 'node:test';
import assert from 'node:assert/strict';

test('deliberately broken dev build', () => {
  assert.fail('deliberate failure to test the dev preview restore');
});
