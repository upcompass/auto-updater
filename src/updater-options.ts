import type { Logger, UpdaterOptions } from './contracts'
import { defaultLogger } from './defaults'

export interface NormalizedUpdaterOptions extends UpdaterOptions {
  autoInstall: boolean
  cwd: string
  isGlobal: boolean
  logger: Logger
  minimumReleaseAgeMs: number
  registryUrl: string
  shouldNotify: boolean
}

export function normalizeUpdaterOptions(
  options: UpdaterOptions,
): NormalizedUpdaterOptions {
  if (!options || !options.pkg || !options.pkg.name || !options.pkg.version) {
    throw new Error('options.pkg.name and options.pkg.version are required')
  }

  return Object.assign({}, options, {
    autoInstall: options.autoInstall === true,
    cwd: options.cwd || process.cwd(),
    isGlobal: options.isGlobal !== false,
    logger: options.logger || defaultLogger,
    minimumReleaseAgeMs: options.minimumReleaseAgeMs || 0,
    registryUrl: options.registryUrl || '',
    shouldNotify: options.shouldNotify !== false,
  })
}
