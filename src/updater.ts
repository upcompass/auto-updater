import { execFile, execFileSync } from 'child_process'
import { EventEmitter } from 'events'
import { existsSync } from 'fs'
import { dirname, join, resolve as resolvePath } from 'path'
import * as semver from 'semver'
import type {
  InstallResult,
  Logger,
  RunResult,
  UpdateInfo,
  UpdaterOptions,
} from './contracts'
import { assertValidPackageName } from './validation'

interface NormalizedUpdaterOptions extends UpdaterOptions {
  autoInstall: boolean
  cwd: string
  logger: Logger
  minimumReleaseAgeMs: number
  shouldNotify: boolean
}

interface PackageMetadata {
  'dist-tags'?: {
    latest?: string
  }
  time?: {
    [version: string]: string
  }
}

interface InstallExecution {
  args: string[]
  command: string
  cwd: string
  env: Readonly<NodeJS.ProcessEnv>
  file: string
}

interface NpmExecutionContext {
  cwd: string
  env: Readonly<NodeJS.ProcessEnv>
  file: string
  npmCliPath: string
}

interface TrustedInstallTarget extends NpmExecutionContext {
  version: string
}

const DEFAULT_INSTALL_MAX_BUFFER = 10 * 1024 * 1024
const ALLOWED_NPM_ENV_KEYS = [
  'appdata',
  'ci',
  'comspec',
  'home',
  'homedrive',
  'homepath',
  'http_proxy',
  'https_proxy',
  'lang',
  'localappdata',
  'node_auth_token',
  'no_proxy',
  'npm_token',
  'path',
  'pathext',
  'systemroot',
  'temp',
  'tmp',
  'tmpdir',
  'userprofile',
  'windir',
]
const ALLOWED_NPM_ENV_PREFIXES = ['lc_']
const ALLOWED_NPM_CONFIG_ENV_KEYS = [
  'npm_config_cache',
  'npm_config_color',
  'npm_config_fetch_retries',
  'npm_config_fetch_retry_factor',
  'npm_config_fetch_retry_maxtimeout',
  'npm_config_fetch_retry_mintimeout',
  'npm_config_fetch_timeout',
  'npm_config_https_proxy',
  'npm_config_loglevel',
  'npm_config_maxsockets',
  'npm_config_no_proxy',
  'npm_config_noproxy',
  'npm_config_prefix',
  'npm_config_progress',
  'npm_config_proxy',
  'npm_config_registry',
  'npm_config_unicode',
  'npm_config_user_agent',
]
const ALLOWED_NPM_AUTH_CONFIG_SUFFIXES = [
  '_auth',
  '_authtoken',
  '_password',
  'always_auth',
  'email',
  'username',
]

const defaultLogger: Logger = {
  log(message: string) {
    process.stdout.write(`${message}\n`)
  },
}

export class Updater {
  private eventEmitter: EventEmitter
  private options: NormalizedUpdaterOptions
  private trustedInstallTargets: WeakMap<UpdateInfo, TrustedInstallTarget>

  constructor(options: UpdaterOptions) {
    this.eventEmitter = new EventEmitter()
    this.options = normalizeUpdaterOptions(options)
    this.trustedInstallTargets = new WeakMap()
  }

  on(eventName: string, listener: (...args: unknown[]) => void): this {
    this.eventEmitter.on(eventName, listener)
    return this
  }

  emit(eventName: string, ...args: unknown[]): boolean {
    return this.eventEmitter.emit(eventName, ...args)
  }

  async check(): Promise<UpdateInfo | undefined> {
    this.emit('checking', this.options.pkg)

    try {
      const npmExecutionContext = this.createNpmExecutionContext()
      const metadata = this.fetchPackageMetadata(
        this.options.pkg.name,
        npmExecutionContext,
      )
      const update = this.resolveUpdate(metadata)

      if (!update) {
        this.emit('up-to-date', this.options.pkg)
        return undefined
      }

      const minimumReleaseAgeMs =
        this.resolveMinimumReleaseAgeMs(npmExecutionContext)

      if (this.isDeferredByAge(update, minimumReleaseAgeMs)) {
        this.emit('update-deferred-by-age', {
          minimumReleaseAgeMs,
          update,
        })
        return undefined
      }

      const trustedUpdate = this.attachInstallTarget(
        update,
        update.latest,
        npmExecutionContext,
      )
      Object.freeze(trustedUpdate)
      this.emit('update-available', trustedUpdate)
      return trustedUpdate
    } catch (error) {
      this.emit('check-error', error)
      throw error
    }
  }

