import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const start = client.indexOf('function T2e(');
const end = client.indexOf('return(0,V9.jsxs)', start);
assert.ok(start > 0 && end > start);
const source = client.slice(start, end) + 'return {values:[r,a,s],saved:[l.current,u.current,d.current],edit:[i,o,c],commit:f};}';
const keys = { ProxyURL: 'proxy_url', StatsSaveInterval: 'stats_save_interval', ModelFilter: 'model_filter' };
const settings = interval => Object.values(keys).map((key, index) => ({ key, value: ['', interval, 'model'][index] }));

function fixture(initial) {
  let data = initial, cursor = 0;
  const slots = [], layouts = [], saves = [], errors = [];
  const render = runInNewContext(source + ';T2e', {
    $g: () => key => key, $8: () => ({ data }), t5: keys,
    e5: () => ({ mutate(value, callbacks) { saves.push(value); callbacks.onSuccess(); } }),
    V: { success() {}, error(message) { errors.push(message); } },
    B9: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
        return [slots[index], value => { slots[index] = value; }];
      },
      useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
      useLayoutEffect(effect, deps) {
        const index = cursor++;
        if (!slots[index] || slots[index][0] !== deps[0]) { slots[index] = deps; layouts.push(effect); }
      },
    },
  });
  return {
    saves, errors, setData(next) { data = next; },
    render() { cursor = 0; return render(); },
    beforePaint() { for (const effect of layouts.splice(0)) effect(); },
  };
}

test('returning to settings renders cached numbers before effects and keeps saved baselines equal', () => {
  for (const interval of ['10', '25']) {
    const f = fixture(settings(interval)), view = f.render();
    assert.deepEqual(Array.from(view.values), ['', interval === '10' ? '' : interval, 'model']);
    assert.deepEqual(Array.from(view.saved), ['', interval, 'model']);
    view.commit(keys.StatsSaveInterval, view.values[1], view.saved[1]);
    assert.equal(f.saves.length, 0);
  }
});

test('newly loaded settings synchronize before paint without queued microtasks', () => {
  const f = fixture(undefined); f.render(); f.beforePaint();
  f.setData(settings('10')); f.render(); f.beforePaint();
  assert.equal(f.render().values[1], '');
  assert.equal(f.render().saved[1], '10');
});

test('editing survives ordinary rerenders and blur saves the edited interval once', () => {
  const f = fixture(settings('10')); f.render(); f.beforePaint();
  f.render().edit[1]('15');
  const view = f.render(); assert.equal(view.values[1], '15');
  view.commit(keys.StatsSaveInterval, view.values[1], view.saved[1]);
  const saved = f.render(); assert.equal(saved.saved[1], '15');
  saved.commit(keys.StatsSaveInterval, saved.values[1], saved.saved[1]);
  assert.equal(f.saves.length, 1);
  assert.equal(f.saves[0].key, keys.StatsSaveInterval);
  assert.equal(f.saves[0].value, '15');
});

test('blank restores default 10 and explicit 10 returns to placeholder display', () => {
  for (const input of ['', '   ', '10']) {
    const f = fixture(settings('25')); f.render(); f.beforePaint();
    f.render().edit[1](input);
    const view = f.render(); view.commit(keys.StatsSaveInterval, view.values[1], view.saved[1]);
    assert.equal(f.saves[0].value, '10');
    assert.equal(f.render().values[1], '');
    assert.equal(f.render().saved[1], '10');
  }
});

test('interval accepts integer boundaries and rejects out of range or fractional values', () => {
  for (const input of ['1', '1440']) {
    const f = fixture(settings('10')); const view = f.render();
    view.commit(keys.StatsSaveInterval, input, view.saved[1]);
    assert.equal(f.saves[0].value, input);
  }
  for (const input of ['0', '-1', '1441', '1.5', 'NaN', 'Infinity']) {
    const f = fixture(settings('10')); const view = f.render();
    view.commit(keys.StatsSaveInterval, input, view.saved[1]);
    assert.equal(f.saves.length, 0, input);
    assert.deepEqual(f.errors, ['statsSaveInterval.invalid']);
  }
  const invalidNumber = fixture(settings('25'));
  invalidNumber.render().commit(keys.StatsSaveInterval, '', '25', true);
  assert.equal(invalidNumber.saves.length, 0, 'bad numeric input must not reset the default');
  assert.deepEqual(invalidNumber.errors, ['statsSaveInterval.invalid']);
  assert.ok(client.includes('placeholder:`默认10，支持1-1440`'));
  assert.ok(client.includes('min:1,max:1440,step:1,disabled:!t||n.isPending'));
});
