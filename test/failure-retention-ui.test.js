import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function cardSource() {
  const from = client.indexOf('function OctopusFailureArchiveRetentionCard(');
  const to = client.indexOf('var W9,', from);
  assert.ok(from > 0 && to > from, 'the failure archive card should exist in client.js');
  return client.slice(from, to);
}

function card() {
  const hooks = [], effects = [], saved = [], notices = [];
  let cursor = 0, rows = [{ key: 'failure_archive_retention_days', value: '7' }], failure = false;
  const node = (component, props) => ({ ...props, component });
  const render = runInNewContext(cardSource() + ';OctopusFailureArchiveRetentionCard', {
    $g: () => key => key,
    $8: () => ({ data: rows }),
    e5: () => ({
      isPending: false,
      mutate(value, callbacks) { saved.push(value); failure ? callbacks.onError(Error('failed')) : callbacks.onSuccess(); callbacks.onSettled(); },
    }),
    octoFailureArchiveReact: {
      useState(initial) { const index = cursor++; hooks[index] ??= { value: initial }; return [hooks[index].value, value => { hooks[index].value = value; }]; },
      useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
      useId() { cursor++; return 'failure-archive'; },
      useEffect(callback, deps) { const index = cursor++; if (hooks[index]?.deps?.[0] !== deps[0]) { hooks[index] = { deps }; effects.push(callback); } },
    },
    W9: { jsx: node, jsxs: node }, M1: 'input', cse: 'icon',
    V: { success: value => notices.push(value) },
  });
  const find = (tree, predicate) => {
    if (!tree || typeof tree !== 'object') return undefined;
    if (Array.isArray(tree)) { for (const child of tree) { const hit = find(child, predicate); if (hit) return hit; } return undefined; }
    return predicate(tree) ? tree : find(tree.children, predicate);
  };
  const draw = () => { cursor = 0; const tree = render(); effects.splice(0).forEach(effect => effect()); return tree; };
  return {
    draw, saved, notices,
    input: () => find(draw(), tree => tree.component === 'input'),
    paragraph: id => find(draw(), tree => tree.component === 'p' && tree.id === id),
    fail(value) { failure = value; },
    rows(value) { rows = value; },
  };
}

test('the card defaults to a blank 7-day field with a persistent explanation', () => {
  const c = card();
  c.draw();
  assert.equal(c.input().value, '');
  assert.equal(c.input().type, 'number');
  assert.equal(c.input().min, 1);
  assert.equal(c.input().max, 365);
  assert.equal(c.input().step, 1);
  assert.equal(c.input().placeholder, 'log.failureArchive.hint');
  assert.equal(c.input()['aria-invalid'], false);
  assert.equal(c.input()['aria-describedby'], 'failure-archive-description');
  const description = c.paragraph('failure-archive-description');
  assert.equal(description.children, 'log.failureArchive.description');
  assert.equal(description.className, 'text-sm text-muted-foreground');
  c.input().onBlur();
  assert.equal(c.saved.length, 0, 'a blank default never triggers a save or an error');
  assert.equal(c.input()['aria-invalid'], false);
});

test('values outside 1-365 are rejected without saving', () => {
  const c = card();
  c.draw();
  for (const value of ['0', '366', '-1', '2.5', 'bad']) {
    c.input().onChange({ target: { value } });
    c.input().onBlur();
    assert.equal(c.saved.length, 0);
    assert.equal(c.input()['aria-invalid'], true);
    assert.equal(c.input()['aria-describedby'], 'failure-archive-error failure-archive-description');
    const error = c.paragraph('failure-archive-error');
    assert.equal(error.children, 'log.failureArchive.invalid');
    assert.equal(error.className, 'sr-only', 'validation text is announced, not stacked below the field');
    assert.equal(error.role, 'alert');
  }
  c.input().onChange({ target: { value: '1' } });
  c.input().onBlur();
  assert.deepEqual(JSON.parse(JSON.stringify(c.saved)), [{ key: 'failure_archive_retention_days', value: '1' }]);
  assert.equal(c.input()['aria-invalid'], false);
  assert.equal(c.input()['aria-describedby'], 'failure-archive-description');
});

