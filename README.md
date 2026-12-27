# Shift Delete — a Slick plugin

Hold **Shift** while clicking **Delete** in Slick's message actions menu to delete the message immediately, without Slack's confirmation dialog — the same modifier trick Discord uses. A normal click still asks for confirmation.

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
- **Shift + click Delete** — deletes immediately.

This works with Slick's stock message menu, with [Better Message Menu](https://github.com/3kh0/slick)'s large Delete button, and anywhere else Slack renders the same `delete_message` action through `MAMenu` (channels, DMs, threads, search results and join/leave rollups). The delete itself uses Slack's own `animateAndDeleteMessageApi` thunk, so permissions, optimistic UI, rollup deletion and failure dialogs behave exactly like Slack's confirmation flow. No settings are needed.

## How it works

Slack's `MAMenu` calls `onSelectAction(event, { id }, context)` and, when that returns a truthy value, skips its built-in handler (which opens the confirmation dialog). The plugin wraps that prop and checks for `event.shiftKey` plus a `delete_message` action. When both match, it dispatches Slack's own delete thunk with the menu's `channelId`, `ts` and rollup timestamps, closes the menu, and returns `true`. Every other click — including a normal Delete click — is passed straight through to the original handler untouched.

It bundles no dependencies, adds no DOM listeners, makes no network requests of its own, and only declares the `redux` Slick API it uses.

## Files

- `src/ShiftDelete.js` — plugin source in Slick's single-file user plugin format
- `scripts/build.mjs` — zero-dependency build; writes `dist/ShiftDelete.js` and `dist/ShiftDelete.user.js`
- `test/plugin.test.mjs` — `node:test` coverage for normal clicks, Shift+Delete, other actions, rollups, fallbacks and errors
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
