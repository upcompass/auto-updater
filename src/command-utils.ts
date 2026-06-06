export function formatCommandForDisplay(file: string, args: string[]): string {
  return [file].concat(args).map(formatCommandTokenForDisplay).join(' ')
}

export function splitCommand(command: string): string[] {
  const trimmedCommand = command.trim()

  if (!trimmedCommand) {
    throw new Error('installCommand must not be empty')
  }

  const tokens: string[] = []
  let current = ''
  let escapeNext = false
  const characters = Array.from(trimmedCommand)
  let quote: string | undefined
  let tokenStarted = false

  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index]

    if (escapeNext) {
      current += character
      tokenStarted = true
      escapeNext = false
      continue
    }

    if (quote) {
      if (character === quote) {
        quote = undefined
        continue
      }

      if (quote === '"' && character === '\\') {
        const nextCharacter = characters[index + 1]

        if (nextCharacter && /["\\$`]/.test(nextCharacter)) {
          escapeNext = true
          tokenStarted = true
          continue
        }
      }

      current += character
      tokenStarted = true
      continue
    }

    if (character === '"' || character === "'") {
      quote = character
      tokenStarted = true
      continue
    }

    if (/\s/.test(character)) {
      if (tokenStarted) {
        tokens.push(current)
        current = ''
        tokenStarted = false
      }
      continue
    }

    current += character
    tokenStarted = true
  }

  if (quote) {
    throw new Error('installCommand contains an unterminated quote')
  }

  if (escapeNext) {
    throw new Error('installCommand ends with an incomplete escape sequence')
  }

  if (tokenStarted) {
    tokens.push(current)
  }

  if (!tokens.length) {
    throw new Error('installCommand must include an executable name')
  }

  return tokens
}

function formatCommandTokenForDisplay(value: string): string {
  if (!value) {
    return '""'
  }

  if (!/[\s"'`$&|;<>]/.test(value)) {
    return value
  }

  return `"${value.replace(/["$`]/g, '\\$&')}"`
}
