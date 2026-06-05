import { execFile, execFileSync } from 'child_process'
import { EventEmitter } from 'events'
import { readFileSync } from 'fs'
import * as semver from 'semver'
import { loadUpdateNotifier } from './load-update-notifier'

export interface PackageReference {
  name: string
  version: string
}

export interface UpdateInfo {
  current: string
  latest: string
  name: string
  ageMs?: number
  publishedAt?: string
  type?: string
}

export interface DeferredByAgeResult {
  minimumReleaseAgeMs: number
  update: UpdateInfo
}

export interface InstallResult {
  command: string
  stdout: string
  stderr: string
}

export interface RunResult {
  command?: string
  installed: boolean
  update?: UpdateInfo
  stdout?: string
  stderr?: string
}

export interface Logger {
  log(message: string): void
  error?(message: string): void
}

export interface InstallCommandDefinition {
  args?: string[]
  displayCommand?: string
  file: string
}

export type InstallCommandValue = string | string[] | InstallCommandDefinition

export type InstallCommandFactory = (
  update: UpdateInfo,
  options: UpdaterOptions,
) => InstallCommandValue

export interface UpdaterOptions {
  pkg: PackageReference
  autoInstall?: boolean
  cwd?: string
  installCommand?: InstallCommandValue | InstallCommandFactory
  isGlobal?: boolean
  logger?: Logger
  minimumReleaseAgeMs?: number
  registryUrl?: string
  shouldNotify?: boolean
}

interface NormalizedUpdaterOptions extends UpdaterOptions {
  autoInstall: boolean
  cwd: string
  isGlobal: boolean
  logger: Logger
  minimumReleaseAgeMs: number
  registryUrl: string
  shouldNotify: boolean
}

interface CheckResult {
  deferred: boolean
  update?: UpdateInfo
}

interface NpmSettings {
  before?: Date
  registryUrl?: string
  tag: string
}

interface PackageMetadata {
  'dist-tags'?: {
    [tagName: string]: string
  }
  time?: {
    [version: string]: string
  }
  versions?: string[]
}

const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org/'

const defaultLogger: Logger = {
  error(message: string) {
    process.stderr.write(`${message}\n`)
  },
  log(message: string) {
    process.stdout.write(`${message}\n`)
  },
}

const installTargetSymbol = Symbol('installTarget')

interface InstallTarget {
  before?: Date
  packageSpec: string
  registryUrl?: string
}

interface InstallExecution {
  args: string[]
  command: string
  file: string
}

type InternalUpdateInfo = UpdateInfo & {
  [installTargetSymbol]?: InstallTarget
}

