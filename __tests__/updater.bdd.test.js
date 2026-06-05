const { loadUpdater } = require('./helpers/load-updater')

describe('BDD scenarios for self-updating CLIs', () => {
  it('Given a CLI that is already current when it starts then nothing is installed', () => {
    const { Updater, execMock } = loadUpdater({
      update: {
        current: '1.0.0',
        latest: '1.0.0',
        name: 'acme-cli',
        type: 'latest',
      },
    })
    const updater = new Updater({
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(result).toEqual({
        installed: false,
      })
      expect(execMock).not.toHaveBeenCalled()
    })
  })

  it('Given an outdated CLI when auto install is disabled then the operator gets the exact update command', () => {
    const logger = {
      log: jest.fn(),
    }
    const update = {
      current: '1.0.0',
      latest: '1.3.0',
      name: 'acme-cli',
      type: 'minor',
    }
    const { Updater } = loadUpdater({ update })
    const updater = new Updater({
      logger,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(result.command).toBe('npm install -g acme-cli@latest')
      expect(result.installed).toBe(false)
      expect(result.update).toEqual(update)
      expect(logger.log).toHaveBeenCalledWith(
        'acme-cli 1.0.0 -> 1.3.0. Run "npm install -g acme-cli@latest" to update.',
      )
    })
  })

  it('Given an outdated CLI when auto install is enabled then the latest published package is installed', () => {
    const update = {
      current: '1.0.0',
      latest: '2.0.0',
      name: 'acme-cli',
      type: 'major',
    }
    const { Updater, execFileMock, execMock } = loadUpdater({
      stdout: 'done',
      update,
    })
    const updater = new Updater({
      autoInstall: true,
      cwd: '/tmp/acme-cli',
      installCommand: 'npm install -g acme-cli@latest',
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    return updater.run().then((result) => {
      expect(execMock).not.toHaveBeenCalled()
      expect(execFileMock).toHaveBeenCalledWith(
        'npm',
        ['install', '-g', 'acme-cli@latest'],
        {
          cwd: '/tmp/acme-cli',
        },
        expect.any(Function),
      )
      expect(result).toEqual({
        command: 'npm install -g acme-cli@latest',
        installed: true,
        stderr: '',
        stdout: 'done',
        update,
      })
    })
  })

  it('Given an update younger than the minimum release age when the CLI starts then the update is deferred', () => {
    const realDateNow = Date.now
    const deferredListener = jest.fn()
    const { Updater, execMock } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.3.0',
        },
        time: {
          '1.0.0': '2026-05-01T00:00:00.000Z',
          '1.3.0': '2026-05-30T18:00:00.000Z',
        },
        versions: ['1.0.0', '1.3.0'],
      }),
    })
    const updater = new Updater({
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
        expect(execMock).not.toHaveBeenCalled()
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

  it('Given a newer release that is too fresh when an older eligible release exists then the CLI targets the older eligible version', () => {
    const realDateNow = Date.now
    const { Updater } = loadUpdater({
      npmViewBody: JSON.stringify({
        'dist-tags': {
          latest: '1.3.0',
        },
        time: {
          '1.0.0': '2026-05-01T00:00:00.000Z',
          '1.2.0': '2026-05-25T00:00:00.000Z',
          '1.3.0': '2026-05-30T18:00:00.000Z',
        },
        versions: ['1.0.0', '1.2.0', '1.3.0'],
      }),
    })
    const updater = new Updater({
      minimumReleaseAgeMs: 24 * 60 * 60 * 1000,
      pkg: {
        name: 'acme-cli',
        version: '1.0.0',
      },
    })

    Date.now = jest.fn(() => new Date('2026-05-31T00:00:00.000Z').getTime())

    return updater.run().then(
      (result) => {
        expect(result).toEqual({
          command:
            'npm install -g --before=2026-05-30T00:00:00.000Z acme-cli@latest',
          installed: false,
          update: {
            ageMs: 6 * 24 * 60 * 60 * 1000,
            current: '1.0.0',
            latest: '1.2.0',
            name: 'acme-cli',
            publishedAt: '2026-05-25T00:00:00.000Z',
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
})
