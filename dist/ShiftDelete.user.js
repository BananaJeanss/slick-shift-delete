// ==UserScript==
// @name Slick: Shift Delete
// @namespace slick-plugin/ShiftDelete
// @description Hold a key while clicking Delete, or use the trash button in the message toolbar, to skip Slack’s confirmation dialog.
// @match https://app.slack.com/client
// @match https://app.slack.com/client/*
// @run-at document-start
// @inject-into page
// @grant none
// @noframes
// ==/UserScript==
(globalThis.__slickPlugins ??= []).push((require) => {
  const { SlickPlugin } = require('$slick');

  const DELETE_ACTION = 'delete_message';
  const QUICK_DELETE_ACTION = 'slick_shift_delete';
  const QUICK_DELETE_CSS =
    'button[data-qa="slick_shift_delete"], button[data-qa="slick_shift_delete"] svg, button[data-qa="slick_shift_delete"] path { color: var(--dt_color-content-imp) !important; } ' +
    'button[data-qa="slick_shift_delete"] path { fill: var(--dt_color-content-imp) !important; }';

  function resolveModifier(value) {
    return value === 'alt' || value === 'control' || value === 'meta' ? value : 'shift';
  }

  function isModifierHeld(event, key) {
    if (!event) return false;
    if (key === 'alt') return Boolean(event.altKey);
    if (key === 'control') return Boolean(event.ctrlKey);
    if (key === 'meta') return Boolean(event.metaKey);
    return Boolean(event.shiftKey);
  }

  function isDeleteAction(action) {
    return Boolean(action) && (action.id === DELETE_ACTION || action['data-qa'] === DELETE_ACTION);
  }

  function rollupTimestamps(rollup) {
    if (!rollup || typeof rollup !== 'object') return [];
    return Object.values(rollup)
      .flatMap((entry) => (Array.isArray(entry?.timestamps) ? entry.timestamps : []))
      .filter((timestamp) => typeof timestamp === 'string' && timestamp.length > 0)
      .toSorted();
  }

  function isOwnMessage(message, currentUserId) {
    return (
      typeof currentUserId === 'string' &&
      currentUserId.length > 0 &&
      !!message &&
      typeof message === 'object' &&
      message.user === currentUserId
    );
  }

  const messageActionsMatcher = {
    displayName: 'MessageActions',
    filter: (type) => typeof type?.prototype?.renderMessageActions === 'function',
  };

  class ShiftDelete extends SlickPlugin {
    static id = 'ShiftDelete';
    static pluginName = 'Shift Delete';
    static description =
      'Hold a key while clicking Delete, or use the trash button in the message toolbar, to skip Slack’s confirmation dialog.';
    static category = 'messages';
    static defaultEnabled = true;
    static liveSettings = ['key'];
    static settings = {
      key: {
        type: 'select',
        label: 'Modifier key',
        description: 'Hold this key to reveal the quick delete button and skip the delete confirmation.',
        default: 'shift',
        options: [
          { value: 'shift', label: 'Shift' },
          { value: 'alt', label: 'Alt / Option' },
          { value: 'control', label: 'Ctrl' },
          { value: 'meta', label: 'Cmd / Meta' },
        ],
      },
    };
    static requiredAPIs = ['members', 'menu', 'redux'];

    constructor(api, config) {
      super(api, config);
      this.held = new this.api.Store(false);
    }

    start() {
      const React = globalThis.React;
      this.watchDocument(document);
      this.api.onDocument((doc) => this.watchDocument(doc));
      if (typeof this.api.setStyle === 'function') this.api.setStyle(QUICK_DELETE_CSS, 'danger-color');
      if (typeof this.api.menu?.addToolbarActions === 'function') {
        this.api.menu.addToolbarActions((context) => this.toolbarActions(context));
        this.api.patchComponent(messageActionsMatcher, (Original) => (props) => {
          this.held.use();
          return React.createElement(Original, props);
        });
      } else {
        this.api.patchComponent(messageActionsMatcher, (Original) => (props) =>
          this.fallbackToolbar(React, Original, props),
        );
      }
      this.api.patchComponent('MAMenu', (Original) => (props) => {
        const native = props.onSelectAction;
        const onSelectAction = (event, action, ...rest) => {
          const context = rest[0] ?? {};
          if (isModifierHeld(event, resolveModifier(this.config.key)) && isDeleteAction(action)) {
            const channelId = context.channelId ?? props.channelId;
            const ts = context.ts ?? props.ts;
            if (channelId && ts) {
              this.deleteMessage({ channelId, ts, rollup: context.rollup ?? props.rollup });
              props.onTriggerClose?.(event);
              // Returning true makes MAMenu skip its own delete-confirmation handler.
              return true;
            }
          }
          return native?.(event, action, ...rest);
        };
        return React.createElement(Original, { ...props, onSelectAction });
      });
    }

    onSettingsChange() {
      if (this.held.get()) this.held.set(false);
    }

    toolbarActions({ channelId, ts }) {
      if (!this.held.get() || !channelId || !ts) return [];
      if (!isOwnMessage(this.messageAt(channelId, ts), this.api.members.getCurrentMemberId())) return [];
      return [
        {
          id: QUICK_DELETE_ACTION,
          name: 'Delete message',
          icon: 'trash',
          onSelect: () => this.deleteMessage({ channelId, ts }),
        },
      ];
    }

    // Slick before Build 181 has no addToolbarActions; add the button to the hover toolbar directly there.
    fallbackToolbar(React, Original, props) {
      this.held.use();
      const host = React.useRef(null);
      const currentUserId = props.currentUserId ?? this.api.members.getCurrentMemberId();
      const own = this.held.get() && isOwnMessage({ user: props.userId ?? props.msg?.user }, currentUserId);
      React.useLayoutEffect(() => {
        if (!own) return undefined;
        return this.mountFallbackButton(host.current, props);
      });
      return React.createElement(
        'span',
        { ref: host, style: { display: 'contents' } },
        React.createElement(Original, props),
      );
    }

    mountFallbackButton(host, props) {
      const toolbar = host?.querySelector?.('.c-message_actions__container');
      if (!toolbar || !props.channelId || !props.ts) return undefined;
      if (toolbar.querySelector?.(`[data-qa="${QUICK_DELETE_ACTION}"]`)) return undefined;
      const doc = toolbar.ownerDocument ?? document;
      const button = doc.createElement('button');
      button.type = 'button';
      button.className =
        'c-button-unstyled c-icon_button c-icon_button--size_smedium c-message_actions__button';
      button.setAttribute('data-qa', QUICK_DELETE_ACTION);
      button.setAttribute('aria-label', 'Delete message');
      button.title = 'Delete message';
      button.style.color = 'var(--dt_color-content-imp)';
      const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'c-icon c-icon--medium');
      icon.setAttribute('viewBox', '0 0 20 20');
      icon.setAttribute('aria-hidden', 'true');
      icon.style.color = 'var(--dt_color-content-imp)';
      icon.innerHTML =
        '<path fill="currentColor" d="M7.5 2h5l.5 1.5H16V5H4V3.5h3L7.5 2ZM5 6h10l-.7 11.1a1 1 0 0 1-1 .9H6.7a1 1 0 0 1-1-.9L5 6Zm3 2v7h1V8H8Zm3 0v7h1V8h-1Z"/>';
      button.appendChild(icon);
      const onClick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.deleteMessage({ channelId: props.channelId, ts: props.ts, rollup: props.rollup });
      };
      button.addEventListener('click', onClick);
      const holder = doc.createElement('div');
      holder.className = 'c-message_actions__overflow_item c-message_actions__overflow_item--button';
      holder.appendChild(button);
      const group = toolbar.querySelector('[data-qa="message-actions"]') ?? toolbar;
      const last = group.lastElementChild;
      if (last) group.insertBefore(holder, last);
      else group.appendChild(holder);
      return () => {
        button.removeEventListener('click', onClick);
        holder.remove();
      };
    }

    messageAt(channelId, ts) {
      return this.api.redux.getStore()?.getState()?.messages?.[channelId]?.[ts];
    }

    deleteMessage({ channelId, ts, rollup }) {
      // Payload matches what Slack's confirmation dialog sends for Delete.
      void this.api.redux
        .dispatchThunk('animateAndDeleteMessageApi', {
          channelId,
          ts,
          deleteThread: false,
          rollupTimestamps: rollupTimestamps(rollup),
        })
        .catch((error) => this.log('could not delete message', error));
    }

    watchDocument(doc) {
      const win = doc.defaultView;
      if (!win) return;
      const sync = (event) => {
        const next = isModifierHeld(event, resolveModifier(this.config.key));
        if (next !== this.held.get()) this.held.set(next);
      };
      const release = () => {
        if (this.held.get()) this.held.set(false);
      };
      const signal = this.api.signal;
      win.addEventListener('keydown', sync, { capture: true, signal });
      win.addEventListener('keyup', sync, { capture: true, signal });
      win.addEventListener('pointermove', sync, { capture: true, passive: true, signal });
      win.addEventListener('pointerdown', sync, { capture: true, passive: true, signal });
      win.addEventListener('blur', release, { signal });
      doc.addEventListener('visibilitychange', () => doc.hidden && release(), { signal });
    }
  }

  return ShiftDelete;
});
