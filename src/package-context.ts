import { existsSync, readFileSync, statSync } from 'fs'
import { dirname, resolve as resolvePath } from 'path'
import type {
  CreateUpdaterOptions,
  PackageContext,
  PackageReference,
  UpdaterOptions,
} from './contracts'
import {
  DEFAULT_CREATE_UPDATER_OPTIONS,
  DEFAULT_MINIMUM_RELEASE_AGE_MS,
} from './defaults'

export function readPackage(filePath: string): PackageReference {
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function normalizeCreateUpdaterOptions(
  options: CreateUpdaterOptions = {},
): CreateUpdaterOptions {
  return Object.assign({}, DEFAULT_CREATE_UPDATER_OPTIONS, options, {
    minimumReleaseAgeMs:
      options.minimumReleaseAgeMs ?? DEFAULT_MINIMUM_RELEASE_AGE_MS,
  })
}

export function resolveUpdaterOptions(
  options: CreateUpdaterOptions,
): UpdaterOptions {
  const normalizedOptions = normalizeCreateUpdaterOptions(options)
  const { packageFile, packageResolver, ...updaterOptions } = normalizedOptions

  if (normalizedOptions.pkg) {
    return Object.assign({}, updaterOptions, {
      cwd:
        normalizedOptions.cwd ||
        (packageFile ? dirname(resolvePath(packageFile)) : undefined),
      pkg: normalizedOptions.pkg,
    })
  }

  const packageContext = packageResolver
    ? validatePackageContext(packageResolver(normalizedOptions))
    : resolvePackageContext(packageFile)

  return Object.assign({}, updaterOptions, {
    cwd: normalizedOptions.cwd || packageContext.cwd,
    pkg: packageContext.pkg,
  })
}

function resolvePackageContext(packageFile?: string): PackageContext {
  const resolvedPackageFile = packageFile
    ? resolvePath(packageFile)
    : detectHostPackageFile()

  return validatePackageContext({
    cwd: dirname(resolvedPackageFile),
    pkg: readPackage(resolvedPackageFile),
  })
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
    'Unable to detect host package.json automatically. Pass pkg to new Updater({ pkg }) or pkg, packageFile, or packageResolver to createUpdater() or updater.extend().',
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

  candidates.push(process.cwd())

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

function validatePackageContext(
  packageContext: PackageContext,
): PackageContext {
  if (!packageContext || !packageContext.cwd) {
    throw new Error('packageResolver must return a cwd value')
  }

  if (
    !packageContext.pkg ||
    !packageContext.pkg.name ||
    !packageContext.pkg.version
  ) {
    throw new Error('packageResolver must return pkg.name and pkg.version')
  }

  return packageContext
}
