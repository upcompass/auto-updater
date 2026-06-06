import type {
  CreateUpdaterOptions,
  InstallResult,
  RunResult,
  UpdateInfo,
} from './contracts'
import {
  normalizeCreateUpdaterOptions,
  resolveUpdaterOptions,
} from './package-context'
import { Updater } from './updater'

export class AutoUpdater {
  private options: CreateUpdaterOptions
  private updater?: Updater

  constructor(options: CreateUpdaterOptions = {}) {
    this.options = normalizeCreateUpdaterOptions(options)
  }

  on(eventName: string, listener: (...args: unknown[]) => void): this {
    this.resolveUpdater().on(eventName, listener)
    return this
  }

  emit(eventName: string, ...args: unknown[]): boolean {
    return this.resolveUpdater().emit(eventName, ...args)
  }

  check(): Promise<UpdateInfo | undefined> {
    return this.resolveUpdater().check()
  }

  run(): Promise<RunResult> {
    return this.resolveUpdater().run()
  }

  install(update: UpdateInfo): Promise<InstallResult> {
    return this.resolveUpdater().install(update)
  }

  extend(options: CreateUpdaterOptions = {}): AutoUpdater {
    return new AutoUpdater(Object.assign({}, this.options, options))
  }

  create(): Updater {
    return createUpdater(this.options)
  }

  private resolveUpdater(): Updater {
    if (!this.updater) {
      // Keep the facade cheap to compose until a caller actually uses it.
      this.updater = createUpdater(this.options)
    }

    return this.updater
  }
}

export function createUpdater(options: CreateUpdaterOptions = {}): Updater {
  return new Updater(resolveUpdaterOptions(options))
}

export const updater = new AutoUpdater()

export default updater
