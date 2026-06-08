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

    if (args.includes('config') && args.includes('get')) {
      if (options.npmConfigError) {
        throw options.npmConfigError
      }

      return `${options.npmMinReleaseAge || 'undefined'}\n`
    }

    if (args.includes('view')) {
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
        })
      )
    }

    return ''
  })

  jest.doMock('child_process', () => ({
    exec: execMock,
    execFile: execFileMock,
    execFileSync: execFileSyncMock,
  }))

  const updaterModule = require(
    path.join(__dirname, '..', '..', 'dist', 'index.js'),
  )

  return Object.assign(
    {
      execMock,
      execFileMock,
      execFileSyncMock,
    },
    updaterModule,
  )
}

module.exports = {
  loadUpdater,
}
