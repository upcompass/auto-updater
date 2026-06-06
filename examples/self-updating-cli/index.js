const { updater } = require('@upcompass/auto-updater')

const cliUpdater = updater.extend({
  shouldNotify: false,
})

cliUpdater.on('update-deferred-by-age', (result) => {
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

cliUpdater
  .run()
  .then((result) => {
    if (!result.installed && !result.update) {
      console.log('CLI is up to date.')
      return
    }

    if (!result.installed) {
      console.log(`Update available. Run ${result.command}`)
    }
  })
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
