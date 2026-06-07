const { execFileSync } = require('child_process')

const npmExecutable = process.platform === 'win32' ? 'npm.cmd' : 'npm'

const steps = [
  ['run', 'lint'],
  ['run', 'typecheck'],
  ['run', 'build'],
  ['shrinkwrap'],
]

for (const step of steps) {
  execFileSync(npmExecutable, step, {
    stdio: 'inherit',
  })
}
