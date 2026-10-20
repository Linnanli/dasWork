import { join } from 'node:path'

// Verification bundles use the same source modules as the application entry.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- JavaScript path helper for local verification bundles.
export function mainModuleSource(desktopRoot, name) {
  const directory =
    name === 'registerAuthIpc'
      ? 'auth'
      : name === 'ModelCatalogService' || name === 'registerModelCatalogIpc'
        ? 'models'
        : 'taskExecution'
  return join(desktopRoot, 'src/main', directory, `${name}.ts`)
}
