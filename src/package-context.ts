import { existsSync, readFileSync, statSync } from 'fs'
import { dirname, resolve as resolvePath } from 'path'
import type {
  CreateUpdaterOptions,
  PackageReference,
  UpdaterOptions,
} from './contracts'
import { assertValidPackageName } from './validation'

export const DEFAULT_MINIMUM_RELEASE_AGE_MS = 7 * 24 * 60 * 60 * 1000

interface ResolvedPackageContext {
  cwd: string
  pkg: PackageReference
}

export function readPackage(filePath: string): PackageReference {
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function normalizeCreateUpdaterOptions(
  options: CreateUpdaterOptions = {},
): CreateUpdaterOptions {
  return Object.assign({}, options, {
    minimumReleaseAgeMs:
      options.minimumReleaseAgeMs ?? DEFAULT_MINIMUM_RELEASE_AGE_MS,
  })
}

export function resolveUpdaterOptions(
  options: CreateUpdaterOptions,
): UpdaterOptions {
  const normalizedOptions = normalizeCreateUpdaterOptions(options)
  const { packageFile, ...updaterOptions } = normalizedOptions

  if (normalizedOptions.pkg) {
    if (packageFile) {
      throw new Error('Pass either pkg or packageFile, not both')
    }

    return Object.assign({}, updaterOptions, {
      pkg: normalizedOptions.pkg,
    })
  }

  const packageContext = resolvePackage(packageFile)

  return Object.assign({}, updaterOptions, {
    cwd: packageContext.cwd,
    pkg: packageContext.pkg,
  })
}

function resolvePackage(packageFile?: string): ResolvedPackageContext {
  const resolvedPackageFile = packageFile
    ? resolvePath(packageFile)
    : detectHostPackageFile()

  return {
    cwd: dirname(resolvedPackageFile),
    pkg: validatePackage(readPackage(resolvedPackageFile)),
  }
}

function detectHostPackageFile(): string {
  const candidates = collectHostPackageCandidates()

  for (const candidate of candidates) {
    const packageFile = findNearestPackageFile(candidate)

    if (packageFile) {
      return packageFile
    }
  }

  throw new Error(
    'Unable to detect host package.json automatically. Pass pkg to new Updater({ pkg }) or pkg/packageFile to createUpdater() or updater.extend().',
  )
}

function collectHostPackageCandidates(): string[] {
  // Prefer the importer chain so zero-config resolves the host app before cwd.
  const candidates: string[] = []
  let currentModule = module.parent

  while (currentModule) {
    if (currentModule.filename) {
      candidates.push(currentModule.filename)
    }

    currentModule = currentModule.parent
  }

  if (require.main && require.main.filename) {
    candidates.push(require.main.filename)
  }

  if (process.argv[1]) {
    candidates.push(process.argv[1])
  }

  return Array.from(
    new Set(candidates.map((candidate) => resolvePath(candidate))),
  )
}

function findNearestPackageFile(startPath: string): string | undefined {
  let currentDirectory = resolveSearchDirectory(startPath)

  while (true) {
    const packageFile = resolvePath(currentDirectory, 'package.json')

    if (existsSync(packageFile)) {
      return packageFile
    }

    const parentDirectory = dirname(currentDirectory)

    if (parentDirectory === currentDirectory) {
      return undefined
    }

    currentDirectory = parentDirectory
  }
}

function resolveSearchDirectory(startPath: string): string {
  const resolvedPath = resolvePath(startPath)

  if (!existsSync(resolvedPath)) {
    return dirname(resolvedPath)
  }

  return statSync(resolvedPath).isDirectory()
    ? resolvedPath
    : dirname(resolvedPath)
}

function validatePackage(pkg: PackageReference): PackageReference {
  if (!pkg || !pkg.name || !pkg.version) {
    throw new Error('package context must include pkg.name and pkg.version')
  }

  assertValidPackageName(pkg.name, 'package context pkg.name')

  return pkg
}
