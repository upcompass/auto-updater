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

  it('normalizes zero-config defaults before invoking packageResolver', () => {
    let resolvedOptions
    const { DEFAULT_MINIMUM_RELEASE_AGE_MS, Updater, createUpdater } =
      loadUpdater()
    const updater = createUpdater({
      minimumReleaseAgeMs: undefined,
      packageResolver(options) {
        resolvedOptions = options

        return {
          cwd: '/tmp/acme-cli',
          pkg: {
            name: 'acme-cli',
            version: '1.0.0',
          },
        }
      },
    })

    expect(resolvedOptions).toEqual(
      expect.objectContaining({
        minimumReleaseAgeMs: DEFAULT_MINIMUM_RELEASE_AGE_MS,
      }),
    )
    expect(updater).toBeInstanceOf(Updater)
  })

  it('fails fast when packageResolver returns an invalid package context', () => {
    const { createUpdater } = loadUpdater()

    expect(() =>
      createUpdater({
        packageResolver() {
          return {
            cwd: '/tmp/acme-cli',
            pkg: {
              name: '',
              version: '',
            },
          }
        },
      }),
    ).toThrow('packageResolver must return pkg.name and pkg.version')
  })
})
