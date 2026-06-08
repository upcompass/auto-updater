const { execFile, execFileSync } = require('child_process')
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')

const repoRoot = path.resolve(__dirname, '..')
const rootPackage = readJson(path.join(repoRoot, 'package.json'))
const libraryPackageName = rootPackage.name
const keepTemp = process.env.SMOKE_TEST_KEEP_TEMP === '1'
const smokePackageName = 'local-smoke-self-updating-cli'
const smokeVersions = [
  {
    publishedAt: '2024-01-01T00:00:00.000Z',
    version: '1.0.0',
  },
  {
    publishedAt: '2024-01-02T00:00:00.000Z',
    version: '1.1.0',
  },
]

let tempRoot = ''
let failed = true

main()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error)
    process.exitCode = 1
  })
  .finally(() => {
    if (!tempRoot) {
      return
    }

    if (keepTemp || failed) {
      console.log(`Smoke test workspace: ${tempRoot}`)
      return
    }

    fs.rmSync(tempRoot, {
      force: true,
      recursive: true,
    })
  })

async function main() {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-updater-smoke-'))

  const packDir = path.join(tempRoot, 'packs')
  const prefixDir = path.join(tempRoot, 'prefix')
  const cacheDir = path.join(tempRoot, 'npm-cache')
  const workspaceDir = path.join(tempRoot, 'workspace')

  fs.mkdirSync(packDir, { recursive: true })
  fs.mkdirSync(prefixDir, { recursive: true })
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.mkdirSync(workspaceDir, { recursive: true })

  const smokeEnv = Object.assign({}, process.env, {
    NO_UPDATE_NOTIFIER: '1',
    npm_config_audit: 'false',
    npm_config_cache: cacheDir,
    npm_config_fund: 'false',
    npm_config_prefix: prefixDir,
    npm_config_progress: 'false',
    npm_config_update_notifier: 'false',
  })

  console.log('Building library...')
  runNpmInherited(['run', 'build'], {
    cwd: repoRoot,
    env: smokeEnv,
  })

  const cliPackages = []

  const server = http.createServer((request, response) => {
    handleRegistryRequest(request, response, cliPackages)
  })

  await listen(server)

  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Failed to start local registry server')
  }

  const registryUrl = `http://127.0.0.1:${address.port}`
  const runtimeDependencyNames = collectInstalledDependencyClosure(
    Object.keys(rootPackage.dependencies || {}),
  )

  console.log('Creating smoke CLI tarballs...')
  smokeVersions.forEach((entry) => {
    cliPackages.push(
      createCliPackage(
        entry.version,
        runtimeDependencyNames,
        packDir,
        smokeEnv,
      ),
    )
  })

  const registryEnv = Object.assign({}, smokeEnv, {
    npm_config_registry: registryUrl,
  })

  try {
    console.log(`Installing ${smokePackageName}@1.0.0 into temporary prefix...`)
    runNpmInherited(['install', '-g', cliPackages[0].tarballPath], {
      cwd: workspaceDir,
      env: registryEnv,
    })

    const globalBinDir = getGlobalBinDir(workspaceDir, registryEnv)
    const binaryPath = path.join(globalBinDir, getBinaryName(smokePackageName))

    console.log('Running installed CLI to trigger self-update...')
    const firstRun = await runBinary(binaryPath, [], {
      env: registryEnv,
    })
    const firstResult = JSON.parse(firstRun.trim())

    if (!firstResult.result || firstResult.result.installed !== true) {
      throw new Error(
        `Expected smoke CLI to install an update, received: ${firstRun}`,
      )
    }

    console.log('Verifying installed CLI version...')
    const updatedVersion = (
      await runBinary(binaryPath, ['--version'], {
        env: registryEnv,
      })
    ).trim()

    if (updatedVersion !== smokeVersions[1].version) {
      throw new Error(
        `Expected installed CLI version ${smokeVersions[1].version}, received ${updatedVersion}`,
      )
    }

    console.log('Running installed CLI again to confirm it is up to date...')
    const secondRun = await runBinary(binaryPath, [], {
      env: registryEnv,
    })
    const secondResult = JSON.parse(secondRun.trim())

    if (secondResult.result && secondResult.result.update) {
      throw new Error(
        `Expected smoke CLI to be up to date after self-update, received: ${secondRun}`,
      )
    }

    console.log(
      `Smoke test passed: ${smokePackageName} updated from ${smokeVersions[0].version} to ${updatedVersion}`,
    )
    failed = false
  } finally {
    await close(server)
  }
}

function buildBundledLibraryManifest() {
  return {
    dependencies: rootPackage.dependencies,
    license: rootPackage.license,
    main: rootPackage.main,
    name: libraryPackageName,
    types: rootPackage.types,
    version: rootPackage.version,
  }
}

