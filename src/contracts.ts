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

export interface PackageContext {
  cwd: string
  pkg: PackageReference
}

export type PackageContextResolver = (
  options: CreateUpdaterOptions,
) => PackageContext

export interface CreateUpdaterOptions extends Omit<
  Partial<UpdaterOptions>,
  'pkg'
> {
  packageFile?: string
  packageResolver?: PackageContextResolver
  pkg?: PackageReference
}