export function readPackage(filePath: string): PackageReference {
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export class Updater {
  private eventEmitter: EventEmitter
  private options: NormalizedUpdaterOptions

  constructor(options: UpdaterOptions) {
    this.eventEmitter = new EventEmitter()
    this.options = normalizeOptions(options)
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
      const npmSettings = this.resolveNpmSettings(this.options.pkg.name)
      const checkResult = await this.requestUpdateWithNpmSettings(npmSettings)
      const update = checkResult.update

      if (!update) {
        if (!checkResult.deferred) {
          this.emit('up-to-date', this.options.pkg)
        }
        return undefined
      }

      this.emit('update-available', update)
      return update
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

    const command = this.buildInstallCommand(update)

    if (!this.options.autoInstall) {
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
    const cwd = this.options.cwd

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

      execFile(execution.file, execution.args, { cwd }, handleResult)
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
    return this.buildInstallExecution(update).command
  }

  private buildInstallExecution(update: UpdateInfo): InstallExecution {
    if (typeof this.options.installCommand === 'function') {
      return this.resolveCustomInstallExecution(
        this.options.installCommand(update, this.options),
      )
    }

    if (this.options.installCommand) {
      if (
        typeof this.options.installCommand === 'string' &&
        !this.options.installCommand.trim()
      ) {
        return this.buildDefaultInstallExecution(update)
      }

      return this.resolveCustomInstallExecution(this.options.installCommand)
    }

    return this.buildDefaultInstallExecution(update)
  }

  private buildDefaultInstallExecution(update: UpdateInfo): InstallExecution {
    const args = this.buildDefaultInstallArgs(update)

    return {
      args,
      command: formatCommandForDisplay('npm', args),
      file: this.getNpmExecutable(),
    }
  }

  private resolveCustomInstallExecution(
    installCommand: InstallCommandValue,
  ): InstallExecution {
    if (Array.isArray(installCommand)) {
      return this.buildArgvInstallExecution(installCommand)
    }

    if (typeof installCommand === 'string') {
      return this.buildParsedInstallExecution(installCommand)
    }

    if (!installCommand.file || !installCommand.file.trim()) {
      throw new Error(
        'installCommand.file is required when using an object override',
      )
    }

    const file = installCommand.file.trim()
    const args = Array.isArray(installCommand.args)
      ? installCommand.args.slice()
      : []

    return {
      args,
      command:
        installCommand.displayCommand || formatCommandForDisplay(file, args),
      file,
    }
  }

  private buildArgvInstallExecution(commandParts: string[]): InstallExecution {
    if (!commandParts.length || !commandParts[0].trim()) {
      throw new Error('installCommand must include an executable name')
    }

    const [file, ...args] = commandParts

    return {
      args,
      command: formatCommandForDisplay(file, args),
      file,
    }
  }

  private buildParsedInstallExecution(command: string): InstallExecution {
    return this.buildArgvInstallExecution(splitCommand(command))
  }

  private buildDefaultInstallArgs(update: UpdateInfo): string[] {
    const installTarget = (update as InternalUpdateInfo)[installTargetSymbol]
    const npmSettings = this.resolveNpmSettings(update.name)
    const effectiveBefore = installTarget ? installTarget.before : undefined
    const packageSpec = installTarget
      ? installTarget.packageSpec
      : update.latest
    const registryUrl = installTarget
      ? installTarget.registryUrl
      : npmSettings.registryUrl
    const args = ['install']

    if (this.options.isGlobal) {
      args.push('-g')
    }

    if (registryUrl && !this.isDefaultRegistry(registryUrl)) {
      args.push(`--registry=${registryUrl}`)
    }

    if (effectiveBefore) {
      args.push(`--before=${effectiveBefore.toISOString()}`)
    }

    args.push(`${update.name}@${packageSpec}`)
    return args
  }

  private async requestUpdate(): Promise<UpdateInfo | undefined> {
    const updateNotifierModule = await loadUpdateNotifier()
    const notifier = updateNotifierModule.default({
      pkg: this.options.pkg,
      updateCheckInterval: 0,
    })
    const update = await notifier.fetchInfo()

    if (!update || update.current === update.latest) {
      return undefined
    }

    return this.normalizeNotifierUpdate(update)
  }

  private normalizeNotifierUpdate(update: {
    current: string
    latest: string
    name: string
    type?: string
  }): UpdateInfo {
    return {
      current: update.current,
      latest: update.latest,
      name: update.name || this.options.pkg.name,
      type: update.type,
    }
  }

  private async requestUpdateWithNpmSettings(
    npmSettings: NpmSettings,
  ): Promise<CheckResult> {
    const effectiveBefore = this.resolveEffectiveBeforeDate(npmSettings.before)
    let metadata: PackageMetadata

    try {
      metadata = this.fetchPackageMetadata(
        this.options.pkg.name,
        npmSettings.registryUrl,
      )
    } catch (error) {
      return {
        deferred: false,
        update: await this.requestNotifierFallbackUpdate(
          npmSettings,
          effectiveBefore,
          error,
        ),
      }
    }

    const currentVersion = this.options.pkg.version
    const taggedVersion = this.resolveTaggedVersion(metadata, npmSettings.tag)

    if (
      !taggedVersion ||
      !semver.valid(currentVersion) ||
      !semver.valid(taggedVersion)
    ) {
      return {
        deferred: false,
        update: await this.requestNotifierFallbackUpdate(
          npmSettings,
          effectiveBefore,
        ),
      }
    }

    const packageSpec = this.resolveTaggedPackageSpec(
      metadata,
      npmSettings.tag,
      taggedVersion,
    )

    if (!effectiveBefore) {
      const update = this.buildUpdateInfo(
        currentVersion,
        taggedVersion,
        this.options.pkg.name,
        metadata,
      )

      if (!update || !semver.gt(taggedVersion, currentVersion)) {
        return {
          deferred: false,
        }
      }

      return {
        deferred: false,
        update: this.attachInstallTarget(update, {
          packageSpec,
          registryUrl: npmSettings.registryUrl,
        }),
      }
    }

    const eligibleVersion = this.findEligibleVersion(
      metadata,
      taggedVersion,
      effectiveBefore,
    )

    if (eligibleVersion && semver.gt(eligibleVersion, currentVersion)) {
      return {
        deferred: false,
        update: this.attachInstallTarget(
          this.buildUpdateInfo(
            currentVersion,
            eligibleVersion,
            this.options.pkg.name,
            metadata,
          ),
          {
            before: effectiveBefore,
            packageSpec,
            registryUrl: npmSettings.registryUrl,
          },
        ),
      }
    }

    if (semver.gt(taggedVersion, currentVersion)) {
      this.emit('update-deferred-by-age', {
        minimumReleaseAgeMs: this.options.minimumReleaseAgeMs,
        update: this.buildUpdateInfo(
          currentVersion,
          taggedVersion,
          this.options.pkg.name,
          metadata,
        ),
      })

      return {
        deferred: true,
      }
    }

    return {
      deferred: false,
    }
  }

  private buildUpdateInfo(
    currentVersion: string,
    targetVersion: string,
    packageName: string,
    metadata: PackageMetadata,
  ): UpdateInfo {
    const publishedAt = this.readPublishedAt(metadata, targetVersion)
    const update: UpdateInfo = {
      current: currentVersion,
      latest: targetVersion,
      name: packageName,
      type: semver.diff(currentVersion, targetVersion) || 'latest',
    }

    if (!publishedAt) {
      return update
    }

    return Object.assign({}, update, {
      ageMs: Date.now() - publishedAt.getTime(),
      publishedAt: publishedAt.toISOString(),
    })
  }

  private attachInstallTarget(
    update: UpdateInfo,
    installTarget: InstallTarget,
  ): UpdateInfo {
    const internalUpdate = update as InternalUpdateInfo

    Object.defineProperty(internalUpdate, installTargetSymbol, {
      configurable: true,
      value: installTarget,
      writable: true,
    })
    return internalUpdate
  }

  private canUseNotifierFallback(
    npmSettings: NpmSettings,
    effectiveBefore?: Date,
  ): boolean {
    return (
      !effectiveBefore &&
      npmSettings.tag === 'latest' &&
      this.isDefaultRegistry(npmSettings.registryUrl)
    )
  }

  private fetchPackageMetadata(
    packageName: string,
    registryUrl?: string,
  ): PackageMetadata {
    const args = ['view', '--json']

    if (registryUrl) {
      args.push(`--registry=${registryUrl}`)
    }

    args.push(packageName, 'versions', 'time', 'dist-tags')

    return JSON.parse(
      execFileSync(this.getNpmExecutable(), args, {
        cwd: this.options.cwd,
        encoding: 'utf8',
      }),
    )
  }

  private findEligibleVersion(
    metadata: PackageMetadata,
    taggedVersion: string,
    effectiveBefore: Date,
  ): string | undefined {
    const versions = metadata.versions || []
    let candidateVersion: string | undefined

    for (const version of versions) {
      if (!semver.valid(version) || !semver.lte(version, taggedVersion)) {
        continue
      }

      const publishedAt = this.readPublishedAt(metadata, version)

      if (!publishedAt || publishedAt.getTime() > effectiveBefore.getTime()) {
        continue
      }

      if (!candidateVersion || semver.gt(version, candidateVersion)) {
        candidateVersion = version
      }
    }

    return candidateVersion
  }

  private getNpmExecutable(): string {
    return process.platform === 'win32' ? 'npm.cmd' : 'npm'
  }

  private isDefaultRegistry(registryUrl?: string): boolean {
    if (!registryUrl) {
      return true
    }

    return (
      normalizeRegistryUrl(registryUrl) ===
      normalizeRegistryUrl(DEFAULT_NPM_REGISTRY)
    )
  }

  private readNpmConfig(key: string): string | undefined {
    try {
      const value = execFileSync(
        this.getNpmExecutable(),
        ['config', 'get', key],
        {
          cwd: this.options.cwd,
          encoding: 'utf8',
        },
      ).trim()

      if (!value || value === 'null' || value === 'undefined') {
        return undefined
      }

      return value
    } catch {
      return undefined
    }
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

  private resolveEffectiveBeforeDate(npmBefore?: Date): Date | undefined {
    const minimumReleaseAgeBefore =
      this.options.minimumReleaseAgeMs > 0
        ? new Date(Date.now() - this.options.minimumReleaseAgeMs)
        : undefined

    if (!npmBefore) {
      return minimumReleaseAgeBefore
    }

    if (!minimumReleaseAgeBefore) {
      return npmBefore
    }

    return npmBefore.getTime() < minimumReleaseAgeBefore.getTime()
      ? npmBefore
      : minimumReleaseAgeBefore
  }

  private async requestNotifierFallbackUpdate(
    npmSettings: NpmSettings,
    effectiveBefore: Date | undefined,
    originalError?: unknown,
  ): Promise<UpdateInfo | undefined> {
    if (!this.canUseNotifierFallback(npmSettings, effectiveBefore)) {
      if (originalError instanceof Error) {
        throw originalError
      }

      throw new Error(
        `Unable to safely resolve update metadata for ${this.options.pkg.name}`,
      )
    }

    const update = await this.requestUpdate()

    if (!update) {
      return undefined
    }

    return this.attachInstallTarget(update, {
      packageSpec: update.latest,
    })
  }

  private resolveNpmSettings(packageName: string): NpmSettings {
    const packageScope =
      packageName.charAt(0) === '@' ? packageName.split('/')[0] : undefined
    const scopedRegistry = packageScope
      ? this.readNpmConfig(`${packageScope}:registry`)
      : undefined

    return {
      before: parseNpmDate(this.readNpmConfig('before')),
      registryUrl:
        this.options.registryUrl ||
        scopedRegistry ||
        this.readNpmConfig('registry'),
      tag: this.readNpmConfig('tag') || 'latest',
    }
  }

  private resolveTaggedPackageSpec(
    metadata: PackageMetadata,
    requestedTag: string,
    taggedVersion: string,
  ): string {
    if (
      metadata['dist-tags'] &&
      metadata['dist-tags'][requestedTag] === taggedVersion
    ) {
      return requestedTag
    }

    if (
      metadata['dist-tags'] &&
      metadata['dist-tags'].latest === taggedVersion
    ) {
      return 'latest'
    }

    return taggedVersion
  }

  private resolveTaggedVersion(
    metadata: PackageMetadata,
    tag: string,
  ): string | undefined {
    if (metadata['dist-tags'] && metadata['dist-tags'][tag]) {
      return metadata['dist-tags'][tag]
    }

    if (metadata['dist-tags']) {
      return metadata['dist-tags'].latest
    }

    return undefined
  }
}

function normalizeOptions(options: UpdaterOptions): NormalizedUpdaterOptions {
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

function parseNpmDate(value?: string): Date | undefined {
  if (!value) {
    return undefined
  }

  const parsedDate = new Date(value)

  if (isNaN(parsedDate.getTime())) {
    return undefined
  }

  return parsedDate
}

function normalizeRegistryUrl(value: string): string {
  return value.trim().replace(/\/+$/, '').toLowerCase()
}

function formatCommandForDisplay(file: string, args: string[]): string {
  return [file].concat(args).map(formatCommandTokenForDisplay).join(' ')
}

function formatCommandTokenForDisplay(value: string): string {
  if (!value) {
    return '""'
  }

  if (!/[\s"'`$&|;<>]/.test(value)) {
    return value
  }

  return `"${value.replace(/["\\$`]/g, '\\$&')}"`
}

function splitCommand(command: string): string[] {
  const trimmedCommand = command.trim()

  if (!trimmedCommand) {
    throw new Error('installCommand must not be empty')
  }

  const tokens: string[] = []
  let current = ''
  let escapeNext = false
  let quote: string | undefined
  let tokenStarted = false

  for (const character of trimmedCommand) {
    if (escapeNext) {
      current += character
      tokenStarted = true
      escapeNext = false
      continue
    }

    if (quote) {
      if (character === quote) {
        quote = undefined
        continue
      }

      if (quote === '"' && character === '\\') {
        escapeNext = true
        tokenStarted = true
        continue
      }

      current += character
      tokenStarted = true
      continue
    }

    if (character === '"' || character === "'") {
      quote = character
      tokenStarted = true
      continue
    }

    if (character === '\\') {
      escapeNext = true
      tokenStarted = true
      continue
    }

    if (/\s/.test(character)) {
      if (tokenStarted) {
        tokens.push(current)
        current = ''
        tokenStarted = false
      }
      continue
    }

    current += character
    tokenStarted = true
  }

  if (quote) {
    throw new Error('installCommand contains an unterminated quote')
  }

  if (escapeNext) {
    throw new Error('installCommand ends with an incomplete escape sequence')
  }

  if (tokenStarted) {
    tokens.push(current)
  }

  if (!tokens.length) {
    throw new Error('installCommand must include an executable name')
  }

  return tokens
}
