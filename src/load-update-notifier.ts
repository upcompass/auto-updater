import { createRequire } from 'module'
import type updateNotifier from 'update-notifier'

type UpdateNotifierModule = {
  default: typeof updateNotifier
}

const requireModule = createRequire(__filename)
const importModule = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<UpdateNotifierModule>

export async function loadUpdateNotifier(): Promise<UpdateNotifierModule> {
  try {
    return normalizeUpdateNotifierModule(
      requireModule('update-notifier') as
        | UpdateNotifierModule
        | typeof updateNotifier,
    )
  } catch (error) {
    if (!isRequireFallbackError(error)) {
      throw error
    }

    return importModule('update-notifier')
  }
}

function isRequireFallbackError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }

  const nodeError = error as Error & { code?: string }

  return (
    nodeError.code === 'ERR_REQUIRE_ESM' ||
    /Must use import to load ES Module/i.test(error.message)
  )
}

function normalizeUpdateNotifierModule(
  module: UpdateNotifierModule | typeof updateNotifier,
): UpdateNotifierModule {
  if (typeof module === 'function') {
    return {
      default: module,
    }
  }

  if (module && typeof module === 'object' && 'default' in module) {
    return module as UpdateNotifierModule
  }

  return {
    default: module as typeof updateNotifier,
  }
}
