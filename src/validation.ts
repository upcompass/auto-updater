export function assertValidPackageName(name: string, label: string): void {
  if (!isValidPackageName(name)) {
    throw new Error(`${label} must be a valid npm package name`)
  }
}

function isValidPackageName(name: string): boolean {
  if (
    typeof name !== 'string' ||
    !name ||
    name.length > 214 ||
    name !== name.toLowerCase() ||
    name.trim() !== name
  ) {
    return false
  }

  if (name.charAt(0) === '@') {
    const parts = name.slice(1).split('/')

    return (
      parts.length === 2 &&
      isValidPackageNamePart(parts[0]) &&
      isValidPackageNamePart(parts[1])
    )
  }

  return !name.includes('/') && isValidPackageNamePart(name)
}

function isValidPackageNamePart(part: string): boolean {
  if (
    !part ||
    part === 'node_modules' ||
    part === 'favicon.ico' ||
    /^[._-]/.test(part)
  ) {
    return false
  }

  return /^[a-z0-9][a-z0-9._-]*$/.test(part)
}
