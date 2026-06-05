declare module 'update-notifier' {
  interface PackageReference {
    name: string
    version: string
  }

  interface Update {
    current: string
    latest: string
    name: string
    type?: string
  }

  interface Options {
    pkg: PackageReference
    distTag?: string
    updateCheckInterval?: number
    shouldNotifyInNpmScript?: boolean
  }

  interface NotifyOptions {
    defer?: boolean
    message?: string
  }

  interface UpdateNotifierInstance {
    fetchInfo(): Promise<Update | undefined>
    notify(options?: NotifyOptions): void
    update?: Update
  }

  export {
    NotifyOptions,
    Options,
    PackageReference,
    Update,
    UpdateNotifierInstance,
  }

  export default function updateNotifier(
    options: Options,
  ): UpdateNotifierInstance
}
