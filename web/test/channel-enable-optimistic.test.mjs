import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// Toggling a channel used to only invalidate the stats query, so the switch kept
// showing the old state until the refetch came back. The mutation now writes the
// new value into the cache in onMutate and rolls back in onError.
const source = readFileSync(new URL('../src/api/channel.ts', import.meta.url), 'utf8');

function enableChannelBlock() {
  const start = source.indexOf('export function useEnableChannel()');
  assert.ok(start !== -1, 'useEnableChannel must exist');
  // Take the function body up to the next top-level export.
  const rest = source.slice(start);
  const end = rest.indexOf('\nexport ', 1);
  return end === -1 ? rest : rest.slice(0, end);
}

test('enabling a channel updates the cache before the request resolves', () => {
  const block = enableChannelBlock();
  assert.match(block, /onMutate:/, 'the mutation needs an optimistic step');
  assert.match(block, /cancelQueries\(\{ queryKey: channelStatsQueryOptions\.queryKey \}\)/,
    'in-flight stats requests must be cancelled so they cannot overwrite the optimistic value');
  assert.match(block, /setQueryData<ChannelStats\[\] \| undefined>\(channelStatsQueryOptions\.queryKey/,
    'the optimistic value must land in the same cache the list reads');
  assert.match(block, /row\.channel_id === data\.id \? \{ \.\.\.row, enabled: data\.enabled \}/,
    'only the toggled channel changes');
});

test('a failed toggle rolls the cache back', () => {
  const block = enableChannelBlock();
  assert.match(block, /onError:/, 'the mutation needs a rollback step');
  assert.match(block, /setQueryData\(channelStatsQueryOptions\.queryKey, context\.previous\)/,
    'rollback must restore the snapshot captured in onMutate');
  assert.match(block, /return \{ previous \}/, 'onMutate must return the snapshot for rollback');
});

test('the successful path still refreshes dependent queries', () => {
  const block = enableChannelBlock();
  assert.match(block, /invalidateQueries\(\{ queryKey: \['channels'\] \}\)/);
  assert.match(block, /invalidateQueries\(\{ queryKey: groupListQueryOptions\.queryKey \}\)/,
    'group member availability changes when a channel is toggled');
});
