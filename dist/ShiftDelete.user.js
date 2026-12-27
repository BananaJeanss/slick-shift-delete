// ==UserScript==
// @name Slick: Shift Delete
// @namespace slick-plugin/ShiftDelete
// @description Hold Shift while clicking Delete message to delete it without Slack’s confirmation dialog, like in Discord.
// @match https://app.slack.com/client
// @match https://app.slack.com/client/*
// @run-at document-start
// @inject-into page
// @grant none
// @noframes
// ==/UserScript==
(globalThis.__slickPlugins ??= []).push((require) => {
  const { SlickPlugin } = require('$slick');

  const DELETE_MESSAGE = 'delete_message';

  function isDeleteAction(action) {
    return Boolean(action) && (action.id === DELETE_MESSAGE || action['data-qa'] === DELETE_MESSAGE);
  }

  function rollupTimestamps(rollup) {
    if (!rollup || typeof rollup !== 'object') return [];
    return Object.values(rollup)
      .flatMap((entry) => (Array.isArray(entry?.timestamps) ? entry.timestamps : []))
      .filter(Boolean)
      .sort();
  }

  class ShiftDelete extends SlickPlugin {
    static id = 'ShiftDelete';
    static pluginName = 'Shift Delete';
    static description =
      'Hold Shift while clicking Delete message to delete it without Slack’s confirmation dialog, like in Discord.';
    static category = 'messages';
    static defaultEnabled = true;
    static settings = {};
    static requiredAPIs = ['redux'];

    start() {
      const React = globalThis.React;
      this.api.patchComponent('MAMenu', (Original) => (props) => {
        const native = props.onSelectAction;
        const onSelectAction = (event, action, ...rest) => {
          // Slack's MAMenu calls onSelectAction(event, { id }, context). A truthy
          // return suppresses its built-in handler, which opens the confirm dialog.
          if (event?.shiftKey && isDeleteAction(action)) {
            const context = rest[0] ?? {};
            const channelId = context.channelId ?? props.channelId;
            const ts = context.ts ?? props.ts;
            if (channelId && ts) {
              // Same thunk the confirmation dialog runs on Delete, with the same
              // rollup timestamp handling as its onGo.
              const pending = this.api.redux.dispatchThunk('animateAndDeleteMessageApi', {
                channelId,
                ts,
                deleteThread: false,
                rollupTimestamps: rollupTimestamps(context.rollup ?? props.rollup),
              });
              pending?.catch?.((error) => this.log('shift delete failed', error));
              props.onTriggerClose?.(event);
              return true;
            }
          }
          return native?.(event, action, ...rest);
        };
        return React.createElement(Original, { ...props, onSelectAction });
      });
    }
  }

  return ShiftDelete;
});
