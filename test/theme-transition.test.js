import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const source = client.match(/function octoResolveSweepGeometry[\s\S]*?(?=function QUe\()/)?.[0];
assert.ok(source, 'expected theme transition helpers in lib/client.js');

function createMockElement(tagName = 'DIV') {
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  const animations = [];
  const el = {
    tagName,
    style: {},
    dataset: {},
    scrollTop: 0,
    scrollLeft: 0,
    value: '',
    inert: false,
    removed: false,
    children,
    animations,
    get className() { return [...classes].join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get childElementCount() { return children.length; },
    get firstElementChild() { return children[0] ?? null; },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : !!force;
        if (next) classes.add(c); else classes.delete(c);
      },
      has(c) { return classes.has(c); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      child.parent = el;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parent = el;
      const idx = children.indexOf(ref);
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      nodes.forEach((n) => el.appendChild(n));
    },
    remove() {
      el.removed = true;
      if (el.parent) {
        const idx = el.parent.children.indexOf(el);
        if (idx >= 0) el.parent.children.splice(idx, 1);
      }
    },
    querySelectorAll(sel) {
      const all = [];
      const walk = (node) => {
        for (const ch of node.children) {
          all.push(ch);
          walk(ch);
        }
      };
      walk(el);
      if (sel === '*') throw new Error('must not call querySelectorAll("*") on full DOM tree');
      if (sel === '[class*="overflow-"]') return all.filter((n) => n.className.includes('overflow-'));
      if (sel === 'input,textarea') return all.filter((n) => n.tagName === 'INPUT' || n.tagName === 'TEXTAREA');
      if (sel.startsWith('linearGradient[id]')) return all.filter((n) => n.getAttribute('id'));
      if (sel.includes('url(#')) {
        return all.filter((n) => ['fill', 'stroke', 'clip-path', 'mask', 'filter'].some((a) => (n.getAttribute(a) || '').includes('url(#')));
      }
      return [];
    },
    querySelector(sel) {
      const all = [];
      const walk = (node) => {
        for (const ch of node.children) {
          all.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return all.find((n) => sel.startsWith('.') && n.classList.has(sel.slice(1))) ?? null;
    },
    cloneNode(deep) {
      const copy = createMockElement(el.tagName);
      copy.className = el.className;
      copy.style = { ...el.style };
      for (const [k, v] of attrs) copy.setAttribute(k, v);
      if (deep) {
        for (const ch of children) copy.appendChild(ch.cloneNode(true));
      }
      return copy;
    },
    animate(keyframes, options) {
      let resolveFinished;
      const finished = new Promise((r) => { resolveFinished = r; });
      let canceled = false;
      const anim = {
        keyframes,
        options,
        finished,
        cancel() { canceled = true; resolveFinished(); },
        finish() { resolveFinished(); },
        get canceled() { return canceled; },
      };
      animations.push(anim);
      return anim;
    },
    get offsetWidth() { return 1000; },
  };
  return el;
}

function createHarness({
  reducedMotion = false,
  visible = true,
  rect = { left: 200, top: 48, width: 1000, height: 700 },
  computedOpacity = '1',
} = {}) {
  const shadowRoot = createMockElement('SHADOW');
  const appRoot = createMockElement('DIV');
  appRoot.className = 'octo-root';
  appRoot.getBoundingClientRect = () => rect;

  const scroller = createMockElement('DIV');
  scroller.className = 'overflow-y-auto overflow-x-auto';
  scroller.scrollTop = 240;
  scroller.scrollLeft = 180;
  const grad = createMockElement('LINEARGRADIENT');
  grad.setAttribute('id', 'fillMetric-1');
  const area = createMockElement('PATH');
  area.setAttribute('fill', 'url(#fillMetric-1)');
  const input = createMockElement('INPUT');
  input.value = 'http://127.0.0.1:7897';
  const portal = createMockElement('DIV');
  portal.className = 'octo-portal';
  portal.appendChild(createMockElement('DIV'));

  scroller.appendChild(grad);
  scroller.appendChild(area);
  scroller.appendChild(input);
  appRoot.appendChild(scroller);
  appRoot.appendChild(portal);
  shadowRoot.appendChild(appRoot);

  const rafQueue = [];
  let nextRafId = 1;

  const sandbox = {
    document: { createElement: (tag) => createMockElement(tag.toUpperCase()) },
    window: { matchMedia: () => ({ matches: reducedMotion }) },
    getComputedStyle: () => ({ opacity: computedOpacity }),
    requestAnimationFrame(cb) {
      const entry = { id: nextRafId++, cb, canceled: false };
      rafQueue.push(entry);
      return entry.id;
    },
    cancelAnimationFrame(id) {
      const entry = rafQueue.find((r) => r.id === id);
      if (entry) entry.canceled = true;
    },
    Yt: () => appRoot,
    Xt: () => shadowRoot,
    octoVisible: visible,
  };

  const exports = runInNewContext(
    `${source}\n({ resolve: octoResolveSweepGeometry, cloneFrozen: octoCloneFrozenRoot, run: octoRunThemeTransition, stop: octoStopThemeFx, subs: octoThemeSettleSubs })`,
    sandbox,
  );

  const flushRaf = () => {
    const next = rafQueue.find((r) => !r.canceled && !r.ran);
    assert.ok(next, 'expected pending requestAnimationFrame');
    next.ran = true;
    next.cb();
  };

  return { ...exports, shadowRoot, appRoot, rafQueue, flushRaf };
}

test('clones frozen snapshot without full-tree querySelectorAll("*") while syncing scroll, inputs, and SVG IDs', () => {
  const { cloneFrozen, appRoot } = createHarness();
  const ghost = cloneFrozen(appRoot);

  assert.equal(ghost.classList.has('octo-ghost-layer'), true);
  assert.equal(ghost.inert, true);
  assert.equal(ghost.children[0].scrollTop, 240);
  assert.equal(ghost.children[0].scrollLeft, 180);
  assert.equal(ghost.children[0].children[2].value, 'http://127.0.0.1:7897');
  assert.equal(ghost.children[1].children.length, 0);
  const newGradId = ghost.children[0].children[0].getAttribute('id');
  assert.notEqual(newGradId, 'fillMetric-1');
  assert.equal(ghost.children[0].children[1].getAttribute('fill'), `url(#${newGradId})`);
});

test('dissolves via pure compositor opacity + translate3d sheen with zero clip-path masks', async () => {
  const h = createHarness();
  const events = [];
  h.subs.add((mode) => events.push(`settled:${mode}`));

  h.run({
    toDark: true,
    origin: { x: 278, y: 96 },
    commitState: () => events.push('state'),
    commitDom: () => { h.appRoot.classList.add('dark'); events.push('dom'); },
    persist: () => events.push('persist'),
    onDone: () => events.push('done'),
  });

  assert.equal(h.appRoot.style.opacity, '.001');
  assert.deepEqual(events, ['state', 'dom', 'settled:dark']);

  h.flushRaf();
  assert.equal(h.appRoot.style.opacity, '');
  assert.equal(h.appRoot.animations.length, 1);
  // Pure opacity animation — never uses clip-path (avoids Skia 4096px path atlas & widget mask contention)
  assert.deepEqual(JSON.parse(JSON.stringify(h.appRoot.animations[0].keyframes)), [{ opacity: 0 }, { opacity: 1 }]);

  // Sheen band uses constant-scale translate3d only
  assert.equal(h.shadowRoot.children.length, 3);
  const sheenWrap = h.shadowRoot.children[2];
  assert.equal(sheenWrap.className, 'octo-sheen-wrap');
  const sheenAnim = sheenWrap.children[0].animations[0];
  assert.ok(sheenAnim.keyframes.every((kf) => !String(kf.transform).includes('scale(')));

  h.appRoot.animations[0].finish();
  await new Promise((r) => setImmediate(r));

  assert.equal(h.shadowRoot.children.length, 1);
  assert.deepEqual(events, ['state', 'dom', 'settled:dark', 'persist', 'done']);
});

test('preserves mid-flight opacity smoothly on rapid repeat toggles without flashing', async () => {
  const h = createHarness({ computedOpacity: '0.58' });

  h.run({ toDark: true, origin: { x: 278, y: 96 }, commitDom: () => h.appRoot.classList.add('dark') });
  h.flushRaf();
  const firstAnim = h.appRoot.animations[0];

  h.run({ toDark: false, origin: { x: 244, y: 96 }, commitDom: () => h.appRoot.classList.remove('dark') });
  assert.equal(firstAnim.canceled, true);
  assert.equal(h.shadowRoot.children[0].children[1].style.opacity, '0.58');

  h.flushRaf();
  h.appRoot.animations[1].finish();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.shadowRoot.children.length, 1);
});

test('skips sheen sweep and runs short opacity dissolve under prefers-reduced-motion', async () => {
  const h = createHarness({ reducedMotion: true });
  h.run({ toDark: true, commitDom: () => h.appRoot.classList.add('dark') });
  h.flushRaf();

  assert.equal(h.shadowRoot.children.length, 2); // ghostStack + appRoot only, no sheenWrap
  assert.equal(h.appRoot.animations[0].options.duration, 180);

  h.appRoot.animations[0].finish();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.shadowRoot.children.length, 1);
});

test('scopes dialogs and backdrops inside octopus panel instead of escaping to full window', () => {
  assert.equal(client.includes('fixed inset-0'), false);
  assert.match(client, /octo-dialog-backdrop absolute inset-0/);
  assert.match(client, /octo-dialog-wrap absolute inset-0/);
  // Keep panel bounds without overriding the upstream desktop dialog width.
  assert.match(client, /\.octo-dialog-wrap>\[role=dialog\]\{max-height:100%\}/);
  assert.ok(client.includes('[class~="md:max-w-3xl"]{max-width:48rem}'));
  assert.equal(/cqw|cqh/.test(client), false);
  assert.match(client, /relative cursor-pointer outline-none/);
  assert.match(client, /\.octo-theme-dock\{display:flex;align-items:center;justify-content:center;height:4\.25rem\}/);
  assert.match(client, /\.octo-page-header\{margin-block:\.75rem\}/);
  assert.match(client, /\.octo-setting-cols\{margin-bottom:-1rem\}/);
  assert.match(client, /octo-log-card rounded-3xl border border-border bg-card w-full text-left cursor-pointer outline-none/);
  // Log rows share one layoutId with the log dialog, mirroring the channel card morph.
  assert.match(client, /layoutId:`dialog-log-\$\{e\.id\}`/);
  assert.match(client, /r=`log-\$\{o\?o\.id:`none`\}`/);
  assert.match(client, /expanded: log\.id === detailId/);
  // Log card error text reuses the shared error box format (title only, compact variant), not an ad-hoc single line.
  assert.match(client, /className:`octo-err-box octo-err-box-compact`,children:\(0,\$\.jsxs\)\(`p`,\{className:`octo-err-title`/);
  assert.match(client, /\.octo-err-box\.octo-err-box-compact\{padding:\.375rem \.625rem;gap:0;border-radius:\.75rem\}/);
  // Credential inputs save on Enter (same action as the ✔ button) instead of submitting the outer form.
  const enterSave = /onKeyDown:e=>\{if\(e\.key!==`Enter`\)return;e\.preventDefault\(\),e\.stopPropagation\(\),s\.name\.trim\(\)&&u\(p\)\}/g;
  assert.equal((client.match(enterSave) || []).length, 2);
  // Channel form submits on Enter (same as the footer 保存 button) except inside the credential editor row.
  assert.match(client, /\(0,p0\.jsxs\)\(`form`,\{onKeyDownCapture:e=>/);
  assert.match(client, /onKeyDown:e=>\{if\(e\.defaultPrevented\|\|e\.key!==`Enter`/);
  assert.match(client, /closest\(`\[data-octo-key-editor\]`\)/);
  assert.match(client, /"data-octo-key-editor":``/);
  // The four step panels share one Enter-to-save handler that submits the channel form.
  assert.match(client, /className:`flex-1 min-w-0 flex flex-col min-h-0`,onKeyDown:e=>\{/);
  assert.match(client, /closest\(`form`\)/);
  // Channel detail action icons: roomier spacing and in-app tooltips (not native title).
  assert.match(client, /"data-share-exclude":!0,className:`flex shrink-0 items-center gap-1\.5`/);
  assert.match(client, /tip:statsText\(`share`\),className:`size-7`/);
  assert.match(client, /tip:statsText\(`edit`\),className:`size-7`/);
  assert.match(client, /tip:statsText\(`delete`\),className:`size-7 hover:text-destructive`/);
  // Tooltips must stack above the dialog overlay, otherwise the backdrop blur fuzzes them.
  assert.match(client, /\[data-slot=tooltip-content\]\{z-index:90!important\}/);
  assert.match(client, /\.octo-dialog-backdrop,\.octo-dialog-wrap\{z-index:70\}/);
  // Icon buttons release focus after a pointer click so their tooltip does not stay open.
  assert.match(client, /function Q1\(\{tip:e,asChild:t,className:n,onClick:oc,\.\.\.r\}\)/);
  assert.match(client, /e\.detail>0&&e\.currentTarget&&e\.currentTarget\.blur&&e\.currentTarget\.blur\(\)/);
  // Dialog autofocus skips tooltip triggers so opening a dialog does not pop a tooltip.
  assert.match(client, /e\.closest\(`\[data-slot="tooltip-trigger"\]`\)/);
  // Tooltips must stack above the dialog overlay, otherwise the backdrop blur fuzzes them.
  assert.match(client, /\[data-slot=tooltip-content\]\{z-index:90!important\}/);
  assert.match(client, /\.octo-dialog-backdrop,\.octo-dialog-wrap\{z-index:70\}/);
  // Icon buttons release focus after a pointer click so their tooltip does not stay open.
  assert.match(client, /function Q1\(\{tip:e,asChild:t,className:n,onClick:oc,\.\.\.r\}\)/);
  assert.match(client, /e\.detail>0&&e\.currentTarget&&e\.currentTarget\.blur&&e\.currentTarget\.blur\(\)/);
  // Dialog autofocus skips tooltip triggers so opening a dialog does not pop a tooltip.
  assert.match(client, /e\.closest\(`\[data-slot="tooltip-trigger"\]`\)/);
  // Escape inside the channel editor returns to the stats view instead of closing the whole dialog.
  assert.match(client, /document\.addEventListener\(`keydown`,e,!0\)/);
  assert.match(client, /e\.preventDefault\(\),e\.stopPropagation\(\),t\(\)\};return document\.addEventListener/);
  // Dark mode sidebar active & hover pills use restrained translucent sage tones rather than saturated green fills.
  assert.match(client, /--sidebar-primary:oklch\(38\.5% \.044 150\.5\);--sidebar-primary-foreground:oklch\(87% \.085 147\);--sidebar-accent:oklch\(31\.8% \.028 153\)/);
  assert.match(client, /\.octo-root\.dark \.octo-nav-active-pill\{/);
  assert.match(client, /\.octo-root\.dark \.octo-nav-hover-pill\{/);
});