test('Enter saves once, blur does not repeat it and a failed save can be retried', () => {
  const c = card();
  c.draw();
  c.input().onChange({ target: { value: '30' } });
  let prevented = false;
  c.input().onKeyDown({ key: 'Enter', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(JSON.parse(JSON.stringify(c.saved)), [{ key: 'failure_archive_retention_days', value: '30' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(c.notices)), ['saved']);
  c.input().onBlur();
  assert.equal(c.saved.length, 1, 'an unchanged value is not saved twice');
  c.fail(true);
  c.input().onChange({ target: { value: '45' } });
  c.input().onBlur();
  assert.equal(c.input()['aria-invalid'], true);
  assert.equal(c.paragraph('failure-archive-error').children, 'log.failureArchive.saveFailed');
  c.fail(false);
  c.input().onBlur();
  assert.equal(c.saved.length, 3);
  assert.equal(c.input()['aria-invalid'], false);
});

test('blank falls back to 7 days and saved values stay visible', () => {
  const c = card();
  c.rows([{ key: 'failure_archive_retention_days', value: '30' }]);
  c.draw();
  assert.equal(c.input().value, '30');
  c.input().onChange({ target: { value: '' } });
  c.input().onBlur();
  assert.deepEqual(JSON.parse(JSON.stringify(c.saved)), [{ key: 'failure_archive_retention_days', value: '7' }]);
  assert.equal(c.input().value, '');
  c.input().onBlur();
  assert.equal(c.saved.length, 1, 'the restored default is not saved repeatedly');
  c.input().onChange({ target: { value: '7' } });
  c.input().onBlur();
  assert.equal(c.input().value, '');
  assert.equal(c.saved.length, 1, 'an explicit 7 shares the blank default display');
  c.input().onChange({ target: { value: '365' } });
  c.input().onBlur();
  assert.equal(c.input().value, '365');
  assert.equal(c.saved.at(-1).value, '365');
});

test('the field stays disabled until settings load', () => {
  const c = card();
  c.rows(undefined);
  c.draw();
  assert.equal(c.input().disabled, true);
  c.input().onBlur();
  assert.equal(c.saved.length, 0, 'commit is a no-op without settings');
});

test('the archive control is a separate card that leaves log retention untouched', () => {
  const logFrom = client.indexOf('function k2e(){');
  const logCard = client.slice(logFrom, client.indexOf('\n}\n', logFrom) + 3);
  assert.ok(logCard.includes('log_retention_limit'), 'the log-count component keeps its own setting');
  assert.equal(logCard.includes('failure_archive_retention_days'), false, 'the log-count component is not modified by this feature');
  assert.equal(client.slice(0, client.indexOf('function OctopusFailureArchiveRetentionCard(')).includes('failure_archive_retention_days'), false, 'nothing outside the new card references the new setting');
  assert.equal(client.slice(client.indexOf('var W9,', logFrom)).split('failure_archive_retention_days').length - 1, 0, 'the new setting is only read and written by its own card');
  assert.ok(client.includes('(0,q9.jsx)(k2e,{}),(0,q9.jsx)(OctopusFailureArchiveRetentionCard,{})'), 'the new card renders next to log settings');
  assert.ok(cardSource().includes('min:1,max:365'), 'the input advertises its bounds');
});

test('all three locales explain failures only, UTC retention and log clearing', () => {
  const entries = [...client.matchAll(/failureArchive:\{title:`([^`]+)`,label:`([^`]+)`,hint:`([^`]+)`,invalid:`([^`]+)`,saveFailed:`[^`]+`,description:`([^`]+)`\}/g)]
    .map(match => match.slice(1));
  assert.equal(entries.length, 3, 'simplified, traditional and English copy all exist');
  const copy = Object.fromEntries(entries.map(([title, label, hint, invalid, description]) => [title, { label, hint, invalid, description }]));

  assert.ok(copy['失败归档']);
  assert.equal(copy['失败归档'].label, '失败归档保留天数');
  assert.match(copy['失败归档'].hint, /默认7/);
  assert.match(copy['失败归档'].hint, /365/);
  assert.match(copy['失败归档'].invalid, /1–365/);
  assert.match(copy['失败归档'].description, /仅保存最终失败/);
  assert.match(copy['失败归档'].description, /UTC/);
  assert.match(copy['失败归档'].description, /当天计入保留天数/);
  assert.match(copy['失败归档'].description, /立即删除过期文件/);
  assert.match(copy['失败归档'].description, /无法恢复/);
  assert.match(copy['失败归档'].description, /清空历史日志不影响失败归档/);

  assert.ok(copy['失敗歸檔']);
  assert.equal(copy['失敗歸檔'].label, '失敗歸檔保留天數');
  assert.match(copy['失敗歸檔'].hint, /預設7/);
  assert.match(copy['失敗歸檔'].hint, /365/);
  assert.match(copy['失敗歸檔'].description, /僅保存最終失敗/);
  assert.match(copy['失敗歸檔'].description, /當天計入保留天數/);
  assert.match(copy['失敗歸檔'].description, /立即刪除過期檔案/);
  assert.match(copy['失敗歸檔'].description, /無法復原/);
  assert.match(copy['失敗歸檔'].description, /清空歷史日誌不影響失敗歸檔/);

  assert.ok(copy['Failure archive']);
  assert.match(copy['Failure archive'].hint, /Default 7/);
  assert.match(copy['Failure archive'].hint, /365/);
  assert.match(copy['Failure archive'].invalid, /1 to 365/);
  assert.match(copy['Failure archive'].description, /Only final failures/);
  assert.match(copy['Failure archive'].description, /UTC date/);
  assert.match(copy['Failure archive'].description, /today counted as the first day/);
  assert.match(copy['Failure archive'].description, /deletes expired files immediately/);
  assert.match(copy['Failure archive'].description, /cannot be undone/);
  assert.match(copy['Failure archive'].description, /does not affect the failure archive/);
});
