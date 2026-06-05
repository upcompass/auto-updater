# @upcompass/auto-updater

`@upcompass/auto-updater` is a small library for self-updating Node.js programs, especially CLIs.

The host program owns the version being checked. This package does not inspect or update itself. The caller passes its own package metadata, the updater checks npm for a newer published version, and it either:

- reports that an update is available
- prints the command that should update the host program
- runs that command automatically when `autoInstall` is enabled
- optionally waits until the newest package version is old enough to trust

## Specification

- The host program must pass its own `{ name, version }` package metadata.
- The library never auto-runs on import.
- `check()` performs one direct npm version lookup for the host package.
- When `minimumReleaseAgeMs` is set, the updater resolves the candidate version using npm's effective `registry`, `tag`, and `before` settings before allowing it through.
- `run()` builds on `check()` and either notifies or installs.
- Automatic installation is opt-in through `autoInstall`.
- The default install command is `npm install -g <package>@<tag>`, where the tag defaults to `latest` and honors npm's configured tag.
- When the minimum release age gate is active, the default install command adds npm's `--before` cutoff so install-time behavior matches check-time behavior.
- The caller can override the install command for local installs, `pnpm`, `yarn`, or custom wrappers without routing through a shell.
- The caller can defer updates until a minimum package age has elapsed.
- `readPackage(path)` is provided as a convenience helper for loading a package file.

## API

### `readPackage(filePath)`

Reads a `package.json` file and returns an object with `name` and `version`.

### `new Updater(options)`

Options:

- `pkg`: required host package reference
- `autoInstall`: if `true`, `run()` installs the latest version instead of only reporting it
- `cwd`: working directory used when executing the install command
- `installCommand`: string, string array, structured `{ file, args, displayCommand }`, or function returning one of those forms
- `isGlobal`: controls the default npm command shape; defaults to `true`
- `logger`: destination for notification messages; defaults to `console`
- `minimumReleaseAgeMs`: minimum age in milliseconds that the newest version must reach before the updater will notify or install it
- `registryUrl`: explicit registry override for npm-aware checks and default install commands; otherwise the updater uses npm's configured registry
- `shouldNotify`: disable the notification message when `autoInstall` is `false`

### `updater.check()`

Checks npm for a newer version and resolves with update information when one exists and passes the minimum release age gate. When the newest release is too fresh but an older eligible version exists, the updater resolves that older eligible version instead. Returns `undefined` when the host program is already current or every newer version is still too new.

### `updater.run()`

Runs the full updater flow:

- if no update exists, it returns `{ installed: false }`
- if an update exists and `autoInstall` is `false`, it returns the suggested install command
- if an update exists and `autoInstall` is `true`, it executes the command and returns the command output

### `updater.install(update)`

Executes the install command for a previously discovered update and targets that discovered version even if the current npm tag later changes.
The default npm install path executes `npm` directly with arguments instead of passing a shell command string through the OS shell. Custom install command overrides are also executed without a shell: string overrides are parsed into argv tokens, array overrides are used as-is, and structured overrides can point directly at an executable plus arguments.

## Events

The updater emits these events:

- `checking`
- `up-to-date`
- `update-available`
- `update-deferred-by-age`
- `update-notified`
- `check-error`
- `install-start`
- `install-complete`
- `install-error`

## Usage

### Notify only

```ts
import { Updater } from '@upcompass/auto-updater'

const pkg = require('../package.json')

const updater = new Updater({
	pkg
})

updater.run().catch(error => {
	console.error(error)
})
```

### Auto-install a global CLI

```ts
import { Updater } from '@upcompass/auto-updater'

const pkg = require('../package.json')

const updater = new Updater({
	autoInstall: true,
	pkg
})

updater.on('install-error', error => {
	console.error(error)
})

updater.run().catch(error => {
	console.error(error)
})
```

### Wait for package age before updating

```ts
import { Updater } from '@upcompass/auto-updater'

const pkg = require('../package.json')

const updater = new Updater({
	autoInstall: true,
	minimumReleaseAgeMs: 7 * 24 * 60 * 60 * 1000,
	pkg
})

updater.on('update-deferred-by-age', result => {
	console.log(`Waiting for ${result.update.name}@${result.update.latest} to age before installing`)
})

updater.run().catch(error => {
	console.error(error)
})
```

When `minimumReleaseAgeMs` is enabled, the updater combines that cutoff with npm's configured `before` date if one exists and uses npm's configured registry and tag while resolving the update.

### Override the install command

```ts
import { Updater } from '@upcompass/auto-updater'

const pkg = require('../package.json')

const updater = new Updater({
	installCommand: update => ({
		args: ['add', '-g', `${update.name}@latest`],
		displayCommand: `pnpm add -g ${update.name}@latest`,
		file: 'pnpm'
	}),
	pkg
})

updater.run().catch(error => {
	console.error(error)
})
```

String overrides such as `pnpm add -g acme-cli@latest` still work. They are tokenized and executed directly, so shell operators like `&&` are treated as literal arguments instead of being interpreted by the shell.

## Design Notes

This package is intentionally aimed at self-updating programs such as CLIs. It is not a general-purpose dependency mutator for arbitrary application projects.

## Example Project

See [examples/self-updating-cli/README.md](examples/self-updating-cli/README.md) for a small consuming CLI that uses this library through a local file dependency and enables a seven day minimum release age.

## Local Smoke Test

Run this from the repo root:

```bash
npm run smoke:test-local
```

The smoke test:

- builds this package
- creates temporary `1.0.0` and `1.1.0` CLI packages that depend on the current repo build
- serves them from a temporary local npm-style registry
- installs `1.0.0` into a temporary npm prefix
- runs the installed CLI and verifies that it self-updates to `1.1.0`

Set `SMOKE_TEST_KEEP_TEMP=1` if you want to keep the temporary files for debugging after the script exits.

## Development

- `npm run build` bundles the library with `tsup` and emits declarations into `dist`
- `npm run build:watch` rebuilds on change during local development
- `npm run typecheck` runs TypeScript in no-emit mode
- `npm run lint` checks the TypeScript source plus the repo's JavaScript scripts and tests