import { PuzzleIcon } from 'lucide-react'
import type { DesktopModule } from '../../modules/composeModules'
import { PluginPanel } from '../plugin-pages/PluginPages'
import { PluginCenterPage } from '.'

export const pluginCenterModule: DesktopModule = {
  id: 'pluginCenter',
  navigation: { label: '插件', icon: PuzzleIcon, Page: PluginCenterPage },
  tabIcon: PuzzleIcon,
  panel: {
    kind: 'plugin',
    render: (tab) => <PluginPanel title={tab.title} reference={tab.props.ref} />
  }
}
