# Project Guidelines

## Code Style

- Follow the existing no-semi, single-quote style in JavaScript and TypeScript.
- Keep changes small and focused; preserve the current public API unless the task explicitly changes it.
- Add or update regression tests for behavior changes instead of relying on broad manual verification.

## Architecture

- `src/index.ts` is the public barrel. Preserve exports for `updater`, the default `updater`, `createUpdater`, `AutoUpdater`, `Updater`, `readPackage`, `DEFAULT_MINIMUM_RELEASE_AGE_MS`, and the public contracts.
- `src/contracts.ts` owns public types only; avoid importing runtime logic into it.
- `src/auto-updater.ts` owns the lazy facade (`updater`, `AutoUpdater`, `createUpdater`). Keep the facade cheap to compose until a caller actually uses it.
- `src/package-context.ts` owns zero-config package discovery, `packageFile` handling, host `cwd` selection, `readPackage`, and the seven-day `DEFAULT_MINIMUM_RELEASE_AGE_MS` default.
- `src/updater.ts` owns npm lookup, release-age gating, event emission, notification, trusted install-target tracking, and install execution.
- `src/validation.ts` owns npm package-name validation shared by package discovery and direct updater options.
- Zero-config defaults apply to `updater`, `updater.extend()`, and `createUpdater()`. `new Updater({ pkg, ... })` stays low-level and should not silently pick up zero-config policy defaults.
- Custom install commands, alternate package managers, local dependency updates, and fallback release selection are intentionally unsupported.

## Build and Test

- `npm run build` builds the package into `dist`.
- `npm test` runs the full validated suite and triggers `typecheck` and `build` through `pretest`.
- `npm run lint` validates the TypeScript source, scripts, and tests.
- `npm run smoke:test-local` is the end-to-end check after export, packaging, npm execution, or zero-config API changes.
- Publishing flows through `npm run publish:prepare` and `npm run publish:dry-run`.

## Conventions

- Keep npm execution shell-free. Lookup and install flows should continue to invoke `process.execPath` with npm CLI argv via `execFileSync`/`execFile`, not shell strings or `PATH` lookup.
- Preserve exact install target pinning: install only `npm install -g <name>@<checked latest>`, and keep `install(update)` limited to update objects returned by the same updater instance.
- Preserve npm environment filtering in `src/updater.ts`; do not reintroduce unsafe `npm_config_*`, lifecycle, package, Node option, script-shell, or TLS override leakage.
- Keep release-age behavior conservative: combine updater and npm `min-release-age` by using the stricter gate, include package metadata modification time when npm reports it, and defer instead of selecting an older fallback release.
- Keep package names validated anywhere package metadata can enter (`pkg` and `packageFile`) so names cannot be interpreted as npm options.
- Use `__tests__/architecture.test.js` for public barrel, facade, zero-config, and package discovery seams. Use `__tests__/updater.test.js` and `__tests__/updater.bdd.test.js` for updater behavior and npm execution regressions.
- `examples/self-updating-cli` is notify-only (`autoInstall: false`); keep the example and docs aligned with that behavior.
- Treat `npm-shrinkwrap.json` as a generated publish artifact. Refresh it through `npm run publish:prepare` rather than hand-editing it.
