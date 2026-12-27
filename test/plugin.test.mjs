import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distFile = path.join(root, 'dist', 'ShiftDelete.js');
const userFile = path.join(root, 'dist', 'ShiftDelete.user.js');

let source;

class StubSlickPlugin {
  static settings = {};
  constructor(api, config) {
    this.api = api;
    this.config = config;
    this.logs = [];
  }
  start() {}
  log(...args) {
    this.logs.push(args);
  }
}

async function createHarness({ dispatchResult } = {}) {
  source ??= await readFile(distFile, 'utf8');
  const queue = [];
  const React = { createElement: (type, props) => ({ type, props }) };
  new Function('globalThis', source)({ __slickPlugins: queue, React });
  assert.equal(queue.length, 1, 'plugin file must push exactly one factory');
  const PluginClass = queue[0](() => ({ __esModule: true, SlickPlugin: StubSlickPlugin }));
  assert.equal(typeof PluginClass, 'function');

  const dispatched = [];
  let patch;
  const api = {
    patchComponent(matcher, replacer) {
      patch = { matcher, replacer };
      return () => {};
    },
    redux: {
      dispatchThunk(name, args) {
        dispatched.push({ name, args });
        return dispatchResult ? dispatchResult() : Promise.resolve();
      },
    },
  };
  const plugin = new PluginClass(api, { enabled: true });
  plugin.start();
  assert.equal(patch?.matcher, 'MAMenu');

  const Original = function Original() {};
  const Wrapped = patch.replacer(Original);
  const render = (props) => {
    const element = Wrapped(props);
    assert.equal(element.type, Original);
    return element.props;
  };
  return { PluginClass, plugin, dispatched, render };
}

function makeProps(overrides = {}) {
  const nativeCalls = [];
  const closed = [];
  const props = {
    channelId: 'C123',
    ts: '1700000000.000100',
    onSelectAction(event, action, ...rest) {
      nativeCalls.push([event, action, ...rest]);
      return false;
    },
    onTriggerClose(event) {
      closed.push(event);
    },
    ...overrides,
  };
  return { props, nativeCalls, closed };
}