  async run(): Promise<RunResult> {
    const update = await this.check()

    if (!update) {
      return {
        installed: false,
      }
    }

    if (!this.options.autoInstall) {
      const command = this.buildInstallCommand(update)

      if (this.options.shouldNotify) {
        this.notify(update, command)
      }

      return {
        command,
        installed: false,
        update,
      }
    }

    const installResult = await this.install(update)

    return {
      command: installResult.command,
      installed: true,
      stderr: installResult.stderr,
      stdout: installResult.stdout,
      update,
    }
  }

  install(update: UpdateInfo): Promise<InstallResult> {
    const execution = this.buildInstallExecution(update)
    const command = execution.command
    const cwd = execution.cwd

    this.emit('install-start', {
      command,
      cwd,
      update,
    })

    return new Promise((resolve, reject) => {
      const handleResult = (
        error: Error | null,
        stdout: string | Buffer,
        stderr: string | Buffer,
      ) => {
        const normalizedStdout = String(stdout)
        const normalizedStderr = String(stderr)

        if (error) {
          this.emit('install-error', {
            command,
            cwd,
            error,
            stderr: normalizedStderr,
            stdout: normalizedStdout,
            update,
          })
          reject(error)
          return
        }

        const result: InstallResult = {
          command,
          stderr: normalizedStderr,
          stdout: normalizedStdout,
        }

        this.emit('install-complete', {
          command,
          cwd,
          stderr: normalizedStderr,
          stdout: normalizedStdout,
          update,
        })
        resolve(result)
      }

      execFile(
        execution.file,
        execution.args,
        {
          cwd,
          env: execution.env,
          maxBuffer: DEFAULT_INSTALL_MAX_BUFFER,
        },
        handleResult,
      )
    })
  }

  private notify(update: UpdateInfo, command: string) {
    const message = `${update.name} ${update.current} -> ${update.latest}. Run \"${command}\" to update.`
    this.options.logger.log(message)
    this.emit('update-notified', {
      command,
      message,
      update,
    })
  }

  private buildInstallCommand(update: UpdateInfo): string {
    return this.formatInstallCommand(
      update,
      this.resolveTrustedInstallTarget(update).version,
    )
  }

  private buildInstallExecution(update: UpdateInfo): InstallExecution {
    const installTarget = this.resolveTrustedInstallTarget(update)
    const command = this.formatInstallCommand(update, installTarget.version)
    const npmArgs = ['install', '-g', `${update.name}@${installTarget.version}`]

    return {
      args: [installTarget.npmCliPath].concat(npmArgs),
      command,
      cwd: installTarget.cwd,
      env: installTarget.env,
      file: installTarget.file,
    }
  }

  private formatInstallCommand(update: UpdateInfo, version: string): string {
    return `npm install -g ${update.name}@${version}`
  }

  private resolveTrustedInstallTarget(
    update: UpdateInfo,
  ): TrustedInstallTarget {
    const installTarget = this.trustedInstallTargets.get(update)

    if (!installTarget) {
      throw new Error('install requires an update returned by check()')
    }

    return installTarget
  }

  private fetchPackageMetadata(
    packageName: string,
    context: NpmExecutionContext,
  ): PackageMetadata {
    const npmArgs = ['view', '--json', packageName, 'time', 'dist-tags']

    return JSON.parse(this.readNpm(npmArgs, context))
  }

  private resolveMinimumReleaseAgeMs(context: NpmExecutionContext): number {
    const npmMinimumReleaseAgeMs = this.readNpmMinReleaseAgeMs(context)

    if (typeof npmMinimumReleaseAgeMs !== 'number') {
      return this.options.minimumReleaseAgeMs
    }

    return Math.max(this.options.minimumReleaseAgeMs, npmMinimumReleaseAgeMs)
  }

