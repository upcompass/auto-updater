const { execSync } = require('child_process')
const { existsSync } = require('fs')

if (existsSync('.git')) {
  execSync('npx --no-install husky', {
    stdio: 'inherit'
  })
}

execSync('npm run build', {
  stdio: 'inherit'
})
