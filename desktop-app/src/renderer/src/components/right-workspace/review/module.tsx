import { lazy } from 'react'
import { GitPullRequestIcon } from 'lucide-react'
import type { DesktopModule } from '../../../modules/composeModules'

const ReviewWorkspace = lazy(async () => ({
  default: (await import('./ReviewWorkspace')).ReviewWorkspace
}))

export const reviewModule: DesktopModule = {
  id: 'review',
  tabIcon: GitPullRequestIcon,
  action: {
    label: '审阅',
    menuLabel: 'Review',
    icon: GitPullRequestIcon,
    target: { type: 'review' },
    shortcut: 'R',
    singleton: true
  },
  command: {
    id: 'code-review',
    title: 'Code review',
    description: '审核当前 Git 工作区的改动',
    group: 'Development',
    searchAliases: ['review', '代码审查'],
    triggers: ['/'],
    requiresEmptyComposer: true,
    selection: { type: 'content', contentId: 'code-review', placement: 'panel' }
  },
  panel: {
    kind: 'review',
    render: () => <ReviewWorkspace />
  }
}