  private readNpmMinReleaseAgeMs(
    context: NpmExecutionContext,
  ): number | undefined {
    const npmArgs = ['config', 'get', 'min-release-age']

    return parseNpmMinReleaseAge(this.readNpm(npmArgs, context).trim())
  }

  private readNpm(npmArgs: string[], context: NpmExecutionContext): string {
    return execFileSync(context.file, [context.npmCliPath].concat(npmArgs), {
      cwd: context.cwd,
      encoding: 'utf8',
      env: context.env,
      maxBuffer: DEFAULT_INSTALL_MAX_BUFFER,
    })
  }

  private resolveUpdate(metadata: PackageMetadata): UpdateInfo | undefined {
    const currentVersion = this.options.pkg.version
    const latestVersion = metadata['dist-tags'] && metadata['dist-tags'].latest

    if (
      !latestVersion ||
      !semver.valid(currentVersion) ||
      !semver.valid(latestVersion) ||
      !semver.gt(latestVersion, currentVersion)
    ) {
      return undefined
    }

    return this.buildUpdateInfo(
      currentVersion,
      latestVersion,
      this.options.pkg.name,
      metadata,
    )
  }

  private buildUpdateInfo(
    currentVersion: string,
    latestVersion: string,
    packageName: string,
    metadata: PackageMetadata,
  ): UpdateInfo {
    const publishedAt = this.readPublishedAt(metadata, latestVersion)
    const minimumAgeStartedAt = this.resolveMinimumAgeStartedAt(
      metadata,
      latestVersion,
    )
    const update: UpdateInfo = {
      current: currentVersion,
      latest: latestVersion,
      name: packageName,
      type: semver.diff(currentVersion, latestVersion) || 'latest',
    }

    if (!publishedAt) {
      return update
    }

    return Object.assign({}, update, {
      ageMs: minimumAgeStartedAt
        ? Date.now() - minimumAgeStartedAt.getTime()
        : undefined,
      publishedAt: publishedAt.toISOString(),
    })
  }

  private isDeferredByAge(
    update: UpdateInfo,
    minimumReleaseAgeMs: number,
  ): boolean {
    if (minimumReleaseAgeMs <= 0) {
      return false
    }

    if (typeof update.ageMs !== 'number') {
      return true
    }

    return update.ageMs < minimumReleaseAgeMs
  }

  private attachInstallTarget(
    update: UpdateInfo,
    version: string,
    context: NpmExecutionContext,
  ): UpdateInfo {
    this.trustedInstallTargets.set(update, {
      cwd: context.cwd,
      env: context.env,
      file: context.file,
      npmCliPath: context.npmCliPath,
      version,
    })
    return update
  }

  private readPublishedAt(
    metadata: PackageMetadata,
    version: string,
  ): Date | undefined {
    if (!metadata.time || !metadata.time[version]) {
      return undefined
    }

    const publishedAt = new Date(metadata.time[version])

    if (isNaN(publishedAt.getTime())) {
      return undefined
    }

    return publishedAt
  }

  private resolveMinimumAgeStartedAt(
    metadata: PackageMetadata,
    version: string,
  ): Date | undefined {
    const publishedAt = this.readPublishedAt(metadata, version)
    const modifiedAt = this.readPackageMetadataModifiedAt(metadata)

    if (!publishedAt || !modifiedAt) {
      return publishedAt
    }

    return modifiedAt.getTime() > publishedAt.getTime()
      ? modifiedAt
      : publishedAt
  }

  private readPackageMetadataModifiedAt(
    metadata: PackageMetadata,
  ): Date | undefined {
    if (!metadata.time || !metadata.time.modified) {
      return undefined
    }

    const modifiedAt = new Date(metadata.time.modified)

    if (isNaN(modifiedAt.getTime())) {
      return undefined
    }

    return modifiedAt
  }

