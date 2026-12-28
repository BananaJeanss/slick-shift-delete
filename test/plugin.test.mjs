import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distFile = path.join(root, 'dist', 'ShiftDelete.js');
const userFile = path.join(root, 'dist', 'ShiftDelete.user.js');
const source = await readFile(distFile, 'utf8');
const userscript = await readFile(userFile, 'utf8');

const CHANNEL = 'C123';
const TS = '1700000000.000100';
const SELF = 'U1';

class StubSlickPlugin {
  static settings = {};
  constructor(api, config) {
    this.api = api;
    this.config = config;
  }
  start() {}
  log() {}
}

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) listener({ type, ...event });
    },
  };
}

const modifiers = (key) => ({
  shiftKey: key === 'shift',
  altKey: key === 'alt',
  ctrlKey: key === 'control',
  metaKey: key === 'meta',
});

function fakeElement(tag, ownerDocument) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    attributes: {},
    children: [],
    parentElement: null,
    listeners: new Map(),
    innerHTML: '',
    style: {},
    ownerDocument,
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    addEventListener(type, listener) {
      let set = this.listeners.get(type);
      if (!set) this.listeners.set(type, (set = new Set()));
      set.add(listener);
    },
    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    },
    appendChild(child) {
      if (child.parentElement) child.remove();
      this.children.push(child);
      child.parentElement = this;
      return child;
    },
    insertBefore(child, reference) {
      if (child.parentElement) child.remove();
      const index = this.children.indexOf(reference);
      if (index < 0) return this.appendChild(child);
      this.children.splice(index, 0, child);
      child.parentElement = this;
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      const index = this.parentElement.children.indexOf(this);
      if (index >= 0) this.parentElement.children.splice(index, 1);
      this.parentElement = null;
    },
    get lastElementChild() {
      return this.children.at(-1) ?? null;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    querySelectorAll(selector) {
      const out = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (selector.startsWith('.') && String(child.className).split(/\s+/).includes(selector.slice(1))) {
            out.push(child);
          } else if (
            selector.startsWith('[data-qa="') &&
            child.getAttribute('data-qa') === selector.slice(10, -2)
          ) {
            out.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return out;
    },
    click() {
      for (const listener of [...(this.listeners.get('click') ?? [])]) {
        listener({ preventDefault() {}, stopPropagation() {} });
      }
    },
  };
  return el;
}

function fakeToolbarHost() {
  const doc = {
    createElement: (tag) => fakeElement(tag, doc),
    createElementNS: (_namespace, tag) => fakeElement(tag, doc),
  };
  const host = fakeElement('span', doc);
  const toolbar = fakeElement('div', doc);
  toolbar.className = 'c-message_actions__container c-message__actions';
  const group = fakeElement('div', doc);
  group.className = 'c-message_actions__group';
  group.setAttribute('data-qa', 'message-actions');
  const more = fakeElement('button', doc);
  more.setAttribute('data-qa', 'more_message_actions');
  group.appendChild(more);
  toolbar.appendChild(group);
  host.appendChild(toolbar);
  return { host, toolbar, group, more };
}

