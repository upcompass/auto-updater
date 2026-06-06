# self-updating-cli example

This example shows how a CLI can consume `@upcompass/auto-updater` as a normal dependency and decide when to check for updates and how to surface them.

## What it demonstrates

- the package auto-detects the host CLI metadata from the nearest `package.json`
- the zero-config updater defers fresh releases for seven days by default
- the CLI only extends the zero-config updater where it actually wants different behavior
- suggested update commands target the host package name, not the updater package name
- the CLI waits seven days before trusting the latest published version
- the CLI reacts to `update-deferred-by-age`
- the CLI prints the exact command to run when an update is available

## Files

- `package.json`: example CLI manifest with a local file dependency on this repo
- `index.js`: startup flow that relies on the default age gate, suppresses the built-in notification, and prints the suggested update command

## Run locally

From this example directory:

```bash
npm install
npm start
```