function buildCliDependencyMap(runtimeDependencyNames) {
  const dependencies = {
    [libraryPackageName]: rootPackage.version,
  }

  runtimeDependencyNames.forEach((name) => {
    dependencies[name] = readInstalledPackageManifest(name).version
  })

  return dependencies
}

function collectInstalledDependencyClosure(initialDependencyNames) {
  const queue = initialDependencyNames.slice()
  const visited = new Set()

  while (queue.length > 0) {
    const name = queue.shift()

    if (!name || visited.has(name)) {
      continue
    }

    visited.add(name)

    const packageManifest = readInstalledPackageManifest(name)
    const dependencyNames = Object.keys(
      Object.assign(
        {},
        packageManifest.dependencies || {},
        packageManifest.optionalDependencies || {},
      ),
    )

    dependencyNames.forEach((dependencyName) => {
      if (!visited.has(dependencyName)) {
        queue.push(dependencyName)
      }
    })
  }

  return Array.from(visited)
}

function copyDirectory(sourcePath, destinationPath) {
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true })
  fs.cpSync(sourcePath, destinationPath, {
    recursive: true,
  })
}

function copyInstalledPackage(packageName, destinationNodeModulesDir) {
  copyDirectory(
    getInstalledPackageDir(packageName),
    path.join(destinationNodeModulesDir, ...packageName.split('/')),
  )
}

function createCliPackage(version, runtimeDependencyNames, packDir, env) {
  const packageDir = path.join(tempRoot, `cli-${version}`)
  const bundledDependencyNames = [libraryPackageName].concat(
    runtimeDependencyNames,
  )
  const dependencies = buildCliDependencyMap(runtimeDependencyNames)
  const nodeModulesDir = path.join(packageDir, 'node_modules')
  const bundledLibraryDir = path.join(
    nodeModulesDir,
    ...libraryPackageName.split('/'),
  )

  fs.mkdirSync(packageDir, { recursive: true })
  fs.mkdirSync(nodeModulesDir, { recursive: true })
  fs.mkdirSync(bundledLibraryDir, { recursive: true })
  fs.writeFileSync(path.join(packageDir, 'index.js'), buildCliEntrypoint(), {
    encoding: 'utf8',
    mode: 0o755,
  })

  writeJson(
    path.join(bundledLibraryDir, 'package.json'),
    buildBundledLibraryManifest(),
  )
  copyDirectory(
    path.join(repoRoot, 'dist'),
    path.join(bundledLibraryDir, 'dist'),
  )

  runtimeDependencyNames.forEach((packageName) => {
    copyInstalledPackage(packageName, nodeModulesDir)
  })

  writeJson(path.join(packageDir, 'package.json'), {
    bin: {
      [smokePackageName]: './index.js',
    },
    bundleDependencies: bundledDependencyNames,
    dependencies,
    license: 'MIT',
    name: smokePackageName,
    private: false,
    version,
  })

  const pack = packPackage(packageDir, packDir, env)
  const manifest = readJson(path.join(packageDir, 'package.json'))

  return {
    manifest,
    pack,
    tarballPath: pack.tarballPath,
    version,
  }
}

function buildCliEntrypoint() {
  return [
    '#!/usr/bin/env node',
    "const { updater } = require('@upcompass/auto-updater')",
    '',
    "const pkg = require('./package.json')",
    '',
    "if (process.argv.includes('--version')) {",
    '  console.log(pkg.version)',
    '  process.exit(0)',
    '}',
    '',
    'const cliUpdater = updater.extend({',
    '  autoInstall: true,',
    '  shouldNotify: false',
    '})',
    '',
    'cliUpdater.run()',
    '  .then(result => {',
    '    console.log(JSON.stringify({ currentVersion: pkg.version, result }))',
    '  })',
    '  .catch(error => {',
    '    console.error(error && error.stack ? error.stack : error)',
    '    process.exit(1)',
    '  })',
    '',
  ].join('\n')
}

function buildPackument(cliPackages, registryUrl) {
  const packument = {
    'dist-tags': {
      latest: smokeVersions[1].version,
    },
    name: smokePackageName,
    time: {
      created: smokeVersions[0].publishedAt,
      modified: smokeVersions[1].publishedAt,
    },
    versions: {},
  }

  cliPackages.forEach((cliPackage) => {
    const publishedAt = smokeVersions.find(
      (entry) => entry.version === cliPackage.version,
    ).publishedAt

    packument.time[cliPackage.version] = publishedAt
    packument.versions[cliPackage.version] = Object.assign(
      {},
      cliPackage.manifest,
      {
        dist: {
          integrity: cliPackage.pack.integrity,
          shasum: cliPackage.pack.shasum,
          tarball: `${registryUrl}/${smokePackageName}/-/${cliPackage.pack.filename}`,
        },
      },
    )
  })

  return packument
}

function close(server) {
  return new Promise((resolve) => {
    server.close(() => {
      resolve()
    })
  })
}