function fixture(t, options = {}) {
  const dispatched = [];
  const calls = [];
  const closed = [];
  const logs = [];
  const styles = [];
  const panels = [];
  const savedSettings = [];
  const providers = [];
  const patches = new Map();
  const pendingEffects = [];
  let effectCleanups = [];
  const fallback = options.toolbarApi === false;
  const win = eventTarget();
  const doc = { ...eventTarget(), defaultView: win, hidden: false };
  let storeUses = 0;

  class Store {
    constructor(value) {
      this.value = value;
    }
    get = () => this.value;
    set = (value) => {
      this.value = value;
    };
    use = () => {
      storeUses++;
      return this.value;
    };
  }

  const currentUserId =
    options.currentUserId === null ? undefined : (options.currentUserId ?? SELF);
  const messages = options.messages ?? {
    [CHANNEL]: { [TS]: { user: options.messageUser ?? SELF } },
  };
  const state = { bootData: { user_id: currentUserId }, messages };
  const api = {
    Store,
    signal: new AbortController().signal,
    onDocument() {
      return () => {};
    },
    setStyle(css, key) {
      styles.push({ css, key });
    },
    settings: {
      panel(render) {
        panels.push(render);
        return () => {};
      },
      set(key, value) {
        savedSettings.push({ key, value });
        return Promise.resolve();
      },
    },
    patchComponent(name, replace) {
      patches.set(typeof name === 'string' ? name : (name.displayName ?? ''), replace);
      return () => {};
    },
    menu: fallback
      ? { addMessageActions: () => () => {} }
      : {
          addToolbarActions(provider) {
            providers.push(provider);
            return () => {};
          },
        },
    members: {
      getCurrentMemberId: () => currentUserId,
    },
    redux: {
      getStore: () => ({ getState: () => state }),
      dispatchThunk(name, args) {
        dispatched.push({ name, args });
        return options.dispatch ? options.dispatch() : Promise.resolve();
      },
    },
  };

  const queue = [];
  const React = {
    createElement: (type, props, ...children) => {
      const nextProps = {
        ...(props ?? {}),
        ...(children.length ? { children: children.length === 1 ? children[0] : children } : {}),
      };
      if (fallback && type === 'span' && nextProps.ref && options.fallbackHost) {
        nextProps.ref.current = options.fallbackHost;
      }
      return { type, props: nextProps };
    },
    useRef: (initial) => ({ current: initial }),
    useLayoutEffect: (effect) => {
      pendingEffects.push(effect);
    },
  };
  new Function('globalThis', 'document', source)({ __slickPlugins: queue, React }, doc);
  assert.equal(queue.length, 1, 'plugin file must push exactly one factory');
  const PluginClass = queue[0](() => ({ __esModule: true, SlickPlugin: StubSlickPlugin }));
  assert.equal(typeof PluginClass, 'function');

  const plugin = new PluginClass(api, options.config ?? {});
  plugin.log = (...args) => logs.push(args);
  plugin.start();

  const original = (event, action, ...rest) => {
    calls.push([event, action, ...rest]);
    return 'delegated';
  };
  const props = {
    channelId: CHANNEL,
    ts: TS,
    onSelectAction: original,
    onTriggerClose: (event) => closed.push(event),
    ...options.props,
  };
  const render = (name, nextProps) => {
    const patch = patches.get(name);
    assert.ok(patch, `plugin should patch ${name}`);
    for (const cleanup of effectCleanups.splice(0)) cleanup?.();
    const rendered = patch(original)(nextProps);
    let element = rendered;
    if (element?.type === 'span') {
      const child = Array.isArray(element.props?.children)
        ? element.props.children.find((node) => node?.type === original)
        : element.props?.children;
      if (child?.type === original) element = child;
    }
    assert.equal(element.type, original);
    for (const effect of pendingEffects.splice(0)) {
      const cleanup = effect();
      if (typeof cleanup === 'function') effectCleanups.push(cleanup);
    }
    return element.props;
  };
  const provider = providers[0];
  if (!fallback) assert.ok(provider, 'plugin should register a toolbar action provider');
  return {
    Plugin: PluginClass,
    plugin,
    dispatched,
    calls,
    closed,
    logs,
    styles,
    panels,
    savedSettings,
    patches,
    window: win,
    provider,
    storeUses: () => storeUses,
    renderMenu: (nextProps = props) => render('MAMenu', nextProps),
    renderToolbar: (nextProps = {}) => render('MessageActions', nextProps),
  };
}

