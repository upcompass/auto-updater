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
}

export interface UpdaterOptions {
  pkg: PackageReference
  autoInstall?: boolean
  cwd?: string
  logger?: Logger
  minimumReleaseAgeMs?: number
  shouldNotify?: boolean
}

export interface CreateUpdaterOptions extends Omit<
  Partial<UpdaterOptions>,
  'pkg'
> {
  packageFile?: string
  pkg?: PackageReference
}
