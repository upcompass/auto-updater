const { execFileSync } = require('child_process')
const { existsSync } = require('fs')

const npmExecutable = process.platform === 'win32' ? 'npm.cmd' : 'npm'

if (existsSync('.git')) {
  execFileSync('npx', ['--no-install', 'husky'], {
    stdio: 'inherit',
  })
}

execFileSync(npmExecutable, ['run', 'build'], {
  stdio: 'inherit',
})