  private getNpmCliPath(): string {
    const nodeDirectory = dirname(process.execPath)
    const candidates = [
      join(nodeDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      join(
        nodeDirectory,
        '..',
        'lib',
        'node_modules',
        'npm',
        'bin',
        'npm-cli.js',
      ),
    ]
    const npmCliPath = candidates.find((candidate) => existsSync(candidate))

    if (!npmCliPath) {
      throw new Error(
        'Unable to find npm-cli.js next to the Node.js executable',
      )
    }

    return npmCliPath
  }

  private resolveNpmCwd(): string {
    return this.options.cwd
  }

  private createNpmExecutionContext(): NpmExecutionContext {
    return {
      cwd: this.resolveNpmCwd(),
      env: this.resolveNpmEnv(),
      file: process.execPath,
      npmCliPath: this.getNpmCliPath(),
    }
  }

  private resolveNpmEnv(): Readonly<NodeJS.ProcessEnv> {
    const env: NodeJS.ProcessEnv = {}

    Object.keys(process.env).forEach((key) => {
      if (isAllowedNpmEnvironmentKey(key)) {
        env[key] = process.env[key]
      }
    })

    env.NO_UPDATE_NOTIFIER = '1'
    return Object.freeze(env)
  }
}

function isAllowedNpmEnvironmentKey(key: string): boolean {
  const normalizedKey = key.toLowerCase()

  return (
    ALLOWED_NPM_ENV_KEYS.includes(normalizedKey) ||
    ALLOWED_NPM_ENV_PREFIXES.some((prefix) =>
      normalizedKey.startsWith(prefix),
    ) ||
    isAllowedNpmConfigEnvironmentKey(normalizedKey)
  )
}

function isAllowedNpmConfigEnvironmentKey(normalizedKey: string): boolean {
  const normalizedConfigEnvironmentKey = normalizedKey.replace(/-/g, '_')

  if (ALLOWED_NPM_CONFIG_ENV_KEYS.includes(normalizedConfigEnvironmentKey)) {
    return true
  }

  if (!normalizedKey.startsWith('npm_config_')) {
    return false
  }

  const npmConfigKey = normalizedKey.slice('npm_config_'.length)
  const normalizedNpmConfigKey = npmConfigKey.replace(/-/g, '_')

  return (
    isAllowedScopedRegistryConfig(npmConfigKey) ||
    isAllowedRegistryScopedAuthConfig(normalizedNpmConfigKey)
  )
}

function isAllowedScopedRegistryConfig(npmConfigKey: string): boolean {
  return /^@[a-z0-9][a-z0-9._-]*:registry$/.test(npmConfigKey)
}

function isAllowedRegistryScopedAuthConfig(npmConfigKey: string): boolean {
  return (
    npmConfigKey.startsWith('//') &&
    ALLOWED_NPM_AUTH_CONFIG_SUFFIXES.some((suffix) =>
      npmConfigKey.endsWith(`:${suffix}`),
    )
  )
}

function normalizeUpdaterOptions(
  options: UpdaterOptions,
): NormalizedUpdaterOptions {
  if (!options || !options.pkg || !options.pkg.name || !options.pkg.version) {
    throw new Error('options.pkg.name and options.pkg.version are required')
  }

  const pkg = {
    name: options.pkg.name,
    version: options.pkg.version,
  }

  assertValidPackageName(pkg.name, 'options.pkg.name')

  return Object.assign({}, options, {
    autoInstall: options.autoInstall === true,
    cwd: options.cwd ? resolvePath(options.cwd) : resolveDefaultNpmCwd(),
    logger: options.logger || defaultLogger,
    minimumReleaseAgeMs: normalizeMinimumReleaseAgeMs(
      options.minimumReleaseAgeMs,
    ),
    pkg,
    shouldNotify: options.shouldNotify !== false,
  })
}

function resolveDefaultNpmCwd(): string {
  return dirname(process.execPath)
}

function normalizeMinimumReleaseAgeMs(value?: number): number {
  if (value === undefined) {
    return 0
  }

  if (!Number.isFinite(value) || value < 0) {
    throw new Error('minimumReleaseAgeMs must be a finite non-negative number')
  }

  return value
}

function parseNpmMinReleaseAge(value?: string): number | undefined {
  if (!value || value === 'null' || value === 'undefined') {
    return undefined
  }

  const days = Number(value)

  if (!Number.isFinite(days) || days < 0) {
    throw new Error('npm min-release-age must be a finite non-negative number')
  }

  return Math.floor(days * 24 * 60 * 60 * 1000)
}
