import type { CreateUpdaterOptions, Logger } from './contracts'

export const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org/'

export const DEFAULT_MINIMUM_RELEASE_AGE_MS = 7 * 24 * 60 * 60 * 1000

export const DEFAULT_CREATE_UPDATER_OPTIONS: Readonly<
  Pick<CreateUpdaterOptions, 'minimumReleaseAgeMs'>
> = Object.freeze({
  minimumReleaseAgeMs: DEFAULT_MINIMUM_RELEASE_AGE_MS,
})

export const defaultLogger: Logger = {
  error(message: string) {
    process.stderr.write(`${message}\n`)
  },
  log(message: string) {
    process.stdout.write(`${message}\n`)
  },
}
