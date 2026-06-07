# Project Guidelines

## Code Style

- Follow the existing no-semi, single-quote style in JavaScript and TypeScript.
- Keep changes small and focused; preserve the current public API unless the task explicitly changes it.
- Add or update regression tests for behavior changes instead of relying on broad manual verification.

## Architecture

- `src/index.ts` is the public barrel. Preserve exports for `updater`, `createUpdater`, `AutoUpdater`, `Updater`, and the public types/constants.
- The implementation is split across `src/contracts.ts`, `src/package-context.ts`, `src/auto-updater.ts`, `src/updater-options.ts`, `src/command-utils.ts`, and `src/updater.ts`.
- Zero-config defaults apply to `updater` and `createUpdater()`. `new Updater({ pkg, ... })` stays low-level and should not silently pick up zero-config policy defaults.

## Build and Test

- `npm run build` builds the package into `dist`.
- `npm test` runs the full validated suite and triggers `typecheck` and `build` through `pretest`.
- `npm run lint` validates the TypeScript source, scripts, and tests.
- `npm run smoke:test-local` is the end-to-end check after export, packaging, or zero-config API changes.
- Publishing flows through `npm run publish:prepare` and `npm run publish:dry-run`.

## Conventions

- Keep install command execution shell-free. Default installs and custom install command overrides should continue to use argv-based execution via `execFile`/`execFileSync`.
- Preserve exact install target pinning and Windows path handling in `src/command-utils.ts`; keep the direct regression coverage in `__tests__/command-utils.test.js` and the higher-level coverage in `__tests__/updater.test.js`.
- `examples/self-updating-cli` is notify-only (`autoInstall: false`); keep the example and docs aligned with that behavior.
- Treat `npm-shrinkwrap.json` as a generated publish artifact. Refresh it through `npm run publish:prepare` rather than hand-editing it.