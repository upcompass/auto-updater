# @upcompass/auto-updater

`@upcompass/auto-updater` is a small, opinionated self-updater for globally installed Node.js CLIs.

It intentionally does one thing: asks npm for the host package's configured `latest` version, waits until that release and npm's package metadata are old enough according to the updater and npm config, and installs that exact version with npm.

## Specification

- The host program owns the package `{ name, version }` being checked.
- The library never auto-runs on import.
- `check()` performs one direct `npm view` lookup using npm's normal registry/auth/proxy config.
- Only npm's configured `latest` dist-tag is considered.
- npm config is followed for registry, auth, proxy, scripts, and `min-release-age`; npm execution receives only an allowlisted environment for OS basics, registry/auth/proxy/cache/prefix/retry/logging policy, and strips other `npm_config_*`, lifecycle, package, Node startup, script, release-cutoff, config-file, install-shape, and TLS override env.
- The npm executable is resolved next to `process.execPath`, not through `PATH`.
- Automatic installation is opt-in with `autoInstall: true`.
- Installs are always global npm installs of the exact checked version.
- Custom install commands, local installs, and alternate package managers are deliberately unsupported.
- Release-age gating defers `latest`; when npm reports a newer package metadata modification time, that timestamp is also included in the age gate. The updater does not choose an older fallback release.
- `install(update)` only accepts an update object returned by the same updater instance's `check()` or `run()` flow.

## API

### `readPackage(filePath)`

Reads a `package.json` file and returns `{ name, version }`.

### `updater`

Lazy zero-config updater. It detects the importing package the first time you call `check()`, `run()`, `install()`, or attach events.

### `updater.extend(options?)`

Returns a new lazy updater with the zero-config defaults plus the supported overrides.

Supported options:

- `autoInstall`
- `cwd`
- `logger`
- `minimumReleaseAgeMs`
- `packageFile`
- `pkg`
- `shouldNotify`

### `DEFAULT_MINIMUM_RELEASE_AGE_MS`

The default release-age gate used by `updater` and `createUpdater()`. It is currently seven days.

### `createUpdater(options?)`

Creates an `Updater` from auto-detected package metadata, an explicit `packageFile`, or explicit `pkg`. Pass either `packageFile` or `pkg`, not both.

### `new Updater(options)`

Creates the core updater directly.

Supported options:

- `pkg`: required `{ name, version }`
- `autoInstall`: if `true`, `run()` installs the checked update
- `cwd`: npm working directory used for npm config lookup; zero-config and `packageFile` calls use the host package directory, while direct `new Updater(...)` defaults to a neutral Node executable directory unless you pass `cwd`
- `logger`: destination for notification messages; defaults to `console`
- `minimumReleaseAgeMs`: minimum age in milliseconds that npm `latest` must reach before notify/install; defaults to `0` on direct `new Updater(...)` and is combined with npm `min-release-age` by using the stricter value
- `shouldNotify`: disable the notification message when `autoInstall` is `false`

### `updater.check()`

Checks npm `latest` for a newer semver version. Returns update information when `latest` is newer and old enough under both `minimumReleaseAgeMs` and npm `min-release-age`; otherwise `undefined`. If npm cannot report `min-release-age` config safely, the check fails closed.

### `updater.run()`

Runs the full updater flow:

- no update: `{ installed: false }`
- update and `autoInstall: false`: returns the exact install command and update information
- update and `autoInstall: true`: runs the exact install command and returns command output

### `updater.install(update)`

Installs an update object returned by the same updater instance. The command is always:

```bash
npm install -g <package>@<version>
```

Copied, serialized, or hand-built update objects are rejected.

## Events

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

### Notify Only

```ts
import { updater } from '@upcompass/auto-updater'

updater.run().catch(error => {
	console.error(error)
})
```

### Auto Install

```ts
import { updater } from '@upcompass/auto-updater'

const cliUpdater = updater.extend({
	autoInstall: true
})

cliUpdater.run().catch(error => {
	console.error(error)
})
```

### Explicit Package

```ts
import path from 'path'
import { Updater } from '@upcompass/auto-updater'

const packageFile = require.resolve('../package.json')
const pkg = require(packageFile)

const updater = new Updater({
	autoInstall: true,
	cwd: path.dirname(packageFile),
	minimumReleaseAgeMs: 7 * 24 * 60 * 60 * 1000,
	pkg
})

updater.run().catch(error => {
	console.error(error)
})
```

### Monorepo Package

```ts
import path from 'path'
import { updater } from '@upcompass/auto-updater'

const cliUpdater = updater.extend({
	autoInstall: true,
	packageFile: path.join(__dirname, '..', 'packages', 'my-cli', 'package.json')
})

cliUpdater.run().catch(error => {
	console.error(error)
})
```

Use `packageFile` when the code calling the updater lives outside the package that should own updates.

## Design Notes

This package is intentionally not a general-purpose package mutator. It does not support custom package managers, local dependency updates, or custom install commands. Npm remains the policy boundary for registry, authentication, proxies, scripts, and configured `min-release-age` policy.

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

- `npm run lint`
- `npm test`
- `npm run smoke:test-local`

## Publishing

- `npm run publish:prepare` runs the release checks and refreshes `npm-shrinkwrap.json`
- `npm run publish:dry-run` exercises the actual npm publish lifecycle without uploading anything
- `npm run publish:package` publishes the package and automatically refreshes shrinkwrap through `prepublishOnly`
- Prerelease versions must publish with a dist-tag, for example `npm run publish:package -- --tag next`
- npm provenance requires a public GitHub source repository; this private repository uses trusted publishing without provenance.
- GitHub Releases publish to npm through the `Publish to npm` workflow using npm trusted publishing. On npmjs.com, add a trusted publisher for package `@upcompass/auto-updater` with GitHub repository `upcompass/auto-updater` and workflow filename `npm-publish.yml`.
