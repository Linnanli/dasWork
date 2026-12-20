import { RefreshCwIcon, Trash2Icon } from 'lucide-react'
import type { PluginCenterMarketplace } from '../../../../shared/pluginCenterApi'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'

export function MarketplaceList({
  markets,
  pending,
  onChange
}: {
  markets: PluginCenterMarketplace[]
  pending: boolean
  onChange: (marketplaceId: string, action: 'upgrade' | 'remove') => void
}): React.JSX.Element | null {
  const editable = markets.filter((market) => market.management)
  if (!editable.length) return null
  return (
    <section className="mt-6 space-y-2">
      <h2 className="font-medium">插件市场</h2>
      <div className="divide-y">
        {editable.map(({ id, name, management }) => (
          <div key={id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1 break-all">{name}</span>
            {management === 'git' && (
              <Button
                variant="outline"
                size="sm"
                aria-label={'更新市场 ' + name}
                disabled={pending}
                onClick={() => onChange(id, 'upgrade')}
              >
                <RefreshCwIcon /> 更新
              </Button>
            )}
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={'移除市场 ' + name}
                  disabled={pending}
                >
                  <Trash2Icon />
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="break-all">移除插件市场“{name}”？</DialogTitle>
                  <DialogDescription>
                    移除后，已安装的插件和事件钩子仍可能运行。如需停用或卸载，请先在插件详情中操作。之后需重新添加市场才能管理。
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">取消</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button
                      variant="destructive"
                      disabled={pending}
                      onClick={() => onChange(id, 'remove')}
                    >
                      移除市场
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        ))}
      </div>
    </section>
  )
}
