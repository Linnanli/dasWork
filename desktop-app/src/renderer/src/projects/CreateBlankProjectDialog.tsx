import { useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Folder, FolderOpen, FolderPlus, X } from 'lucide-react'

import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { ProjectEditLocalPayload } from '../../../shared/projects/projectSchemas'
import { ProjectIconPicker } from './ProjectIcon'

type ProjectDetails = ProjectEditLocalPayload['expected']

export type CreateBlankProjectDialogProps = {
  open: boolean
  initial?: ProjectDetails
  initialSources?: string[]
  onOpenChange: (open: boolean) => void
  onPickSources?: () => Promise<string[]>
  onRemove?: () => void
  onReveal?: (path: string) => Promise<void>
  onCreate: (
    name: string,
    operationId: string,
    details: Omit<ProjectDetails, 'name'>
  ) => Promise<void>
}

function basename(path?: string): string {
  return path?.split(/[\\/]/u).filter(Boolean).at(-1) ?? path ?? ''
}

export function CreateBlankProjectDialog({
  open,
  initial,
  initialSources = [],
  onOpenChange,
  onCreate,
  onPickSources,
  onRemove,
  onReveal
}: CreateBlankProjectDialogProps): React.JSX.Element {
  const nameInputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initial?.name ?? basename(initialSources[0]))
  const [icon, setIcon] = useState(initial?.icon)
  const [roots, setRoots] = useState(initial?.sourceRoots ?? initialSources)
  const [defaultCwd, setDefaultCwd] = useState(initial?.defaultCwd ?? initialSources[0] ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<'saving' | 'choosing' | null>(null)
  const operation = useRef<{ name: string; id: string } | null>(null)
  const busy = useRef(false)

  const run = async (kind: 'saving' | 'choosing', action: () => Promise<void>): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setPending(kind)
    setError(null)
    try {
      await action()
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure)
      setError(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      busy.current = false
      setPending(null)
    }
  }

  const addSources = async (): Promise<void> => {
    if (!onPickSources) return
    const selected = await onPickSources()
    if (!selected.length) return
    const next = [...new Set([...roots, ...selected])]
    if (!roots.length) {
      setDefaultCwd(next[0])
      if (!initial && !name.trim()) setName(basename(next[0]))
    }
    setRoots(next)
  }

  const removeSource = (path: string): void => {
    const next = roots.filter((item) => item !== path)
    if (defaultCwd === path) setDefaultCwd(next[0] ?? '')
    setRoots(next)
    setError(null)
  }

  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const projectName = name.trim()
    if (!projectName) {
      setError('请输入项目名称')
      nameInputRef.current?.focus()
      return
    }
    if (!initial && !roots.length && projectName.length > 80) {
      setError('空白项目名称不能超过 80 个字符。')
      nameInputRef.current?.focus()
      return
    }
    if (
      !roots.length &&
      (projectName === '.' || projectName === '..' || /[\\/\0]/u.test(projectName))
    ) {
      setError('项目名称不能是路径，请使用文件夹名称。')
      return
    }
    if (initial && !roots.length) {
      setError('请至少保留一个来源文件夹。')
      return
    }
    void run('saving', async () => {
      if (operation.current?.name !== projectName) {
        operation.current = { name: projectName, id: crypto.randomUUID() }
      }
      await onCreate(projectName, operation.current.id, { sourceRoots: roots, defaultCwd, icon })
      onOpenChange(false)
    })
  }

  const addButton = (
    <Button
      type="button"
      variant={roots.length ? 'ghost' : 'secondary'}
      size="sm"
      aria-label="添加文件夹"
      className={
        roots.length
          ? 'w-full justify-start rounded-none px-3 h-12'
          : 'rounded-full text-xs h-6 px-2'
      }
      onClick={() => void run('choosing', addSources)}
    >
      <FolderPlus className="size-4 text-muted-foreground" />
      {roots.length ? '添加文件夹' : '添加'}
    </Button>
  )
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy.current) onOpenChange(next)
      }}
    >
      <DialogContent
        data-slot="create-blank-project-dialog"
        className="max-h-[90vh] overflow-y-auto rounded-[20px] bg-popover/90 p-5 shadow-xl dark:bg-sidebar-popover/95 backdrop-blur-lg sm:max-w-[520px]"
        showCloseButton={!pending}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          nameInputRef.current?.focus()
          nameInputRef.current?.select()
        }}
      >
        <form className="grid min-w-0 gap-4" onSubmit={save}>
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-6">
              {initial ? '编辑项目' : '创建项目'}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {initial
                ? '默认文件夹用于新会话。修改来源会影响该项目中的所有会话。'
                : '可选择本机文件夹。不添加来源时，会在文稿目录创建空白项目。'}
            </DialogDescription>
          </DialogHeader>
          <fieldset
            className="flex h-10 min-w-0 items-center rounded-xl border border-input focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-400/25"
            disabled={Boolean(pending)}
          >
            <ProjectIconPicker value={icon} onChange={setIcon} />
            <label className="min-w-0 flex-1">
              <span className="sr-only">项目名称</span>
              <Input
                placeholder="项目名称"
                ref={nameInputRef}
                aria-invalid={!name.trim() && Boolean(error)}
                className="h-9 w-full border-none bg-transparent px-2 text-sm focus-visible:ring-0"
                data-slot="blank-project-name-input"
                maxLength={initial || roots.length ? undefined : 80}
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  setError(null)
                }}
              />
            </label>
          </fieldset>
          {onPickSources && (
            <fieldset disabled={Boolean(pending)} className="min-w-0 space-y-2">
              <legend className="text-sm">来源文件夹</legend>
              <div className="overflow-hidden rounded-xl border">
                {roots.length ? (
                  <>
                    <ul className="max-h-[35vh] divide-y overflow-y-auto border-b">
                      {roots.map((path) => {
                        const label = basename(path),
                          primary = defaultCwd === path
                        return (
                          <li
                            key={path}
                            className="group flex h-12 items-center gap-2 px-3 text-sm"
                            title={path}
                          >
                            <Folder className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{label}</span>
                            {onReveal && initial?.sourceRoots.includes(path) && (
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                type="button"
                                className="text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                                aria-label={'打开文件夹 ' + label}
                                title="打开文件夹"
                                onClick={() => void run('choosing', () => onReveal(path))}
                              >
                                <FolderOpen />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant={primary ? 'outline' : 'ghost'}
                              size="xs"
                              aria-pressed={primary}
                              aria-label={(primary ? '默认工作目录 ' : '设为默认工作目录 ') + label}
                              title={primary ? '默认工作目录' : '设为默认工作目录'}
                              onClick={() => setDefaultCwd(path)}
                              className={
                                primary
                                  ? 'rounded-lg text-muted-foreground'
                                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                              }
                            >
                              {primary ? '主来源' : '设为主来源'}
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              title="移除来源"
                              className="text-muted-foreground"
                              aria-label={'移除来源 ' + label}
                              onClick={() => removeSource(path)}
                            >
                              <X />
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
                    {addButton}
                  </>
                ) : (
                  <div className="flex min-h-26 flex-col items-center justify-center gap-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="gap-1 text-muted-foreground"
                        >
                          在<span className="text-foreground">此电脑</span>上添加文件夹
                          <ChevronDown className="size-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem>
                          此电脑
                          <Check className="ml-auto size-4" />
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {addButton}
                    {initial && (
                      <p className="text-sm text-destructive">请至少保留一个来源文件夹。</p>
                    )}
                  </div>
                )}
              </div>
            </fieldset>
          )}
          {error && (
            <p className="break-words text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter className="mt-1">
            {initial && onRemove && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="mr-auto bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive"
                disabled={!!pending}
                onClick={onRemove}
              >
                移除本地项目
              </Button>
            )}
            <Button
              disabled={Boolean(pending)}
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button
              size="sm"
              disabled={Boolean(pending) || Boolean(initial && !roots.length)}
              type="submit"
            >
              {pending === 'saving' ? '正在保存…' : initial ? '保存' : '创建项目'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