function getBinaryName(packageName) {
  return process.platform === 'win32' ? `${packageName}.cmd` : packageName
}

function getBinaryExecution(binaryPath, args) {
  if (
    process.platform !== 'win32' ||
    path.extname(binaryPath).toLowerCase() !== '.cmd'
  ) {
    return {
      args,
      file: binaryPath,
    }
  }

  return {
    args: [
      '/d',
      '/s',
      '/c',
      [binaryPath].concat(args).map(quoteWindowsArgument).join(' '),
    ],
    file: process.env.comspec || process.env.ComSpec || 'cmd.exe',
  }
}

function getGlobalBinDir(cwd, env) {
  const globalPrefix = runNpm(['prefix', '-g'], {
    cwd,
    env,
  }).trim()

  return process.platform === 'win32'
    ? globalPrefix
    : path.join(globalPrefix, 'bin')
}

function getInstalledPackageDir(packageName) {
  const packageDir = path.join(
    repoRoot,
    'node_modules',
    ...packageName.split('/'),
  )

  if (!fs.existsSync(packageDir)) {
    throw new Error(
      `Missing installed package required for smoke test bundling: ${packageName}`,
    )
  }

  return packageDir
}

function getNpmExecutable() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm'
}

function quoteWindowsArgument(argument) {
  return `"${String(argument).replace(/"/g, '""')}"`
}

function handleRegistryRequest(request, response, cliPackages) {
  const baseUrl = 'http://127.0.0.1'
  const pathname = decodeURIComponent(new URL(request.url, baseUrl).pathname)
  const registryUrl = `http://${request.headers.host}`
  const packument = buildPackument(cliPackages, registryUrl)

  if (pathname === `/${smokePackageName}`) {
    respondWithJson(response, packument, request.method)
    return
  }

  const tarballPrefix = `/${smokePackageName}/-/`

  if (pathname.startsWith(tarballPrefix)) {
    const filename = pathname.slice(tarballPrefix.length)
    const cliPackage = cliPackages.find(
      (entry) => entry.pack.filename === filename,
    )

    if (!cliPackage) {
      respondNotFound(response)
      return
    }

    respondWithFile(response, cliPackage.tarballPath, request.method)
    return
  }

  respondNotFound(response)
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
}

function packPackage(cwd, packDir, env) {
  const existingFiles = new Set(fs.readdirSync(packDir))
  const output = runNpm(['pack', '--json', '--pack-destination', packDir], {
    cwd,
    env,
  })

  const pack = output.trim()
    ? JSON.parse(output)[0]
    : resolvePackedTarball(packDir, existingFiles)

  return Object.assign({}, pack, {
    tarballPath: path.join(packDir, pack.filename),
  })
}

function resolvePackedTarball(packDir, existingFiles) {
  const createdFiles = fs.readdirSync(packDir).filter((fileName) => {
    return fileName.endsWith('.tgz') && !existingFiles.has(fileName)
  })

  if (createdFiles.length !== 1) {
    throw new Error('npm pack did not report exactly one generated tarball')
  }

  return {
    filename: createdFiles[0],
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function readInstalledPackageManifest(packageName) {
  return readJson(
    path.join(getInstalledPackageDir(packageName), 'package.json'),
  )
}

function respondNotFound(response) {
  response.statusCode = 404
  response.end('Not found')
}

function respondWithFile(response, filePath, method) {
  const buffer = fs.readFileSync(filePath)

  response.statusCode = 200
  response.setHeader('content-length', String(buffer.length))
  response.setHeader('content-type', 'application/octet-stream')

  if (method === 'HEAD') {
    response.end()
    return
  }

  response.end(buffer)
}

function respondWithJson(response, body, method) {
  const serialized = JSON.stringify(body)

  response.statusCode = 200
  response.setHeader('content-length', String(Buffer.byteLength(serialized)))
  response.setHeader('content-type', 'application/json')

  if (method === 'HEAD') {
    response.end()
    return
  }

  response.end(serialized)
}

function runBinary(binaryPath, args, options) {
  return new Promise((resolve, reject) => {
    const execution = getBinaryExecution(binaryPath, args)

    execFile(
      execution.file,
      execution.args,
      Object.assign(
        {
          encoding: 'utf8',
          maxBuffer: 10 * 1024 * 1024,
        },
        options,
      ),
      (error, stdout, stderr) => {
        if (error) {
          error.stderr = stderr
          error.stdout = stdout
          reject(error)
          return
        }

        resolve(stdout)
      },
    )
  })
}

function runNpm(args, options) {
  return execFileSync(
    getNpmExecutable(),
    args,
    Object.assign(
      {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
      options,
    ),
  )
}

function runNpmInherited(args, options) {
  execFileSync(
    getNpmExecutable(),
    args,
    Object.assign(
      {
        stdio: 'inherit',
      },
      options,
    ),
  )
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}
