# Contributing

Bug reports and pull requests are welcome. Open an issue before a larger change, so that we agree on it first.

## Set up

You need Node.js 26.15.1 or later, and Chrome or Chromium for the tests (`CHROMIUM_BIN` names one they don't find).

```sh
git clone https://github.com/eliliam/pi-roam-decision-cards.git
cd pi-roam-decision-cards
npm install --ignore-scripts
npm run format   # writes the formatting
npm run check    # types, lint and Pi Roam's plugin check
npm test         # starts real Pi servers and a browser of its own; your Pi is not touched
npm test -- test/cards.test.ts   # one file
```

To try a change in your own Pi, remove the installed copy, as two plugins can't have the same name, and add your folder:

```sh
pi-roam plugin remove git:github.com/eliliam/pi-roam-decision-cards
pi-roam plugin install "$PWD"
```

After each edit, run `pi-roam apply`.

`npm run check` warns that `decision-cards` reads `decision_cards` in tool names. That is expected.

## Find your way

Pi Roam loads three parts of a plugin: `server.ts` once per Pi, `web.tsx` in each page and `worker.ts` in each session.
Each file starts with a comment that says what it is for.

| Files | Hold |
| --- | --- |
| `contract.ts`, `attachments.ts` | What a card, an answer and an attachment are |
| `worker.ts`, `courier.ts` | The agents' tools, and the task that brings the answers back |
| `server.ts`, `picture-store.ts` | The request, reading its answers, and the kept pictures |
| `card.tsx`, `draft.ts` | The open card, and its unfinished answers |
| `reply.tsx`, `view.tsx`, `parts.tsx` | The answer message, View decision, and what the views share |
| `attachments.tsx`, `markup.tsx`, `picture-viewer.tsx` | Attachments, marks and full screen |
| `messages.ts` | Every text people read |

Pi Roam's guide for plugin authors is in its package: `node_modules/@earendil-works/pi-roam/docs/writing-plugins.md`.

## Rules

- **Cards already sent must stay readable.** A change to a card's or an answer's shape raises `DecisionCard`'s `version`,
  gets a `migrate` step and a line in `test/upgrade.test.ts`, which fails without them.
- A changed behavior comes with a test.
- A change people can see comes with before and after pictures in the pull request.
- Describe your change in `CHANGELOG.md`. The maintainer sets the version, in `package.json` and `plugin.json`.
