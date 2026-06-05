# self-updating-cli example

This example shows how a CLI can consume `@upcompass/auto-updater` as a normal dependency and let the host package decide when to check, notify, and install updates.

## What it demonstrates

- the host CLI passes its own package metadata into the updater
- updates are installed with the host package name, not the updater package name
- the CLI waits seven days before trusting the latest published version
- the CLI reacts to `update-deferred-by-age` and `install-error`

## Files

- `package.json`: example CLI manifest with a local file dependency on this repo
- `index.js`: startup flow that loads package metadata and runs the updater

## Run locally

From this example directory:

```bash
npm install
npm start
```