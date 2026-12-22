import { useRef } from 'react'
import { CircleUserRound, LogOut, Settings, X } from 'lucide-react'
import { useAccountSession } from '../auth/AccountSessionContext'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

export function SidebarUserMenu({
  onOpenSettings
}: {
  onOpenSettings?: () => void
}): React.JSX.Element {
  const session = useAccountSession()
  const trigger = useRef<HTMLButtonElement>(null)
  const name = session?.displayName?.trim() || session?.login || '本地用户'
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase()
  const avatar = (
    <Avatar className="size-6" aria-hidden="true">
      <AvatarFallback className="bg-[#9044ac] text-[11px] font-medium text-white">
        {initials}
      </AvatarFallback>
    </Avatar>
  )
  return (
    <Popover modal open={Boolean(session?.accountPanel)} onOpenChange={session?.setAccountOpen}>
      <DropdownMenu>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={trigger}
              variant="ghost"
              className="h-10 w-full justify-start gap-2 rounded-xl px-2 text-base data-[state=open]:bg-foreground/8"
              aria-label={name + '，用户菜单'}
            >
              {avatar}
              <span className="truncate">{name}</span>
            </Button>
          </DropdownMenuTrigger>
        </PopoverAnchor>
        <DropdownMenuContent
          side="top"
          align="start"
          collisionPadding={8}
          className="max-h-(--radix-dropdown-menu-content-available-height) w-(--radix-dropdown-menu-trigger-width) overflow-y-auto rounded-2xl p-1.5"
          onCloseAutoFocus={(event) => {
            if (session?.accountPanel) event.preventDefault()
          }}
        >
          <DropdownMenuLabel className="flex items-center gap-2 px-2">
            {avatar}
            <div className="min-w-0">
              <div className="truncate text-sm text-popover-foreground">{name}</div>
              {session?.login && session.login !== name && (
                <div className="truncate font-normal">{session.login}</div>
              )}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="mx-2" />
          {session && (
            <DropdownMenuItem aria-haspopup="dialog" onSelect={() => session.setAccountOpen(true)}>
              <CircleUserRound />
              账户
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onOpenSettings}>
            <Settings />
            设置
          </DropdownMenuItem>
          {session && (
            <>
              <DropdownMenuSeparator className="mx-2" />
              <DropdownMenuItem disabled={session.busy} onSelect={session.logout}>
                <LogOut />
                退出登录
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={6}
        collisionPadding={8}
        aria-label="账户"
        className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl p-4"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus()
        }}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="关闭账户"
          className="absolute top-2 right-2"
          onClick={() => session?.setAccountOpen(false)}
        >
          <X />
        </Button>
        {session?.accountPanel}
      </PopoverContent>
    </Popover>
  )
}
