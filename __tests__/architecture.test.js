const fs = require('fs')
const os = require('os')
const path = require('path')

const { loadUpdater } = require('./helpers/load-updater')

describe('module seams', () => {
  it('keeps the public barrel wired to the facade and core updater types', () => {
    const {
      AutoUpdater,
      Updater,
      createUpdater,
      default: defaultUpdater,
      updater,
    } = loadUpdater()
    const extendedUpdater = updater.extend({ minimumReleaseAgeMs: 0 })
    const firstCreatedUpdater = updater.create()
    const secondCreatedUpdater = updater.create()

    expect(defaultUpdater).toBe(updater)
    expect(updater).toBeInstanceOf(AutoUpdater)
    expect(extendedUpdater).toBeInstanceOf(AutoUpdater)
    expect(extendedUpdater).not.toBe(updater)
    expect(firstCreatedUpdater).toBeInstanceOf(Updater)
    expect(secondCreatedUpdater).toBeInstanceOf(Updater)
    expect(firstCreatedUpdater).not.toBe(secondCreatedUpdater)
    expect(
      createUpdater({
        pkg: {
          name: 'acme-cli',
          version: '1.0.0',
        },
      }),
    ).toBeInstanceOf(Updater)
  })

  it('uses the zero-config default release-age gate', () => {
    const { DEFAULT_MINIMUM_RELEASE_AGE_MS, Updater, createUpdater } =
      loadUpdater()
    const coreUpdater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })
    const zeroConfigUpdater = createUpdater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    expect(coreUpdater).toEqual(
      expect.objectContaining({
        options: expect.objectContaining({
          minimumReleaseAgeMs: 0,
        }),
      }),
    )
    expect(zeroConfigUpdater).toEqual(
      expect.objectContaining({
        options: expect.objectContaining({
          minimumReleaseAgeMs: DEFAULT_MINIMUM_RELEASE_AGE_MS,
        }),
      }),
    )
  })

  it('lets callers pin zero-config discovery to a packageFile', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-updater-'))
    const packageFile = path.join(tempDir, 'package.json')
    const { createUpdater } = loadUpdater()

    fs.writeFileSync(
      packageFile,
      JSON.stringify({
        name: 'acme-cli',
        version: '1.0.0',
      }),
    )

    expect(createUpdater({ packageFile })).toEqual(
      expect.objectContaining({
        options: expect.objectContaining({
          cwd: tempDir,
        }),
      }),
    )
  })

  it('rejects packageFile with explicit package metadata', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-updater-'))
    const packageFile = path.join(tempDir, 'package.json')
    const { createUpdater } = loadUpdater()

    expect(() =>
      createUpdater({
        packageFile,
        pkg: {
          name: 'acme-cli',
          version: '1.0.0',
        },
      }),
    ).toThrow('Pass either pkg or packageFile, not both')
  })

  it('rejects packageFile package names that npm would treat as options', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-updater-'))
    const packageFile = path.join(tempDir, 'package.json')
    const { createUpdater } = loadUpdater()

    fs.writeFileSync(
      packageFile,
      JSON.stringify({
        name: '--registry=https://evil.test/acme-cli',
        version: '1.0.0',
      }),
    )

    expect(() => createUpdater({ packageFile })).toThrow(
      'package context pkg.name must be a valid npm package name',
    )
  })
})
