import { pluginCenterModule } from '../components/plugin-center/module'
import { composeModules } from './composeModules'
import { reviewModule } from '../components/right-workspace/review/module'
import { terminalModule } from '../components/right-workspace/terminal/module'
import { browserModule } from '../components/right-workspace/browser/module'
import { artifactModule } from '../components/artifacts/module'
import { fileModule } from '../components/right-workspace/files/module'

export const desktopModules = composeModules([
  reviewModule,
  terminalModule,
  browserModule,
  artifactModule,
  fileModule,
  pluginCenterModule
])
