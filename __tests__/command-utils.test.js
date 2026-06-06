const { loadUpdater } = require('./helpers/load-updater')

describe('command tokenizer', () => {
  it('tokenizes string overrides without shell interpretation', () => {
    const {
      __testing: { splitCommand },
    } = loadUpdater()

    expect(
      splitCommand('pnpm add -g acme-cli@latest && echo injected'),
    ).toEqual([
      'pnpm',
      'add',
      '-g',
      'acme-cli@latest',
      '&&',
      'echo',
      'injected',
    ])
  })

  it('preserves quoted Windows executable paths', () => {
    const {
      __testing: { splitCommand },
    } = loadUpdater()

    expect(
      splitCommand(
        '"C:\\Program Files\\nodejs\\npm.cmd" install -g acme-cli@latest',
      ),
    ).toEqual([
      'C:\\Program Files\\nodejs\\npm.cmd',
      'install',
      '-g',
      'acme-cli@latest',
    ])
  })

  it('preserves unquoted Windows executable paths', () => {
    const {
      __testing: { splitCommand },
    } = loadUpdater()

    expect(
      splitCommand('C:\\tools\\npm.cmd install -g acme-cli@latest'),
    ).toEqual(['C:\\tools\\npm.cmd', 'install', '-g', 'acme-cli@latest'])
  })

  it('formats Windows executable paths without double escaping backslashes', () => {
    const {
      __testing: { formatCommandForDisplay },
    } = loadUpdater()

    expect(
      formatCommandForDisplay('C:\\Program Files\\nodejs\\npm.cmd', [
        'install',
        '-g',
        'acme-cli@latest',
      ]),
    ).toBe('"C:\\Program Files\\nodejs\\npm.cmd" install -g acme-cli@latest')
  })

  it('rejects unterminated quotes', () => {
    const {
      __testing: { splitCommand },
    } = loadUpdater()

    expect(() => splitCommand('"C:\\Program Files\\nodejs\\npm.cmd')).toThrow(
      'installCommand contains an unterminated quote',
    )
  })
})
