import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const start = client.indexOf('function octoObserveActivityEnd(');
const source = client.slice(start, client.indexOf('function Pbe(', start));
assert.ok(start > 0 && source.length < 2000);

function harness(width = 0) {
  let callback, disconnected = false, stopped = false, next = 0;
  const frames = new Map(), listeners = new Map(), positions = [];
  const element = { clientWidth: width, scrollWidth: 1000, firstElementChild: {}, left: 0,
    get scrollLeft() { return this.left; },
    set scrollLeft(value) { this.left = Math.max(0, Math.min(value, this.scrollWidth - this.clientWidth)); },
  };
  const observe = runInNewContext(source + ';octoObserveActivityEnd', {
    requestAnimationFrame(fn) { frames.set(++next, fn); return next; },
    cancelAnimationFrame(id) { frames.delete(id); },
    ResizeObserver: class { constructor(fn) { callback = fn; } observe() {} disconnect() { disconnected = true; } },
    window: { addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key) },
  });
  const dispose = observe(element, position => positions.push(position));
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  return { element, positions, flush, resize() { callback(); flush(); }, dispose,
    get disconnected() { return disconnected; }, listeners, frames };
}

test('activity always ends with today and its real metrics in the bottom-right cell', () => {
  const component = client.slice(client.indexOf('function Pbe('));
  const datesStart = component.indexOf('()=>{if(!e)return[];');
  const datesEnd = component.indexOf('},[e]),l=', datesStart);
  assert.ok(datesStart > 0 && datesEnd > datesStart);
  const buildDates = component.slice(datesStart, datesEnd + 1);
  function day(value) {
    const date = new Date(value + 'T12:00:00Z');
    return {
      add(count) { const next = new Date(date); next.setUTCDate(next.getUTCDate() + count); return day(next.toISOString().slice(0, 10)); },
      subtract(count) { return this.add(-count); },
      format() { return date.toISOString().slice(0, 10).replaceAll('-', ''); },
    };
  }
  for (const today of ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2024-02-29', '2027-01-01']) {
    const metrics = { date: today.replaceAll('-', ''), request_count: { raw: 42 } };
    const cells = runInNewContext('(' + buildDates + ')()', { e: [metrics], Ibe: { default: () => day(today) } });
    assert.equal(cells.length, 54 * 7);
    assert.equal(cells.at(-1).dateStr, metrics.date, today);
    assert.equal(cells.at(-1).formatted, metrics);
    assert.equal((cells.length - 1) % 7, 6, 'today occupies the bottom row');
    assert.equal(Math.floor((cells.length - 1) / 7), 53, 'today occupies the rightmost column');
    for (let index = 0; index < cells.length; index++) {
      assert.equal(cells[index].dateStr, day(today).subtract(377 - index).format());
      if (index < cells.length - 1) assert.equal(cells[index].formatted, null);
    }
  }
});

test('activity waits for visible width and aligns to newest dates after hidden preload', () => {
  const h = harness(); h.flush();
  assert.equal(h.positions.length, 0);
  h.element.clientWidth = 732; h.resize();
  assert.equal(h.element.scrollLeft, 268);
  assert.equal(h.positions.at(-1).atEnd, true);
  h.element.scrollLeft = 0; h.flush();
  assert.equal(h.element.scrollLeft, 0, 'manual history browsing stays untouched without resizing');
  h.element.clientWidth = 614; h.resize();
  assert.equal(h.element.scrollLeft, 386);
  h.dispose();
  assert.equal(h.disconnected, true);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.frames.size, 0);
});

test('activity observer cleans up queued work and resets on panel reopen', () => {
  const h = harness(732);
  h.dispose(); h.flush();
  assert.equal(h.positions.length, 1);
  const reopened = harness(732);
  assert.equal(reopened.element.scrollLeft, 268);
  reopened.dispose();
  assert.ok(client.includes('return octoObserveActivityEnd(r.current,position=>s(previous=>previous.atStart===position.atStart&&previous.atEnd===position.atEnd?previous:position))},[c,active])'));
  assert.ok(client.includes('"data-date":e.dateStr'));
});
