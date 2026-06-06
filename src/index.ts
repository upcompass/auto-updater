import { formatCommandForDisplay, splitCommand } from './command-utils'

export * from './contracts'
export {
  DEFAULT_CREATE_UPDATER_OPTIONS,
  DEFAULT_MINIMUM_RELEASE_AGE_MS,
} from './defaults'
export { readPackage } from './package-context'
export { AutoUpdater, createUpdater, updater } from './auto-updater'
export { Updater } from './updater'
export { default } from './auto-updater'

// Unsupported internal test hook for direct tokenizer coverage.
export const __testing = Object.freeze({
  formatCommandForDisplay,
  splitCommand,
})
