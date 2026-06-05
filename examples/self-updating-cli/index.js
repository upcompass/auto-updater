const path = require('path')
const { readPackage, Updater } = require('@upcompass/auto-updater')

const pkg = readPackage(path.join(__dirname, 'package.json'))
const updater = new Updater({
  autoInstall: false,
  minimumReleaseAgeMs: 7 * 24 * 60 * 60 * 1000,
  pkg,
  shouldNotify: false,
})

updater.on('update-deferred-by-age', (result) => {
  if (typeof result.update.ageMs !== 'number') {
    console.log(
      `Latest release ${result.update.latest} is newer than the minimum release age, but npm did not report a publish timestamp. Waiting before updating.`,
    )
    return
  }

  console.log(
    `Latest release ${result.update.latest} is only ${Math.floor(result.update.ageMs / (24 * 60 * 60 * 1000))} day(s) old. Waiting before updating.`,
  )
})

updater.on('install-error', (result) => {
  console.error('Failed to install update:', result.error)
})

updater
  .run()
  .then((result) => {
    if (!result.installed && !result.update) {
      console.log('CLI is up to date.')
      return
    }

    if (!result.installed) {
      console.log(`Update available. Run ${result.command}`)
      return
    }

    console.log(`Installed update with: ${result.command}`)
  })
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