test('plugin metadata and build artifacts are valid', async (t) => {
  const f = fixture(t);
  assert.equal(f.Plugin.id, 'ShiftDelete');
  assert.equal(f.Plugin.pluginName, 'Shift Delete');
  assert.equal(f.Plugin.category, 'messages');
  assert.equal(f.Plugin.defaultEnabled, true);
  assert.deepEqual(f.Plugin.requiredAPIs, ['members', 'menu', 'redux']);
  assert.deepEqual(f.Plugin.liveSettings, ['key']);
  assert.equal(f.Plugin.settings.key.type, 'text');
  assert.equal(f.Plugin.settings.key.hidden, true);
  assert.equal(f.Plugin.settings.key.default, 'shift');
  assert.equal(f.panels.length, 1);

  const [firstLine] = source.split('\n', 1);
  assert.ok(firstLine.startsWith('// slick-plugin '));
  const meta = JSON.parse(firstLine.slice('// slick-plugin '.length));
  assert.deepEqual(meta, {
    id: f.Plugin.id,
    name: f.Plugin.pluginName,
    description: f.Plugin.description,
  });
  assert.deepEqual([...source.matchAll(/require\((['"])(.*?)\1\)/g)].map((match) => match[2]), ['$slick']);

  assert.match(userscript, /^\/\/ ==UserScript==\n/);
  assert.match(userscript, /^\/\/ @name Slick: Shift Delete$/m);
  assert.match(userscript, /^\/\/ @namespace slick-plugin\/ShiftDelete$/m);
  assert.match(userscript, /^\/\/ @match https:\/\/app\.slack\.com\/client$/m);
  assert.match(userscript, /^\/\/ @match https:\/\/app\.slack\.com\/client\/\*$/m);
  assert.match(userscript, /^\/\/ ==\/UserScript==$/m);
});

test('uses Slack’s destructive color for the quick delete button', (t) => {
  const f = fixture(t);
  const style = f.styles.find((entry) => entry.css.includes('[data-qa="slick_shift_delete"]'));
  assert.ok(style);
  assert.match(style.css, /var\(--dt_color-content-imp\)/);
  assert.match(style.css, /button\[data-qa="slick_shift_delete"\] path/);
  assert.match(style.css, /fill:\s*var\(--dt_color-content-imp\)/);
});

test('a normal Delete click still runs Slack’s confirmation path', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
  const event = modifiers(null);
  const action = { id: 'delete_message' };
  const context = { channelId: CHANNEL, ts: TS };

  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('Shift + Delete deletes through Slack’s thunk and closes the menu', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
  const event = modifiers('shift');
  const action = { id: 'delete_message', uiElement: 609 };
  const context = { channelId: CHANNEL, ts: TS, rollup: undefined };

  assert.equal(onSelectAction(event, action, context), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.closed, [event]);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);
});

test('accepts an arbitrary key for the menu shortcut', (t) => {
  const f = fixture(t, { config: { key: '4' } });
  const { onSelectAction } = f.renderMenu();
  const context = { channelId: CHANNEL, ts: TS };

  f.window.dispatch('keydown', { key: '4', code: 'Digit4' });
  assert.equal(onSelectAction(modifiers(null), { id: 'delete_message' }, context), true);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);

  f.window.dispatch('keyup', { key: '4', code: 'Digit4' });
  const event = modifiers(null);
  const action = { id: 'delete_message' };
  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
});

test('does not change other message actions', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
  const event = modifiers('shift');
  const action = { id: 'edit_message' };
  const context = { channelId: CHANNEL, ts: TS };

  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('uses menu context, accepts data-qa, and passes sorted rollup timestamps', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
  const context = {
    channelId: 'CCTX',
    ts: '2.3',
    rollup: {
      first: { timestamps: ['3', '1'] },
      second: { timestamps: ['2', '', 'bad'] },
      empty: {},
      broken: { timestamps: 'nope' },
    },
  };

  assert.equal(onSelectAction(modifiers('shift'), { 'data-qa': 'delete_message' }, context), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: 'CCTX',
        ts: '2.3',
        deleteThread: false,
        rollupTimestamps: ['1', '2', '3', 'bad'],
      },
    },
  ]);
});

test('falls back to menu props when context fields are missing', (t) => {
  const f = fixture(t, { props: { rollup: { first: { timestamps: ['2', '1'] } } } });
  const { onSelectAction } = f.renderMenu();

  assert.equal(onSelectAction(modifiers('shift'), { id: 'delete_message' }, {}), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: ['1', '2'],
      },
    },
  ]);
});