test('plugin metadata and build artifacts are valid', async () => {
  const { PluginClass } = await createHarness();
  assert.equal(PluginClass.id, 'ShiftDelete');
  assert.equal(PluginClass.pluginName, 'Shift Delete');
  assert.equal(PluginClass.category, 'messages');
  assert.equal(PluginClass.defaultEnabled, true);
  assert.deepEqual(PluginClass.requiredAPIs, ['redux']);
  assert.match(PluginClass.description, /Shift/);

  const js = await readFile(distFile, 'utf8');
  const user = await readFile(userFile, 'utf8');
  const [firstLine] = js.split('\n', 1);
  assert.ok(firstLine.startsWith('// slick-plugin '));
  const meta = JSON.parse(firstLine.slice('// slick-plugin '.length));
  assert.deepEqual(meta, {
    id: PluginClass.id,
    name: PluginClass.pluginName,
    description: PluginClass.description,
  });
  assert.deepEqual([...js.matchAll(/require\((['"])(.*?)\1\)/g)].map((match) => match[2]), ['$slick']);

  assert.match(user, /^\/\/ ==UserScript==\n/);
  assert.match(user, /^\/\/ @name Slick: Shift Delete$/m);
  assert.match(user, /^\/\/ @namespace slick-plugin\/ShiftDelete$/m);
  assert.match(user, /^\/\/ @match https:\/\/app\.slack\.com\/client$/m);
  assert.match(user, /^\/\/ @match https:\/\/app\.slack\.com\/client\/\*$/m);
  assert.match(user, /^\/\/ ==\/UserScript==$/m);
});

test('a normal Delete click still runs Slack’s confirmation path', async () => {
  const { dispatched, render } = await createHarness();
  const { props, nativeCalls, closed } = makeProps();
  const rendered = render(props);
  const event = { shiftKey: false };
  const action = { id: 'delete_message' };
  const context = { channelId: 'C123', ts: '1700000000.000100' };

  assert.equal(rendered.onSelectAction(event, action, context), false);
  assert.deepEqual(nativeCalls, [[event, action, context]]);
  assert.equal(dispatched.length, 0);
  assert.equal(closed.length, 0);
});

test('Shift + Delete deletes through Slack’s thunk and closes the menu', async () => {
  const { dispatched, render } = await createHarness();
  const { props, nativeCalls, closed } = makeProps();
  const rendered = render(props);
  const event = { shiftKey: true };
  const action = { id: 'delete_message', uiElement: 609 };
  const context = { channelId: 'C123', ts: '1700000000.000100', rollup: undefined };

  assert.equal(rendered.onSelectAction(event, action, context), true);
  assert.equal(nativeCalls.length, 0);
  assert.deepEqual(closed, [event]);
  assert.deepEqual(dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: 'C123',
        ts: '1700000000.000100',
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);
});

test('Shift does not change any other message action', async () => {
  const { dispatched, render } = await createHarness();
  const { props, nativeCalls, closed } = makeProps();
  const rendered = render(props);
  const event = { shiftKey: true };
  const action = { id: 'edit_message' };
  const context = { channelId: 'C123', ts: '1700000000.000100' };

  assert.equal(rendered.onSelectAction(event, action, context), false);
  assert.deepEqual(nativeCalls, [[event, action, context]]);
  assert.equal(dispatched.length, 0);
  assert.equal(closed.length, 0);
});

test('uses menu context, handles data-qa, and mirrors rollup timestamps', async () => {
  const { dispatched, render } = await createHarness();
  const { props, nativeCalls } = makeProps({ channelId: 'CPROP', ts: '0.1' });
  const rendered = render(props);
  const context = {
    channelId: 'CCTX',
    ts: '2.3',
    rollup: {
      first: { timestamps: ['3', '1'] },
      second: { timestamps: ['2'] },
      empty: {},
    },
  };

  assert.equal(rendered.onSelectAction({ shiftKey: true }, { 'data-qa': 'delete_message' }, context), true);
  assert.equal(nativeCalls.length, 0);
  assert.deepEqual(dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: 'CCTX',
        ts: '2.3',
        deleteThread: false,
        rollupTimestamps: ['1', '2', '3'],
      },
    },
  ]);
});

test('falls back to MAMenu props when context fields are missing', async () => {
  const { dispatched, render } = await createHarness();
  const { props, nativeCalls } = makeProps();
  const rendered = render(props);

  assert.equal(rendered.onSelectAction({ shiftKey: true }, { id: 'delete_message' }, {}), true);
  assert.equal(nativeCalls.length, 0);
  assert.deepEqual(dispatched[0].args, {
    channelId: 'C123',
    ts: '1700000000.000100',
    deleteThread: false,
    rollupTimestamps: [],
  });
});

test('delegates when the message channel or timestamp is missing', async () => {
  const { dispatched, render } = await createHarness();
  const { props, nativeCalls, closed } = makeProps({ channelId: '', ts: undefined });
  const rendered = render(props);
  const event = { shiftKey: true };
  const action = { id: 'delete_message' };

  assert.equal(rendered.onSelectAction(event, action, {}), false);
  assert.deepEqual(nativeCalls, [[event, action, {}]]);
  assert.equal(dispatched.length, 0);
  assert.equal(closed.length, 0);
});

test('delegates safely when no original onSelectAction is supplied', async () => {
  const { dispatched, render } = await createHarness();
  const { props } = makeProps({ onSelectAction: undefined });
  const rendered = render(props);

  assert.equal(rendered.onSelectAction({ shiftKey: false }, { id: 'delete_message' }, {}), undefined);
  assert.equal(dispatched.length, 0);
  assert.equal(rendered.onSelectAction({ shiftKey: true }, { id: 'delete_message' }, {}), true);
  assert.equal(dispatched.length, 1);
});

test('a rejected delete is logged instead of becoming an unhandled rejection', async () => {
  const { plugin, dispatched, render } = await createHarness({
    dispatchResult: () => Promise.reject(new Error('boom')),
  });
  const { props } = makeProps();
  const rendered = render(props);

  assert.equal(rendered.onSelectAction({ shiftKey: true }, { id: 'delete_message' }, {}), true);
  assert.equal(dispatched.length, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(plugin.logs.length, 1);
  assert.equal(plugin.logs[0][0], 'shift delete failed');
  assert.match(String(plugin.logs[0][1]), /boom/);
});
