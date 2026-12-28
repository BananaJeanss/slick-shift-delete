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
  const DEFAULT_KEY = 'shift';
  const QUICK_DELETE_CSS =
    'button[data-qa="slick_shift_delete"], button[data-qa="slick_shift_delete"] svg, button[data-qa="slick_shift_delete"] path { color: var(--dt_color-content-imp) !important; } ' +
    'button[data-qa="slick_shift_delete"] path { fill: var(--dt_color-content-imp) !important; }';
  const SETTINGS_CSS = `
    .slick-sd-key-editor { display: flex; align-items: center; gap: 16px; padding: 14px 16px; }
    .slick-sd-key-text { flex: 1 1 auto; min-width: 0; }
    .slick-sd-key-title { font-weight: 700; line-height: 22px; }
    .slick-sd-key-hint { margin: 0; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
    .slick-sd-key-row { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; max-width: 100%; flex-wrap: wrap; }
    .slick-sd-key-button, .slick-sd-key-reset { height: 34px; padding: 0 12px; border-radius: 7px;
      border: 1px solid var(--dt_color-otl-ter, #fff2); background: none; color: inherit; cursor: pointer; font: inherit; font-size: 13px; }
    .slick-sd-key-button { display: inline-flex; align-items: center; justify-content: center; min-width: 96px; }
    .slick-sd-key-button:hover, .slick-sd-key-reset:hover { border-color: var(--dt_color-content-sec, #fff8); }
    .slick-sd-key-button[data-recording="true"] { border-color: var(--dt_color-content-hgl-1, #1d9bd1);
      box-shadow: 0 0 0 1px var(--dt_color-content-hgl-1, #1d9bd1); color: var(--dt_color-content-sec, inherit); }
    .slick-sd-key-button kbd { font: inherit; font-weight: 600; letter-spacing: .3px; }
  `;
  const STYLES = QUICK_DELETE_CSS + SETTINGS_CSS;
  const MODIFIER_KEYS = new Set(['shift', 'alt', 'control', 'meta']);
  const PUNCTUATION = {
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
  };
  const KEY_LABELS = {
    shift: 'Shift',
    alt: 'Alt / Option',
    control: 'Ctrl',
    meta: 'Cmd / Meta',
    Space: 'Space',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };

  function isModifierKey(key) {
    return MODIFIER_KEYS.has(key);
  }

  function normalizeKey(value) {
    if (typeof value !== 'string' || value.length === 0) return '';
    if (value === ' ' || value === 'Spacebar') return 'Space';
    if (value === 'OS') return 'meta';
    const lower = value.toLowerCase();
    if (isModifierKey(lower)) return lower;
    return value.length === 1 ? lower : value;
  }

  function resolveBinding(value) {
    return normalizeKey(value) || DEFAULT_KEY;
  }

  function keyFromCode(code) {
    const letter = /^Key([A-Z])$/.exec(code);
    if (letter) return letter[1].toLowerCase();
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(code);
    if (digit) return digit[1];
    if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    if (code === 'Space') return 'Space';
    if (code === 'Enter' || code === 'NumpadEnter') return 'Enter';
    if (code === 'Tab') return 'Tab';
    if (code === 'Backspace') return 'Backspace';
    if (code === 'Delete') return 'Delete';
    if (code === 'Escape') return 'Escape';
    if (/^Arrow(?:Up|Down|Left|Right)$/.test(code)) return code;
    return PUNCTUATION[code] ?? null;
  }

  function capturedKey(event) {
    if (
      event?.key === 'Shift' ||
      event?.key === 'Control' ||
      event?.key === 'Alt' ||
      event?.key === 'Meta' ||
      event?.key === 'OS'
    ) {
      return normalizeKey(event.key);
    }
    if (event?.code) {
      const fromCode = keyFromCode(event.code);
      if (fromCode) return fromCode;
    }
    const normalized = normalizeKey(event?.key);
    if (!normalized || normalized === 'Unidentified' || normalized === 'Dead' || normalized === 'Process') return null;
    return normalized;
  }

  function keyLabel(value) {
    const binding = resolveBinding(value);
    if (Object.hasOwn(KEY_LABELS, binding)) return KEY_LABELS[binding];
    return binding.length === 1 ? binding.toUpperCase() : binding;
  }

  function isModifierHeld(event, key) {
    if (!event) return false;
    if (key === 'alt') return Boolean(event.altKey);
    if (key === 'control') return Boolean(event.ctrlKey);
    if (key === 'meta') return Boolean(event.metaKey);
    return Boolean(event.shiftKey);
  }

  function isTriggerHeld(event, binding, held) {
    return isModifierKey(binding) ? isModifierHeld(event, binding) : held;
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

  function KeyEditor({ api, initialKey, onError }) {
    const React = globalThis.React;
    const [binding, setBinding] = React.useState(() => resolveBinding(initialKey));
    const [recording, setRecording] = React.useState(false);
    const buttonRef = React.useRef(null);

    React.useEffect(() => {
      if (recording) buttonRef.current?.focus?.();
    }, [recording]);

    const stop = () => setRecording(false);
    const save = async (next) => {
      const normalized = resolveBinding(next);
      const previous = binding;
      setBinding(normalized);
      try {
        await api.settings.set('key', normalized);
      } catch (error) {
        setBinding(previous);
        onError?.(error);
      }
    };

    return React.createElement(
      'div',
      { className: 'slick-settings__field slick-sd-key-editor' },
      React.createElement(
        'div',
        { className: 'slick-settings__field-text slick-sd-key-text' },
        React.createElement('div', { className: 'slick-settings__field-label slick-sd-key-title' }, 'Hold key'),
        React.createElement(
          'div',
          { className: 'slick-settings__field-description slick-sd-key-hint' },
          'Hold this key to reveal the quick delete button and skip Slack’s delete confirmation.',
        ),
        recording
          ? React.createElement(
              'div',
              { className: 'slick-settings__field-description slick-sd-key-hint' },
              'Press any key. Escape cancels.',
            )
          : null,
      ),
      React.createElement(
        'div',
        { className: 'slick-settings__field-control slick-sd-key-row' },
        React.createElement(
          'button',
          {
            ref: buttonRef,
            type: 'button',
            className: 'slick-sd-key-button',
            'data-recording': recording ? 'true' : 'false',
            'aria-label': recording
              ? 'Press any key. Escape cancels.'
              : `Hold key ${keyLabel(binding)}. Press to change.`,
            onClick: () => setRecording(true),
            onBlur: stop,
            onKeyDown: (event) => {
              if (!recording) return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === 'Escape') return stop();
              const next = capturedKey(event.nativeEvent);
              if (!next) return;
              stop();
              void save(next);
            },
            onKeyUp: (event) => {
              if (!recording) return;
              event.preventDefault();
              event.stopPropagation();
            },
          },
          recording ? 'Press a key…' : React.createElement('kbd', null, keyLabel(binding)),
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'slick-sd-key-reset',
            onClick: () => {
              stop();
              void save(DEFAULT_KEY);
            },
          },
          'Reset to Shift',
        ),
      ),
    );
  }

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
        type: 'text',
        label: 'Hold key',
        description: 'Hold this key to reveal the quick delete button and skip Slack’s delete confirmation.',
        default: 'shift',
        hidden: true,
        maxLength: 64,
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
      if (typeof this.api.setStyle === 'function') this.api.setStyle(STYLES, 'styles');
      if (typeof this.api.settings?.panel === 'function') {
        this.api.settings.panel(() =>
          React.createElement(KeyEditor, {
            api: this.api,
            initialKey: resolveBinding(this.config.key),
            onError: (error) => this.log('could not save key', error),
          }),
        );
      }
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
          const binding = resolveBinding(this.config.key);
          if (isTriggerHeld(event, binding, this.held.get()) && isDeleteAction(action)) {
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
        const binding = resolveBinding(this.config.key);
        let next;
        if (isModifierKey(binding)) {
          next = isModifierHeld(event, binding);
        } else if (event.type === 'keydown' || event.type === 'keyup') {
          if (capturedKey(event) !== binding) return;
          next = event.type === 'keydown';
        } else {
          return;
        }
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
