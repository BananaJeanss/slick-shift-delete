# Shift Delete — a Slick plugin

Hold **Shift** and click **Delete** in Slick's message actions menu, or click the trash button that appears in the message toolbar while Shift is held, to delete the message immediately without Slack's confirmation dialog — the same modifier trick Discord uses. A normal Delete click still asks for confirmation.

## Install

In Slick, open **Preferences → Plugins → Install from URL** and paste:

```
https://raw.githubusercontent.com/BananaJeanss/slick-shift-delete/main/dist/ShiftDelete.js
```

The GitHub file page URL works too, Slick converts it:

```
https://github.com/BananaJeanss/slick-shift-delete/blob/main/dist/ShiftDelete.js
```

Slick checks installed plugin links for updates shortly after startup and every few hours, and updates the plugin in place when the file changes. **Check for updates** in Preferences does it immediately.

Or download `dist/ShiftDelete.js` and use **Install plugin file…** under **Preferences → Plugins**.

### Userscript instead

If you run Slick as a userscript, install
[`ShiftDelete.user.js`](https://raw.githubusercontent.com/BananaJeanss/slick-shift-delete/main/dist/ShiftDelete.user.js)
in Violentmonkey next to Slick.

## Usage

- **Click Delete** — Slack's normal confirmation dialog.
- **Hold Shift + click Delete** — deletes immediately.
- **Hold Shift while hovering one of your messages** — a trash button appears in the message toolbar; click it to delete immediately. It only appears on your own messages.

This works with Slick's stock message menu, [Better Message Menu](https://github.com/3kh0/slick)'s large Delete button, and anywhere else Slack renders the same `delete_message` action through `MAMenu`. The delete uses Slack's own `animateAndDeleteMessageApi` thunk, so permissions, optimistic UI, rollup deletion and failure dialogs match Slack's confirmation flow.

### Choose the key

Open Shift Delete's settings in Slick's Preferences and click **Hold key**, then press the key you want to hold: **Shift**, **Alt / Option**, **Ctrl**, **Cmd / Meta**, or another key such as `4`, a letter, or a function key. While recording, keystrokes go to the recorder instead of typing into a text field or triggering Slack shortcuts; **Escape** cancels, and **Reset to Shift** restores the default. Changes apply immediately to both the Delete menu shortcut and the toolbar trash button.

## How it works

The plugin wraps `MAMenu`'s `onSelectAction`. When the configured key is held and the action is `delete_message`, it dispatches Slack's own delete thunk with the menu's `channelId`, `ts` and rollup timestamps, closes the menu, and returns `true` so Slack's confirmation handler is skipped. Every other click — including a normal Delete click — passes straight through unchanged.

For the toolbar button, it tracks the hold key from key and pointer events (resetting on blur or a hidden tab) and patches `MessageActions` to subscribe to that state. While the key is held, it registers a `trash` toolbar action through Slick's `addToolbarActions` for messages written by the current user. Clicking it calls the same delete thunk. Older builds without `addToolbarActions` (such as Build 176) get the same button added to the hover toolbar directly. Its icon uses Slack's destructive color token, matching Delete in the expanded message menu.

It bundles no dependencies, makes no network requests of its own, and only declares the `members`, `menu` and `redux` Slick APIs it uses.

## Files

- `src/ShiftDelete.js` — plugin source in Slick's single-file user plugin format
- `scripts/build.mjs` — zero-dependency build; writes `dist/ShiftDelete.js` and `dist/ShiftDelete.user.js`
- `test/plugin.test.mjs` — `node:test` coverage for normal clicks, Shift+Delete, configured keys, the quick toolbar action, rollups, fallbacks and errors
- `dist/` — built installable files, committed so Slick can install them by URL

## Develop

Requires Node 20 or newer. There is nothing to install.

```bash
npm run build   # or: node scripts/build.mjs
npm test        # or: node --test test/*.test.mjs
npm run check   # build + test
```

Built for Slick Build 176 (December 2026). Slick's plugin API is unofficial and Slack internals can change between releases.

## Licence

MIT
