const fs = require('fs')
const os = require('os')
const path = require('path')
const rootPackage = require('../package.json')

const { loadUpdater } = require('./helpers/load-updater')

describe('Updater', () => {
  it('reads package metadata from disk', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-updater-'))
    const packagePath = path.join(tempDir, 'package.json')

    fs.writeFileSync(
      packagePath,
      JSON.stringify({
        name: 'acme-cli',
        version: '1.2.3',
      }),
    )

    const { readPackage } = loadUpdater()

    expect(readPackage(packagePath)).toEqual({
      name: 'acme-cli',
      version: '1.2.3',
    })
  })

  it('auto-detects the importing package when createUpdater is called without pkg', () => {
    const nextVersion = '0.0.2'
    const { createUpdater, execFileSyncMock, updateNotifierMock } = loadUpdater(
      {
        npmViewBody: JSON.stringify({
          'dist-tags': {
            latest: nextVersion,
          },
          time: {
            [rootPackage.version]: '2026-05-01T00:00:00.000Z',
            [nextVersion]: '2026-05-02T00:00:00.000Z',
          },
          versions: [rootPackage.version, nextVersion],
        }),
      },
    )
    const updater = createUpdater()

    return updater.check().then((result) => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        'npm',
        [
          'view',
          '--json',
          '--registry=https://registry.npmjs.org/',
          rootPackage.name,
          'versions',
          'time',
          'dist-tags',
        ],
        expect.objectContaining({
          cwd: path.resolve(__dirname, '..'),
        }),
      )
      expect(updateNotifierMock).not.toHaveBeenCalled()
      expect(result).toEqual({
        ageMs: expect.any(Number),
        current: rootPackage.version,
        latest: nextVersion,
        name: rootPackage.name,
        publishedAt: '2026-05-02T00:00:00.000Z',
        type: 'patch',
      })
    })
  })

  it('applies the default release-age gate to zero-config updaters', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-10T00:00:00.000Z').getTime()
    const nextVersion = '0.0.2'
    const { createUpdater, execFileMock, updateNotifierMock } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: nextVersion,
        },
        time: {
          [rootPackage.version]: '2026-05-01T00:00:00.000Z',
          [nextVersion]: '2026-05-09T00:00:00.000Z',
        },
        versions: [rootPackage.version, nextVersion],
      }),
    })
    const updater = createUpdater()

    Date.now = jest.fn(() => currentTime)

    return updater.run().then(
      (result) => {
        expect(execFileMock).not.toHaveBeenCalled()
        expect(updateNotifierMock).not.toHaveBeenCalled()
        expect(result).toEqual({
          installed: false,
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('preserves the default release-age gate when minimumReleaseAgeMs is undefined', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-10T00:00:00.000Z').getTime()
    const nextVersion = '0.0.2'
    const { createUpdater, execFileMock, updateNotifierMock } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: nextVersion,
        },
        time: {
          [rootPackage.version]: '2026-05-01T00:00:00.000Z',
          [nextVersion]: '2026-05-09T00:00:00.000Z',
        },
        versions: [rootPackage.version, nextVersion],
      }),
    })
    const updater = createUpdater({
      minimumReleaseAgeMs: undefined,
    })

    Date.now = jest.fn(() => currentTime)

    return updater.run().then(
      (result) => {
        expect(execFileMock).not.toHaveBeenCalled()
        expect(updateNotifierMock).not.toHaveBeenCalled()
        expect(result).toEqual({
          installed: false,
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('lets callers disable the default release-age gate', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-10T00:00:00.000Z').getTime()
    const nextVersion = '0.0.2'
    const { createUpdater, updateNotifierMock } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: nextVersion,
        },
        time: {
          [rootPackage.version]: '2026-05-01T00:00:00.000Z',
          [nextVersion]: '2026-05-09T00:00:00.000Z',
        },
        versions: [rootPackage.version, nextVersion],
      }),
    })
    const updater = createUpdater({
      minimumReleaseAgeMs: 0,
    })

    Date.now = jest.fn(() => currentTime)

    return updater.check().then(
      (result) => {
        expect(updateNotifierMock).not.toHaveBeenCalled()
        expect(result).toEqual({
          ageMs: 24 * 60 * 60 * 1000,
          current: rootPackage.version,
          latest: nextVersion,
          name: rootPackage.name,
          publishedAt: '2026-05-09T00:00:00.000Z',
          type: 'patch',
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('lets callers pin auto-detection to an explicit packageFile', () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'auto-updater-workspace-'),
    )
    const packageDir = path.join(tempDir, 'packages', 'cli')
    const packageFile = path.join(packageDir, 'package.json')

    fs.mkdirSync(packageDir, { recursive: true })
    fs.writeFileSync(
      packageFile,
      JSON.stringify({
        name: '@acme/cli',
        version: '3.0.0',
      }),
    )

    const { execFileSyncMock, updateNotifierMock, updater } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '3.1.0',
        },
        time: {
          '3.0.0': '2026-05-01T00:00:00.000Z',
          '3.1.0': '2026-05-02T00:00:00.000Z',
        },
        versions: ['3.0.0', '3.1.0'],
      }),
    })
    const monorepoUpdater = updater.extend({ packageFile })

    return monorepoUpdater.check().then((result) => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        'npm',
        [
          'view',
          '--json',
          '--registry=https://registry.npmjs.org/',
          '@acme/cli',
          'versions',
          'time',
          'dist-tags',
        ],
        expect.objectContaining({
          cwd: packageDir,
        }),
      )
      expect(updateNotifierMock).not.toHaveBeenCalled()
      expect(result).toEqual({
        ageMs: expect.any(Number),
        current: '3.0.0',
        latest: '3.1.0',
        name: '@acme/cli',
        publishedAt: '2026-05-02T00:00:00.000Z',
        type: 'minor',
      })
    })
  })

  it('lets callers supply a custom packageResolver', () => {
    const { createUpdater, execFileSyncMock, updateNotifierMock } = loadUpdater(
      {
        npmViewBody: JSON.stringify({
          'dist-tags': {
            latest: '4.1.0',
          },
          time: {
            '4.0.0': '2026-05-01T00:00:00.000Z',
            '4.1.0': '2026-05-02T00:00:00.000Z',
          },
          versions: ['4.0.0', '4.1.0'],
        }),
      },
    )
    const updater = createUpdater({
      minimumReleaseAgeMs: 0,
      packageResolver() {
        return {
          cwd: '/tmp/custom-resolver-app',
          pkg: {
            name: '@acme/custom-resolver-cli',
            version: '4.0.0',
          },
        }
      },
    })

    return updater.check().then((result) => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        'npm',
        [
          'view',
          '--json',
          '--registry=https://registry.npmjs.org/',
          '@acme/custom-resolver-cli',
          'versions',
          'time',
          'dist-tags',
        ],
        expect.objectContaining({
          cwd: '/tmp/custom-resolver-app',
        }),
      )
      expect(updateNotifierMock).not.toHaveBeenCalled()
      expect(result).toEqual({
        ageMs: expect.any(Number),
        current: '4.0.0',
        latest: '4.1.0',
        name: '@acme/custom-resolver-cli',
        publishedAt: '2026-05-02T00:00:00.000Z',
        type: 'minor',
      })
    })
  })

  it('lets callers extend the zero-config updater defaults', () => {
    const nextVersion = '0.0.2'
    const { execFileMock, execMock, updater } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: nextVersion,
        },
        time: {
          [rootPackage.version]: '2026-05-01T00:00:00.000Z',
          [nextVersion]: '2026-05-02T00:00:00.000Z',
        },
        versions: [rootPackage.version, nextVersion],
      }),
      stdout: 'installed',
    })
    const configuredUpdater = updater.extend({
      autoInstall: true,
      cwd: '/tmp/auto-updater-app',
      minimumReleaseAgeMs: 0,
    })

    return configuredUpdater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        ['install', '-g', `${rootPackage.name}@${nextVersion}`],
        {
          cwd: '/tmp/auto-updater-app',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command: `npm install -g ${rootPackage.name}@${nextVersion}`,
        installed: true,
        stderr: '',
        stdout: 'installed',
        update: {
          ageMs: expect.any(Number),
          current: rootPackage.version,
          latest: nextVersion,
          name: rootPackage.name,
          publishedAt: '2026-05-02T00:00:00.000Z',
          type: 'patch',
        },
      })
    })
  })

  it('checks the host package instead of this library package', () => {
    const update = {
      current: '1.0.0',
      latest: '1.1.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const pkg = {
      name: 'acme-cli',
      version: '1.0.0',
    }
    const { Updater, execFileSyncMock, updateNotifierMock } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.1.0',
        },
        time: {},
        versions: ['1.0.0', '1.1.0'],
      }),
    })
    const updater = new Updater({ pkg })

    return updater.check().then((result) => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        'npm',
        [
          'view',
          '--json',
          '--registry=https://registry.npmjs.org/',
          'acme-cli',
          'versions',
          'time',
          'dist-tags',
        ],
        expect.any(Object),
      )
      expect(updateNotifierMock).not.toHaveBeenCalled()
      expect(result).toEqual(update)
    })
  })

  it('falls back to update-notifier when npm metadata lookup fails', () => {
    const update = {
      current: '1.0.0',
      latest: '1.1.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const pkg = {
      name: 'acme-cli',
      version: '1.0.0',
    }
    const { Updater, updateNotifierMock } = loadUpdater({
      npmViewError: new Error('npm view failed'),
      update,
    })
    const updater = new Updater({ pkg })

    return updater.check().then((result) => {
      expect(updateNotifierMock).toHaveBeenCalledWith(
        expect.objectContaining({
          pkg,
          updateCheckInterval: 0,
        }),
      )
      expect(result).toEqual(update)
    })
  })

  it('pins the install command to the notifier version when npm metadata lookup falls back', () => {
    const update = {
      current: '1.0.0',
      latest: '1.1.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const { Updater, execFileMock, execMock, updateNotifierMock } = loadUpdater(
      {
        npmViewError: new Error('npm view failed'),
        stdout: 'installed',
        update,
      },
    )
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(updateNotifierMock).toHaveBeenCalled()
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        ['install', '-g', 'acme-cli@1.1.0'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command: 'npm install -g acme-cli@1.1.0',
        installed: true,
        stderr: '',
        stdout: 'installed',
        update,
      })
    })
  })

  it('installs the discovered version when a caller passes a plain copied update object', () => {
    let tagReads = 0
    const { Updater, execFileMock, execMock } = loadUpdater({
      execFileSyncImplementation(file, args) {
        if (args[0] === 'config' && args[1] === 'get') {
          const key = args[2]

          if (key === 'registry') {
            return 'https://registry.npmjs.org/\n'
          }

          if (key === 'tag') {
            tagReads += 1
            return tagReads === 1 ? 'next\n' : 'latest\n'
          }

          return 'undefined\n'
        }

        if (args[0] === 'view') {
          return JSON.stringify({
            'dist-tags': {
              latest: '1.0.0',
              next: '1.1.0',
            },
            time: {
              '1.0.0': '2026-05-01T00:00:00.000Z',
              '1.1.0': '2026-05-02T00:00:00.000Z',
            },
            versions: ['1.0.0', '1.1.0'],
          })
        }

        return ''
      },
      stdout: 'installed',
    })
    const updater = new Updater({
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater
      .check()
      .then((update) => {
        expect(update).toEqual({
          ageMs: expect.any(Number),
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          publishedAt: '2026-05-02T00:00:00.000Z',
          type: 'minor',
        })

        return updater.install({
          ageMs: update.ageMs,
          current: update.current,
          latest: update.latest,
          name: update.name,
          publishedAt: update.publishedAt,
          type: update.type,
        })
      })
      .then((result) => {
        expect(execMock).not.toHaveBeenCalled()
        expect(execFileMock).toHaveBeenCalledWith(
          'npm',
          ['install', '-g', 'acme-cli@1.1.0'],
          {
            cwd: '/tmp/acme-cli',
          },
          expect.any(Function),
        )
        expect(result).toEqual({
          command: 'npm install -g acme-cli@1.1.0',
          stderr: '',
          stdout: 'installed',
        })
      })
  })

  it('installs the originally checked version when the npm tag changes before install', () => {
    let tagReads = 0
    const { Updater, execFileMock, execMock } = loadUpdater({
      execFileSyncImplementation(file, args) {
        if (args[0] === 'config' && args[1] === 'get') {
          const key = args[2]

          if (key === 'registry') {
            return 'https://registry.npmjs.org/\n'
          }

          if (key === 'tag') {
            tagReads += 1
            return tagReads === 1 ? 'next\n' : 'latest\n'
          }

          return 'undefined\n'
        }

        if (args[0] === 'view') {
          return JSON.stringify({
            'dist-tags': {
              latest: '1.0.0',
              next: '1.1.0',
            },
            time: {
              '1.0.0': '2026-05-01T00:00:00.000Z',
              '1.1.0': '2026-05-02T00:00:00.000Z',
            },
            versions: ['1.0.0', '1.1.0'],
          })
        }

        return ''
      },
      stdout: 'installed',
    })
    const updater = new Updater({
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater
      .check()
      .then((update) => {
        expect(update).toEqual({
          ageMs: expect.any(Number),
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          publishedAt: '2026-05-02T00:00:00.000Z',
          type: 'minor',
        })

        return updater.install(update)
      })
      .then((result) => {
        expect(execMock).not.toHaveBeenCalled()
        expect(execFileMock).toHaveBeenCalledWith(
          'npm',
          ['install', '-g', 'acme-cli@1.1.0'],
          {
            cwd: '/tmp/acme-cli',
          },
          expect.any(Function),
        )
        expect(result).toEqual({
          command: 'npm install -g acme-cli@1.1.0',
          stderr: '',
          stdout: 'installed',
        })
      })
  })

  it('executes default installs without shell interpretation when registry values contain shell metacharacters', () => {
    const hostileRegistry = 'https://registry.acme.test/;echo injected'
    const { Updater, execFileMock, execMock } = loadUpdater({
      npmConfig: {
        registry: hostileRegistry,
      },
      stdout: 'installed',
      update: {
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        type: 'minor',
      },
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        ['install', '-g', `--registry=${hostileRegistry}`, 'acme-cli@1.1.0'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result.command).toBe(
        `npm install -g "--registry=${hostileRegistry}" acme-cli@1.1.0`,
      )
    })
  })

  it('executes custom install command strings without shell interpretation', () => {
    const { Updater, execFileMock, execMock } = loadUpdater({
      stdout: 'installed',
      update: {
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        type: 'minor',
      },
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      installCommand: 'pnpm add -g acme-cli@latest && echo injected',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'pnpm',
        ['add', '-g', 'acme-cli@latest', '&&', 'echo', 'injected'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result.command).toBe(
        'pnpm add -g acme-cli@latest "&&" echo injected',
      )
    })
  })

  it('preserves quoted Windows executable paths in string install commands', () => {
    const { Updater, execFileMock, execMock } = loadUpdater({
      stdout: 'installed',
      update: {
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        type: 'minor',
      },
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      installCommand:
        '"C:\\Program Files\\nodejs\\npm.cmd" install -g acme-cli@latest',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'C:\\Program Files\\nodejs\\npm.cmd',
        ['install', '-g', 'acme-cli@latest'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result.command).toBe(
        '"C:\\Program Files\\nodejs\\npm.cmd" install -g acme-cli@latest',
      )
    })
  })

  it('preserves unquoted Windows executable paths in string install commands', () => {
    const update = {
      current: '1.0.0',
      latest: '1.1.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const { Updater, execFileMock, execMock } = loadUpdater({
      stdout: 'installed',
      update,
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      installCommand: 'C:\\tools\\npm.cmd install -g acme-cli@latest',
      minimumReleaseAgeMs: 0,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'C:\\tools\\npm.cmd',
        ['install', '-g', 'acme-cli@latest'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command: 'C:\\tools\\npm.cmd install -g acme-cli@latest',
        installed: true,
        stderr: '',
        stdout: 'installed',
        update,
      })
    })
  })

  it('executes structured install command overrides without shell interpretation', () => {
    const { Updater, execFileMock, execMock } = loadUpdater({
      stdout: 'installed',
      update: {
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        type: 'minor',
      },
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      installCommand: (update) => ({
        args: ['add', '-g', `${update.name}@latest`],
        displayCommand: `pnpm add -g ${update.name}@latest`,
        file: 'pnpm',
      }),
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'pnpm',
        ['add', '-g', 'acme-cli@latest'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result.command).toBe('pnpm add -g acme-cli@latest')
    })
  })

  it('does not fall back to update-notifier when npm tag resolution is required', () => {
    const npmViewError = new Error('npm view failed')
    const { Updater, updateNotifierMock } = loadUpdater({
      npmConfig: {
        tag: 'next',
      },
      npmViewError,
      update: {
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        type: 'minor',
      },
    })
    const updater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.check().then(
      () => {
        throw new Error('Expected updater.check() to reject')
      },
      (error) => {
        expect(error).toBe(npmViewError)
        expect(updateNotifierMock).not.toHaveBeenCalled()
      },
    )
  })

  it('treats identical current and latest versions as up to date', () => {
    const pkg = {
      name: 'acme-cli',
      version: '1.0.0',
    }
    const { Updater } = loadUpdater({
      update: {
        current: '1.0.0',
        latest: '1.0.0',
        name: 'acme-cli',
        type: 'latest',
      },
    })
    const updater = new Updater({ pkg })
    const upToDateListener = jest.fn()

    updater.on('up-to-date', upToDateListener)

    return updater.check().then((result) => {
      expect(result).toBeUndefined()
      expect(upToDateListener).toHaveBeenCalledWith(pkg)
    })
  })

  it('notifies without installing when autoInstall is disabled', () => {
    const logger = {
      log: jest.fn(),
    }
    const update = {
      current: '1.0.0',
      latest: '1.1.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const { Updater, execFileMock, execMock } = loadUpdater({ update })
    const updater = new Updater({
      logger,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(result).toEqual({
        command: 'npm install -g acme-cli@1.1.0',
        installed: false,
        update,
      })
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).not.toHaveBeenCalled()
      expect(logger.log).toHaveBeenCalledWith(
        'acme-cli 1.0.0 -> 1.1.0. Run "npm install -g acme-cli@1.1.0" to update.',
      )
    })
  })

  it('does not log a notification when shouldNotify is false', () => {
    const logger = {
      log: jest.fn(),
    }
    const update = {
      current: '1.0.0',
      latest: '1.1.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const { Updater, execFileMock, execMock } = loadUpdater({ update })
    const updater = new Updater({
      logger,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
      shouldNotify: false,
    })

    return updater.run().then((result) => {
      expect(result).toEqual({
        command: 'npm install -g acme-cli@1.1.0',
        installed: false,
        update,
      })
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).not.toHaveBeenCalled()
      expect(logger.log).not.toHaveBeenCalled()
    })
  })

  it('installs the latest version when autoInstall is enabled', () => {
    const update = {
      current: '1.0.0',
      latest: '2.0.0',
      name: 'acme-cli',
      type: 'major',
    }
    const { Updater, execFileMock } = loadUpdater({
      stderr: 'warning',
      stdout: 'installed',
      update,
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        ['install', '-g', 'acme-cli@2.0.0'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command: 'npm install -g acme-cli@2.0.0',
        installed: true,
        stderr: 'warning',
        stdout: 'installed',
        update,
      })
    })
  })

  it('surfaces installation failures through the promise and event channel', () => {
    const installError = new Error('permission denied')
    const { Updater } = loadUpdater({
      execError: installError,
      stderr: 'EACCES',
      stdout: '',
      update: {
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        type: 'minor',
      },
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })
    const installErrorListener = jest.fn()

    updater.on('install-error', installErrorListener)

    return updater.run().then(
      () => {
        throw new Error('Expected updater.run() to reject')
      },
      (error) => {
        expect(error).toBe(installError)
        expect(installErrorListener).toHaveBeenCalledWith(
          expect.objectContaining({
            command: 'npm install -g acme-cli@1.1.0',
            cwd: '/tmp/acme-cli',
            error: installError,
            stderr: 'EACCES',
            stdout: '',
          }),
        )
      },
    )
  })

  it('defers updates that are newer than the configured minimum release age', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-31T00:00:00.000Z').getTime()
    const deferredListener = jest.fn()
    const {
      Updater,
      execFileMock,
      execMock,
      execFileSyncMock,
      updateNotifierMock,
    } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.1.0',
        },
        time: {
          '1.0.0': '2026-05-01T00:00:00.000Z',
          '1.1.0': '2026-05-30T18:00:00.000Z',
        },
        versions: ['1.0.0', '1.1.0'],
      }),
    })
    const updater = new Updater({
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => currentTime)
    updater.on('update-deferred-by-age', deferredListener)

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          installed: false,
        })
        expect(execMock).not.toHaveBeenCalled()
        expect(execFileMock).not.toHaveBeenCalled()
        expect(updateNotifierMock).not.toHaveBeenCalled()
        expect(execFileSyncMock).toHaveBeenCalledWith(
          'npm',
          [
            'view',
            '--json',
            '--registry=https://registry.npmjs.org/',
            'acme-cli',
            'versions',
            'time',
            'dist-tags',
          ],
          expect.any(Object),
        )
        expect(deferredListener).toHaveBeenCalledWith({
          minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
          update: {
            ageMs: 6 * 60 * 60 * 1000,
            current: '1.0.0',
            latest: '1.1.0',
            name: 'acme-cli',
            publishedAt: '2026-05-30T18:00:00.000Z',
            type: 'minor',
          },
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('defers updates without crashing when npm publish time metadata is invalid', () => {
    const deferredListener = jest.fn()
    const { Updater } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.1.0',
        },
        time: {
          '1.1.0': 'not-a-date',
        },
        versions: ['1.0.0', '1.1.0'],
      }),
    })
    const updater = new Updater({
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    updater.on('update-deferred-by-age', deferredListener)

    return updater.run().then((result) => {
      expect(result).toEqual({
        installed: false,
      })
      expect(deferredListener).toHaveBeenCalledWith({
        minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
        update: {
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          type: 'minor',
        },
      })
    })
  })

  it('allows sufficiently aged updates and enriches them with publish metadata', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-31T00:00:00.000Z').getTime()
    const { Updater } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.1.0',
        },
        time: {
          '1.0.0': '2026-05-01T00:00:00.000Z',
          '1.1.0': '2026-05-20T00:00:00.000Z',
        },
        versions: ['1.0.0', '1.1.0'],
      }),
    })
    const updater = new Updater({
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => currentTime)

    return updater.check().then(
      (result) => {
        expect(result).toEqual({
          ageMs: 11 * 24 * 60 * 60 * 1000,
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          publishedAt: '2026-05-20T00:00:00.000Z',
          type: 'minor',
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('uses the newest version allowed by the effective npm before cutoff', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-31T00:00:00.000Z').getTime()
    const { Updater, execFileMock } = loadUpdater({
      stderr: '',
      stdout: 'installed',
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.2.0',
        },
        time: {
          '1.0.0': '2026-05-01T00:00:00.000Z',
          '1.1.0': '2026-05-29T00:00:00.000Z',
          '1.2.0': '2026-05-30T18:00:00.000Z',
        },
        versions: ['1.0.0', '1.1.0', '1.2.0'],
      }),
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => currentTime)

    return updater.run().then(
      (result) => {
        expect(execFileMock).toHaveBeenCalledWith(
          'npm',
          [
            'install',
            '-g',
            '--before=2026-05-30T00:00:00.000Z',
            'acme-cli@1.1.0',
          ],
          {
            cwd: '/tmp/acme-cli',
          },
          expect.any(Function),
        )
        expect(result).toEqual({
          command:
            'npm install -g --before=2026-05-30T00:00:00.000Z acme-cli@1.1.0',
          installed: true,
          stderr: '',
          stdout: 'installed',
          update: {
            ageMs: 2 * 24 * 60 * 60 * 1000,
            current: '1.0.0',
            latest: '1.1.0',
            name: 'acme-cli',
            publishedAt: '2026-05-29T00:00:00.000Z',
            type: 'minor',
          },
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('prefers a stricter npm before setting over the computed minimum release age cutoff', () => {
    const realDateNow = Date.now
    const currentTime = new Date('2026-05-31T00:00:00.000Z').getTime()
    const { Updater } = loadUpdater({
      npmConfig: {
        before: '2026-05-28T00:00:00.000Z',
      },
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.2.0',
        },
        time: {
          '1.0.0': '2026-05-01T00:00:00.000Z',
          '1.1.0': '2026-05-27T00:00:00.000Z',
          '1.2.0': '2026-05-29T00:00:00.000Z',
        },
        versions: ['1.0.0', '1.1.0', '1.2.0'],
      }),
    })
    const updater = new Updater({
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => currentTime)

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          command:
            'npm install -g --before=2026-05-28T00:00:00.000Z acme-cli@1.1.0',
          installed: false,
          update: {
            ageMs: 4 * 24 * 60 * 60 * 1000,
            current: '1.0.0',
            latest: '1.1.0',
            name: 'acme-cli',
            publishedAt: '2026-05-27T00:00:00.000Z',
            type: 'minor',
          },
        })
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('uses the configured npm tag to resolve and pin the install version', () => {
    const { Updater, execFileMock, execMock, updateNotifierMock } = loadUpdater(
      {
        npmConfig: {
          tag: 'next',
        },
        npmViewBody: JSON.stringify({
          'dist-tags': {
            latest: '1.0.0',
            next: '1.1.0',
          },
          time: {
            '1.0.0': '2026-05-01T00:00:00.000Z',
            '1.1.0': '2026-05-02T00:00:00.000Z',
          },
          versions: ['1.0.0', '1.1.0'],
        }),
        stdout: 'installed',
      },
    )
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(updateNotifierMock).not.toHaveBeenCalled()
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        ['install', '-g', 'acme-cli@1.1.0'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command: 'npm install -g acme-cli@1.1.0',
        installed: true,
        stderr: '',
        stdout: 'installed',
        update: {
          ageMs: expect.any(Number),
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          publishedAt: '2026-05-02T00:00:00.000Z',
          type: 'minor',
        },
      })
    })
  })

  it('uses the configured npm registry in install commands when it is non-default', () => {
    const { Updater, execFileMock, execMock, updateNotifierMock } = loadUpdater(
      {
        npmConfig: {
          registry: 'https://registry.acme.test/',
        },
        npmViewBody: JSON.stringify({
          'dist-tags': {
            latest: '1.1.0',
          },
          time: {
            '1.0.0': '2026-05-01T00:00:00.000Z',
            '1.1.0': '2026-05-02T00:00:00.000Z',
          },
          versions: ['1.0.0', '1.1.0'],
        }),
        stdout: 'installed',
      },
    )
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(updateNotifierMock).not.toHaveBeenCalled()
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        [
          'install',
          '-g',
          '--registry=https://registry.acme.test/',
          'acme-cli@1.1.0',
        ],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command:
          'npm install -g --registry=https://registry.acme.test/ acme-cli@1.1.0',
        installed: true,
        stderr: '',
        stdout: 'installed',
        update: {
          ageMs: expect.any(Number),
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          publishedAt: '2026-05-02T00:00:00.000Z',
          type: 'minor',
        },
      })
    })
  })
})
