const path = require('path')

function loadUpdater(config) {
  const options = config || {}

  jest.resetModules()

  const execMock = jest.fn((command, execOptions, callback) => {
    if (typeof options.execImplementation === 'function') {
      return options.execImplementation(command, execOptions, callback)
    }

    callback(
      options.execError || null,
      options.stdout || '',
      options.stderr || '',
    )
  })

  const execFileMock = jest.fn((file, args, execOptions, callback) => {
    if (typeof options.execFileImplementation === 'function') {
      return options.execFileImplementation(file, args, execOptions, callback)
    }

    callback(
      options.execFileError || options.execError || null,
      options.stdout || '',
      options.stderr || '',
    )
  })

  const execFileSyncMock = jest.fn((file, args) => {
    if (typeof options.execFileSyncImplementation === 'function') {
      return options.execFileSyncImplementation(file, args)
    }

    if (args[0] === 'config' && args[1] === 'get') {
      const npmConfig = options.npmConfig || {}
      const key = args[2]

      if (key === 'before') {
        return `${npmConfig.before || 'undefined'}\n`
      }

      if (key === 'registry') {
        return `${npmConfig.registry || 'https://registry.npmjs.org/'}\n`
      }

      if (key === 'tag') {
        return `${npmConfig.tag || 'latest'}\n`
      }

      if (/:registry$/.test(key)) {
        return `${npmConfig.scopedRegistry || 'undefined'}\n`
      }

      return 'undefined\n'
    }

    if (args[0] === 'view') {
      if (options.npmViewError) {
        throw options.npmViewError
      }

      return (
        options.npmViewBody ||
        JSON.stringify({
          'dist-tags': {
            latest: options.update ? options.update.latest : '1.0.0',
          },
          time: {},
          versions: options.update
            ? [options.update.current, options.update.latest].filter(Boolean)
            : [],
        })
      )
    }

    return ''
  })

  const updateNotifierMock = jest.fn((notifierOptions) => {
    if (typeof options.onNotifier === 'function') {
      options.onNotifier(notifierOptions)
    }

    const fetchInfo = jest.fn(() => {
      if (options.updateError) {
        return Promise.reject(options.updateError)
      }

      return Promise.resolve(options.update)
    })

    return {
      fetchInfo,
      update: options.update,
      notify: jest.fn(),
    }
  })

  jest.doMock('child_process', () => ({
    exec: execMock,
    execFile: execFileMock,
    execFileSync: execFileSyncMock,
  }))
  jest.doMock('update-notifier', () => ({
    __esModule: true,
    default: updateNotifierMock,
  }))

  const updaterModule = require(
    path.join(__dirname, '..', '..', 'dist', 'index.js'),
  )

  return Object.assign(
    {
      execMock,
      execFileMock,
      execFileSyncMock,
      updateNotifierMock,
    },
    updaterModule,
  )
}

module.exports = {
  loadUpdater,
}
