const { loadUpdater } = require('./helpers/load-updater')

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

describe('BDD scenarios for self-updating CLIs', () => {
  it('Given a CLI that is already current when it starts then nothing is installed', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.0.0'),
    })
    const updater = new Updater({
      autoInstall: true,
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

  it('Given an outdated CLI when auto install is disabled then the operator gets the exact public npm command', () => {
    const logger = {
      log: jest.fn(),
    }
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.3.0', '2026-05-01T00:00:00.000Z'),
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
      expect(result.command).toBe('npm install -g acme-cli@1.3.0')
      expect(result.installed).toBe(false)
      expect(logger.log).toHaveBeenCalledWith(
        'acme-cli 1.0.0 -> 1.3.0. Run "npm install -g acme-cli@1.3.0" to update.',
      )
    })
  })

  it('Given an outdated CLI when auto install is enabled then public npm latest is installed exactly', () => {
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('2.0.0', '2026-05-01T00:00:00.000Z'),
      stdout: 'done',
    })
    const updater = new Updater({
      autoInstall: true,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execFileMock).toHaveBeenCalledWith(
        process.execPath,
        [
          expect.stringContaining('npm-cli.js'),
          'install',
          '-g',
          'acme-cli@2.0.0',
        ],
        expect.any(Object),
        expect.any(Function),
      )
      expect(result).toEqual({
        command: 'npm install -g acme-cli@2.0.0',
        installed: true,
        stderr: '',
        stdout: 'done',
        update: expect.objectContaining({
          current: '1.0.0',
          latest: '2.0.0',
          name: 'acme-cli',
          type: 'major',
        }),
      })
    })
  })

  it('Given public latest is too fresh when the CLI starts then the update is deferred', () => {
    const realDateNow = Date.now
    const deferredListener = jest.fn()
    const { Updater, execFileMock } = loadUpdater({
      npmViewBody: metadata('1.3.0', '2026-05-30T18:00:00.000Z'),
    })
    const updater = new Updater({
      autoInstall: true,
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-31T00:00:00.000Z').getTime())
    updater.on('update-deferred-by-age', deferredListener)

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          installed: false,
        })
        expect(execFileMock).not.toHaveBeenCalled()
        expect(deferredListener).toHaveBeenCalledWith(
          expect.objectContaining({
            minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
          }),
        )
        Date.now = realDateNow
      },
      (error) => {
        Date.now = realDateNow
        throw error
      },
    )
  })
})