test('delegates when the message channel or timestamp is missing', (t) => {
  const f = fixture(t, { props: { channelId: '', ts: undefined } });
  const { onSelectAction } = f.renderMenu();
  const event = modifiers('shift');
  const action = { id: 'delete_message' };

  assert.equal(onSelectAction(event, action, {}), 'delegated');
  assert.deepEqual(f.calls, [[event, action, {}]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('delegates safely when no original onSelectAction is supplied', (t) => {
  const f = fixture(t, { props: { onSelectAction: undefined } });
  const { onSelectAction } = f.renderMenu();

  assert.equal(onSelectAction(modifiers(null), { id: 'delete_message' }, {}), undefined);
  assert.deepEqual(f.dispatched, []);
  assert.equal(onSelectAction(modifiers('shift'), { id: 'delete_message' }, {}), true);
  assert.equal(f.dispatched.length, 1);
});

test('logs a failed delete instead of becoming an unhandled rejection', async (t) => {
  const f = fixture(t, { dispatch: () => Promise.reject(new Error('boom')) });
  const { onSelectAction } = f.renderMenu();

  assert.equal(onSelectAction(modifiers('shift'), { id: 'delete_message' }, {}), true);
  assert.equal(f.dispatched.length, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.logs.length, 1);
  assert.equal(f.logs[0][0], 'could not delete message');
  assert.match(String(f.logs[0][1]), /boom/);
});

test('patches MAMenu and keeps MessageActions subscribed to held state', (t) => {
  const f = fixture(t);
  assert.deepEqual([...f.patches.keys()].toSorted(), ['MAMenu', 'MessageActions']);
  const props = f.renderToolbar({ messageContainerType: 'Channel', marker: 1 });
  assert.equal(props.marker, 1);
  assert.ok(f.storeUses() > 0);
});

test('adds a trash quick action only while the modifier is held', (t) => {
  const f = fixture(t);
  const context = { channelId: CHANNEL, ts: TS };
  assert.deepEqual(f.provider(context), []);

  f.window.dispatch('keydown', modifiers('shift'));
  const actions = f.provider(context);
  assert.equal(actions.length, 1);
  assert.deepEqual(
    { id: actions[0].id, name: actions[0].name, icon: actions[0].icon },
    { id: 'slick_shift_delete', name: 'Delete message', icon: 'trash' },
  );
  actions[0].onSelect();
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);

  f.window.dispatch('keyup', modifiers(null));
  assert.deepEqual(f.provider(context), []);
});

test('uses the configured modifier key for menu and quick delete', (t) => {
  const f = fixture(t, { config: { key: 'alt' } });
  const context = { channelId: CHANNEL, ts: TS };

  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider(context), []);
  f.window.dispatch('keydown', modifiers('alt'));
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('keyup', modifiers(null));
  assert.deepEqual(f.provider(context), []);
  f.window.dispatch('pointermove', modifiers('alt'));
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('blur');
  assert.deepEqual(f.provider(context), []);

  const { onSelectAction } = f.renderMenu();
  const action = { id: 'delete_message' };
  assert.equal(onSelectAction(modifiers('shift'), action, context), 'delegated');
  assert.equal(f.dispatched.length, 0);
  assert.equal(onSelectAction(modifiers('alt'), action, context), true);
  assert.equal(f.dispatched.length, 1);
});

test('shows the quick action while an arbitrary key is held', (t) => {
  const f = fixture(t, { config: { key: '4' } });
  const context = { channelId: CHANNEL, ts: TS };
  assert.deepEqual(f.provider(context), []);

  f.window.dispatch('keydown', { key: '4', code: 'Digit4' });
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('pointermove', modifiers(null));
  assert.equal(f.provider(context).length, 1);

  f.window.dispatch('keyup', { key: '4', code: 'Digit4' });
  assert.deepEqual(f.provider(context), []);
  f.window.dispatch('keydown', { key: '!', code: 'Digit4', shiftKey: true });
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('keyup', { key: '!', code: 'Digit4', shiftKey: true });
  assert.deepEqual(f.provider(context), []);
});

test('hides the quick action for other people’s messages', (t) => {
  const f = fixture(t, { messageUser: 'U2' });
  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider({ channelId: CHANNEL, ts: TS }), []);
});

test('hides the quick action when the message is not loaded', (t) => {
  const f = fixture(t, { messages: {} });
  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider({ channelId: CHANNEL, ts: TS }), []);
});

test('hides the quick action when the current user is unknown', (t) => {
  const f = fixture(t, { currentUserId: null });
  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider({ channelId: CHANNEL, ts: TS }), []);
});

test('resets held state when the key setting changes', (t) => {
  const f = fixture(t);
  const context = { channelId: CHANNEL, ts: TS };
  f.window.dispatch('keydown', modifiers('shift'));
  assert.equal(f.provider(context).length, 1);
  f.plugin.onSettingsChange();
  assert.deepEqual(f.provider(context), []);
});

test('falls back to an injected quick button on older builds without addToolbarActions', (t) => {
  const dom = fakeToolbarHost();
  const f = fixture(t, { toolbarApi: false, fallbackHost: dom.host });
  assert.deepEqual([...f.patches.keys()].toSorted(), ['MAMenu', 'MessageActions']);

  f.window.dispatch('keydown', modifiers('shift'));
  f.renderToolbar({ channelId: CHANNEL, ts: TS, userId: 'U2', currentUserId: SELF, marker: 1 });
  assert.equal(dom.toolbar.querySelector('[data-qa="slick_shift_delete"]'), null);

  f.renderToolbar({ channelId: CHANNEL, ts: TS, userId: SELF, currentUserId: SELF, marker: 1 });
  const button = dom.toolbar.querySelector('[data-qa="slick_shift_delete"]');
  assert.ok(button);
  assert.equal(button.getAttribute('aria-label'), 'Delete message');
  assert.equal(button.style.color, 'var(--dt_color-content-imp)');
  assert.equal(button.children[0].style.color, 'var(--dt_color-content-imp)');
  assert.ok(dom.group.children.indexOf(button.parentElement) < dom.group.children.indexOf(dom.more));

  button.click();
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);

  f.window.dispatch('keyup', modifiers(null));
  f.renderToolbar({ channelId: CHANNEL, ts: TS, userId: SELF, currentUserId: SELF, marker: 1 });
  assert.equal(dom.toolbar.querySelector('[data-qa="slick_shift_delete"]'), null);
});
