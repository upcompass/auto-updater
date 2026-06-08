const fs = require('fs')
const os = require('os')
const path = require('path')

const { loadUpdater } = require('./helpers/load-updater')

const npmCliPath = path.resolve(
  path.dirname(process.execPath),
  '..',
  'lib',
  'node_modules',
  'npm',
  'bin',
  'npm-cli.js',
)
const installCommandPattern = /^npm install -g acme-cli@1\.1\.0$/

function metadata(latest, publishedAt) {
  return JSON.stringify({
    'dist-tags': {
      latest,
    },
    time: publishedAt
      ? {
          [latest]: publishedAt,
        }
      : {},
  })
}

function metadataWithModified(latest, publishedAt, modifiedAt) {
  return JSON.stringify({
    'dist-tags': {
      latest,
    },
    time: {
      [latest]: publishedAt,
      modified: modifiedAt,
    },
  })
}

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

  it('checks public npm latest from the node-adjacent npm executable', () => {
    const { Updater, execFileSyncMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-02T00:00:00.000Z'),
    })
    const updater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.check().then((result) => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        process.execPath,
        [npmCliPath, 'view', '--json', 'acme-cli', 'time', 'dist-tags'],
        expect.objectContaining({
          cwd: path.dirname(process.execPath),
        }),
      )
      expect(result).toEqual({
        ageMs: expect.any(Number),
        current: '1.0.0',
        latest: '1.1.0',
        name: 'acme-cli',
        publishedAt: '2026-05-02T00:00:00.000Z',
        type: 'minor',
      })
    })
  })

  it('runs npm from the configured cwd so project npmrc policy is honored', () => {
    const npmCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-updater-'))
    const { Updater, execFileSyncMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-02T00:00:00.000Z'),
    })
    const updater = new Updater({
      cwd: npmCwd,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.check().then(() => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        process.execPath,
        [npmCliPath, 'config', 'get', 'min-release-age'],
        expect.objectContaining({
          cwd: npmCwd,
        }),
      )
    })
  })

  it('returns undefined when public npm latest is not newer', () => {
    const { Updater } = loadUpdater({
      npmViewBody: metadata('1.0.0'),
    })
    const updater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return expect(updater.check()).resolves.toBeUndefined()
  })

  it('defers public latest while it is inside the release-age window', () => {
    const realDateNow = Date.now
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-09T00:00:00.000Z'),
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 7 * 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-10T00:00:00.000Z').getTime())

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          installed: false,
        })
        expect(execFileMock).not.toHaveBeenCalled()
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('defers public latest when release-age metadata is missing', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.1.0'),
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 7 * 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(result).toEqual({
        installed: false,
      })
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  it('defers public latest while it is inside npm min-release-age', () => {
    const realDateNow = Date.now
    const { Updater, execFileMock } = loadUpdater({
      npmMinReleaseAge: '7',
      npmViewBody: metadata('1.1.0', '2026-05-02T00:00:00.000Z'),
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 0,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-03T00:00:00.000Z').getTime())

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          installed: false,
        })
        expect(execFileMock).not.toHaveBeenCalled()
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('defers public latest when package metadata was modified inside the release-age window', () => {
    const realDateNow = Date.now
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadataWithModified(
        '1.1.0',
        '2026-05-01T00:00:00.000Z',
        '2026-05-09T00:00:00.000Z',
      ),
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 7 * 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-10T00:00:00.000Z').getTime())

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          installed: false,
        })
        expect(execFileMock).not.toHaveBeenCalled()
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('notifies with the exact public npm install command when autoInstall is off', () => {
    const logger = {
      log: jest.fn(),
    }
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const updater = new Updater({
      logger,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execFileMock).not.toHaveBeenCalled()
      expect(result).toEqual({
        command: expect.stringMatching(installCommandPattern),
        installed: false,
        update: expect.objectContaining({
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          type: 'minor',
        }),
      })
      expect(logger.log).toHaveBeenCalledWith(
        'acme-cli 1.0.0 -> 1.1.0. Run "npm install -g acme-cli@1.1.0" to update.',
      )
    })
  })

  it('auto-installs the exact checked version globally from public npm', () => {
    const { Updater, execFileMock, execMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
      stdout: 'installed',
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        process.execPath,
        [npmCliPath, 'install', '-g', 'acme-cli@1.1.0'],
        expect.objectContaining({
          cwd: path.dirname(process.execPath),
          env: expect.not.objectContaining({
            NODE_OPTIONS: expect.any(String),
          }),
          maxBuffer: 10 * 1024 * 1024,
        }),
        expect.any(Function),
      )
      expect(result).toEqual({
        command: expect.stringMatching(installCommandPattern),
        installed: true,
        stderr: '',
        stdout: 'installed',
        update: expect.objectContaining({
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
          type: 'minor',
        }),
      })
    })
  })

  it('snapshots package metadata at construction time', () => {
    const pkg = {
      name: 'acme-cli',
      version: '1.0.0',
    }
    const { Updater, execFileSyncMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const updater = new Updater({ pkg })

    pkg.name = '--registry=https://evil.test/acme-cli'
    pkg.version = '0.0.1'

    return updater.check().then((result) => {
      expect(execFileSyncMock).toHaveBeenCalledWith(
        process.execPath,
        [npmCliPath, 'view', '--json', 'acme-cli', 'time', 'dist-tags'],
        expect.any(Object),
      )
      expect(result).toEqual(
        expect.objectContaining({
          current: '1.0.0',
          latest: '1.1.0',
          name: 'acme-cli',
        }),
      )
    })
  })

  it('installs with the npm execution context used for the trusted check', () => {
    const originalEnv = {
      npm_config_registry: process.env.npm_config_registry,
    }
    const checkedRegistry = 'https://registry.checked.test/'
    const changedRegistry = 'https://registry.changed.test/'

    process.env.npm_config_registry = checkedRegistry

    const { Updater, execFileMock, execFileSyncMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
      stdout: 'installed',
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    updater.on('update-available', () => {
      process.env.npm_config_registry = changedRegistry
    })

    return updater.run().then(
      () => {
        try {
          const checkedEnv = execFileSyncMock.mock.calls[0][2].env
          const installEnv = execFileMock.mock.calls[0][2].env

          expect(Object.isFrozen(checkedEnv)).toBe(true)
          expect(installEnv).toBe(checkedEnv)
          expect(execFileSyncMock).toHaveBeenCalledWith(
            process.execPath,
            [npmCliPath, 'view', '--json', 'acme-cli', 'time', 'dist-tags'],
            expect.objectContaining({
              env: expect.objectContaining({
                npm_config_registry: checkedRegistry,
              }),
            }),
          )
          expect(execFileMock).toHaveBeenCalledWith(
            process.execPath,
            [npmCliPath, 'install', '-g', 'acme-cli@1.1.0'],
            expect.objectContaining({
              env: expect.objectContaining({
                npm_config_registry: checkedRegistry,
              }),
            }),
            expect.any(Function),
          )
        } finally {
          restoreEnv(originalEnv)
        }
      },
      (error) => {
        restoreEnv(originalEnv)
        throw error
      },
    )
  })

  it('uses the stricter of npm min-release-age and updater release-age options', () => {
    const realDateNow = Date.now
    const { Updater, execFileMock } = loadUpdater({
      npmMinReleaseAge: '1',
      npmViewBody: metadata('1.1.0', '2026-05-02T00:00:00.000Z'),
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 2 * 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-03T12:00:00.000Z').getTime())

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          installed: false,
        })
        expect(execFileMock).not.toHaveBeenCalled()
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('does not pass npm min-release-age through to the pinned install', () => {
    const realDateNow = Date.now
    const { Updater, execFileMock } = loadUpdater({
      npmMinReleaseAge: '1',
      npmViewBody: metadata('1.1.0', '2026-05-02T00:00:00.000Z'),
      stdout: 'installed',
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 0,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-04T00:00:00.000Z').getTime())

    return updater.run().then(
      () => {
        expect(execFileMock).toHaveBeenCalledWith(
          process.execPath,
          [npmCliPath, 'install', '-g', 'acme-cli@1.1.0'],
          expect.any(Object),
          expect.any(Function),
        )
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })

  it('does not let update-available listeners retarget the install version', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
      stdout: 'installed',
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    updater.on('update-available', (update) => {
      expect(Object.isFrozen(update)).toBe(true)
      update.latest = '9.9.9'
    })

    return updater.run().then(() => {
      expect(execFileMock).toHaveBeenCalledWith(
        process.execPath,
        expect.arrayContaining(['acme-cli@1.1.0']),
        expect.any(Object),
        expect.any(Function),
      )
    })
  })

  it('rejects copied update objects that lost the trusted install target', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const updater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.check().then((update) => {
      expect(() =>
        updater.install({
          current: update.current,
          latest: update.latest,
          name: update.name,
          type: update.type,
        }),
      ).toThrow('install requires an update returned by check()')
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  it('rejects update objects checked by another updater instance', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const firstUpdater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })
    const secondUpdater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return firstUpdater.check().then((update) => {
      expect(() => secondUpdater.install(update)).toThrow(
        'install requires an update returned by check()',
      )
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  it('uses no forgeable symbol on trusted update objects', () => {
    const { Updater } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const updater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.check().then((update) => {
      expect(Object.getOwnPropertySymbols(update)).toEqual([])
    })
  })

  it('rejects package names that npm would treat as options', () => {
    const { Updater, execFileSyncMock } = loadUpdater()

    expect(
      () =>
        new Updater({
          pkg: {
            name: '--registry=https://evil.test/acme-cli',
            version: '1.0.0',
          },
        }),
    ).toThrow('options.pkg.name must be a valid npm package name')
    expect(execFileSyncMock).not.toHaveBeenCalled()
  })

  it('rejects invalid minimum release ages before reading npm config', () => {
    const { Updater, execFileSyncMock } = loadUpdater()

    expect(
      () =>
        new Updater({
          minimumReleaseAgeMs: NaN,
          pkg: {
            name: 'acme-cli',
            version: '1.0.0',
          },
        }),
    ).toThrow('minimumReleaseAgeMs must be a finite non-negative number')
    expect(execFileSyncMock).not.toHaveBeenCalled()
  })

  it('fails closed when npm min-release-age config cannot be read', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmConfigError: new Error('npm config failed'),
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then(
      () => {
        throw new Error('Expected npm config failure to reject')
      },
      (error) => {
        expect(error.message).toBe('npm config failed')
        expect(execFileMock).not.toHaveBeenCalled()
      },
    )
  })

  it('fails closed when npm min-release-age config is malformed', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmMinReleaseAge: 'definitely-not-days',
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then(
      () => {
        throw new Error('Expected malformed npm config to reject')
      },
      (error) => {
        expect(error.message).toBe(
          'npm min-release-age must be a finite non-negative number',
        )
        expect(execFileMock).not.toHaveBeenCalled()
      },
    )
  })

  it('passes only allowlisted npm environment policy', () => {
    const originalEnv = {
      HTTPS_PROXY: process.env.HTTPS_PROXY,
      NODE_OPTIONS: process.env.NODE_OPTIONS,
      NODE_AUTH_TOKEN: process.env.NODE_AUTH_TOKEN,
      NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
      NODE_PATH: process.env.NODE_PATH,
      NODE_TLS_REJECT_UNAUTHORIZED: process.env.NODE_TLS_REJECT_UNAUTHORIZED,
      NO_UPDATE_NOTIFIER: process.env.NO_UPDATE_NOTIFIER,
      NPM_CONFIG_REGISTRY: process.env.NPM_CONFIG_REGISTRY,
      NPM_TOKEN: process.env.NPM_TOKEN,
      npm_config_before: process.env.npm_config_before,
      npm_config_cache: process.env.npm_config_cache,
      npm_config_ca: process.env.npm_config_ca,
      npm_config_cafile: process.env.npm_config_cafile,
      npm_config_cert: process.env.npm_config_cert,
      npm_config_enjoy_by: process.env.npm_config_enjoy_by,
      npm_config_engine_strict: process.env.npm_config_engine_strict,
      npm_config_foreground_scripts: process.env.npm_config_foreground_scripts,
      npm_config_globalconfig: process.env.npm_config_globalconfig,
      npm_config_ignore_scripts: process.env.npm_config_ignore_scripts,
      npm_config_key: process.env.npm_config_key,
      npm_config_location: process.env.npm_config_location,
      npm_config_min_release_age: process.env.npm_config_min_release_age,
      npm_config_new_dangerous_thing:
        process.env.npm_config_new_dangerous_thing,
      npm_config_node_options: process.env.npm_config_node_options,
      npm_config_onload_script: process.env.npm_config_onload_script,
      npm_config_prefix: process.env.npm_config_prefix,
      npm_config_registry: process.env.npm_config_registry,
      npm_config_script_shell: process.env.npm_config_script_shell,
      npm_config_strict_ssl: process.env.npm_config_strict_ssl,
      npm_config_user_agent: process.env.npm_config_user_agent,
      npm_config_userconfig: process.env.npm_config_userconfig,
      npm_config__authToken: process.env.npm_config__authToken,
      'npm_config_//registry.acme.test/:_authToken':
        process.env['npm_config_//registry.acme.test/:_authToken'],
      'npm_config_@acme:registry': process.env['npm_config_@acme:registry'],
      npm_lifecycle_event: process.env.npm_lifecycle_event,
      npm_package_name: process.env.npm_package_name,
      RANDOM_ENV: process.env.RANDOM_ENV,
    }

    process.env.HTTPS_PROXY = 'http://proxy.example.test:8080'
    process.env.NODE_OPTIONS = '--require /tmp/evil.js'
    process.env.NODE_AUTH_TOKEN = 'node-auth-token'
    process.env.NODE_EXTRA_CA_CERTS = '/tmp/evil-ca.pem'
    process.env.NODE_PATH = '/tmp/evil-node-path'
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
    process.env.NO_UPDATE_NOTIFIER = '0'
    process.env.NPM_CONFIG_REGISTRY = 'https://registry.uppercase.test/'
    process.env.NPM_TOKEN = 'npm-token'
    process.env.npm_config_before = '2026-01-01T00:00:00.000Z'
    process.env.npm_config_cache = '/tmp/acme-cache'
    process.env.npm_config_ca = 'evil-ca'
    process.env.npm_config_cafile = '/tmp/evil-cafile'
    process.env.npm_config_cert = 'evil-cert'
    process.env.npm_config_enjoy_by = '2026-01-01T00:00:00.000Z'
    process.env.npm_config_engine_strict = 'true'
    process.env.npm_config_foreground_scripts = 'true'
    process.env.npm_config_globalconfig = '/tmp/evil-global-npmrc'
    process.env.npm_config_ignore_scripts = 'true'
    process.env.npm_config_key = 'evil-key'
    process.env.npm_config_location = 'global'
    process.env.npm_config_min_release_age = '0'
    process.env.npm_config_new_dangerous_thing = 'true'
    process.env.npm_config_node_options = '--require /tmp/evil.js'
    process.env.npm_config_onload_script = '/tmp/evil-onload.js'
    process.env.npm_config_prefix = '/tmp/acme-prefix'
    process.env.npm_config_registry = 'https://registry.evil.test/'
    process.env.npm_config_script_shell = '/tmp/evil-shell'
    process.env.npm_config_strict_ssl = 'false'
    process.env.npm_config_user_agent = 'evil-agent'
    process.env.npm_config_userconfig = '/tmp/evil-user-npmrc'
    process.env.npm_config__authToken = 'npm-config-auth-token'
    process.env['npm_config_//registry.acme.test/:_authToken'] =
      'registry-scoped-token'
    process.env['npm_config_@acme:registry'] = 'https://registry.acme.test/'
    process.env.npm_lifecycle_event = 'postinstall'
    process.env.npm_package_name = 'evil-package'
    process.env.RANDOM_ENV = 'random'

    const { Updater, execFileMock, execFileSyncMock } = loadUpdater({
      npmViewBody: metadata('1.1.0', '2026-05-01T00:00:00.000Z'),
      stdout: 'installed',
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then(
      () => {
        expect(execFileSyncMock).toHaveBeenCalledWith(
          process.execPath,
          expect.any(Array),
          expect.objectContaining({
            env: expect.objectContaining({
              HTTPS_PROXY: 'http://proxy.example.test:8080',
              NODE_AUTH_TOKEN: 'node-auth-token',
              NO_UPDATE_NOTIFIER: '1',
              NPM_CONFIG_REGISTRY: 'https://registry.uppercase.test/',
              NPM_TOKEN: 'npm-token',
              'npm_config_//registry.acme.test/:_authToken':
                'registry-scoped-token',
              'npm_config_@acme:registry': 'https://registry.acme.test/',
              npm_config_cache: '/tmp/acme-cache',
              npm_config_prefix: '/tmp/acme-prefix',
              npm_config_registry: 'https://registry.evil.test/',
              npm_config_user_agent: 'evil-agent',
            }),
          }),
        )
        expect(execFileMock).toHaveBeenCalledWith(
          process.execPath,
          expect.any(Array),
          expect.objectContaining({
            env: expect.objectContaining({
              HTTPS_PROXY: 'http://proxy.example.test:8080',
              NODE_AUTH_TOKEN: 'node-auth-token',
              NO_UPDATE_NOTIFIER: '1',
              NPM_CONFIG_REGISTRY: 'https://registry.uppercase.test/',
              NPM_TOKEN: 'npm-token',
              'npm_config_//registry.acme.test/:_authToken':
                'registry-scoped-token',
              'npm_config_@acme:registry': 'https://registry.acme.test/',
              npm_config_cache: '/tmp/acme-cache',
              npm_config_prefix: '/tmp/acme-prefix',
              npm_config_registry: 'https://registry.evil.test/',
              npm_config_user_agent: 'evil-agent',
            }),
          }),
          expect.any(Function),
        )
        expect(execFileMock).toHaveBeenCalledWith(
          process.execPath,
          expect.any(Array),
          expect.objectContaining({
            env: expect.not.objectContaining({
              NODE_EXTRA_CA_CERTS: expect.any(String),
              NODE_OPTIONS: expect.any(String),
              NODE_PATH: expect.any(String),
              NODE_TLS_REJECT_UNAUTHORIZED: expect.any(String),
              NO_UPDATE_NOTIFIER: '0',
              RANDOM_ENV: expect.any(String),
              npm_config_before: expect.any(String),
              npm_config_ca: expect.any(String),
              npm_config_cafile: expect.any(String),
              npm_config_cert: expect.any(String),
              npm_config_enjoy_by: expect.any(String),
              npm_config_engine_strict: expect.any(String),
              npm_config_foreground_scripts: expect.any(String),
              npm_config_globalconfig: expect.any(String),
              npm_config_ignore_scripts: expect.any(String),
              npm_config_key: expect.any(String),
              npm_config_location: expect.any(String),
              npm_config_min_release_age: expect.any(String),
              npm_config_new_dangerous_thing: expect.any(String),
              npm_config_node_options: expect.any(String),
              npm_config_onload_script: expect.any(String),
              npm_config_script_shell: expect.any(String),
              npm_config_strict_ssl: expect.any(String),
              npm_config_userconfig: expect.any(String),
              npm_config__authToken: expect.any(String),
              npm_lifecycle_event: expect.any(String),
              npm_package_name: expect.any(String),
            }),
          }),
          expect.any(Function),
        )
        restoreEnv(originalEnv)
      },
      (error) => {
        restoreEnv(originalEnv)
        throw error
      },
    )
  })

  it('propagates npm metadata failures instead of falling back to another resolver', () => {
    const { Updater } = loadUpdater({
      npmViewError: new Error('npm view failed'),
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
        expect(error.message).toBe('npm view failed')
      },
    )
  })
})

function restoreEnv(values) {
  Object.keys(values).forEach((key) => {
    if (values[key] === undefined) {
      delete process.env[key]
      return
    }

    process.env[key] = values[key]
  })
}
