import { Folder } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export type Prompt = {
  title: string
  description: string
  folders?: string[]
  initial?: string
  destructive?: boolean
  button: string
  submit: (value: string) => Promise<unknown> | void
}

export function SidebarPrompt({
  prompt,
  close
}: {
  prompt: Prompt
  close: () => void
}): React.JSX.Element {
  const [text, setText] = useState(prompt.initial ?? '')
  const submitting = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const input = prompt.initial !== undefined
  const submit = async (): Promise<void> => {
    if (submitting.current || (input && !text.trim())) return
    submitting.current = true
    setPending(true)
    setError('')
    try {
      await prompt.submit(text.trim())
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !pending) close()
      }}
    >
      <DialogContent
        className="rounded-[20px] bg-sidebar-popover p-5 sm:max-w-[420px]"
        showCloseButton={!pending}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const el = (event.target as HTMLElement).querySelector<HTMLElement>(
            input ? 'input' : '[data-cancel]'
          )
          el?.focus()
          if (el instanceof HTMLInputElement) el.select()
        }}
      >
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-6">{prompt.title}</DialogTitle>
            <DialogDescription className="break-words">{prompt.description}</DialogDescription>
          </DialogHeader>
          {prompt.folders && (
            <ul className="max-h-60 space-y-2 overflow-auto rounded-lg border p-3 text-sm break-all">
              {prompt.folders.map((folder) => (
                <li className="flex items-start gap-2" key={folder}>
                  <Folder className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  {folder}
                </li>
              ))}
            </ul>
          )}
          {input && (
            <Input
              className="h-9 dark:bg-white/[0.02] focus-visible:border-blue-400 focus-visible:ring-1 focus-visible:ring-blue-400/25"
              disabled={pending}
              value={text}
              maxLength={100}
              aria-label={prompt.title}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing && e.key === 'Enter') e.preventDefault()
              }}
            />
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" data-cancel disabled={pending} onClick={close}>
              取消
            </Button>
            <Button
              variant={prompt.destructive ? 'destructive' : 'default'}
              disabled={pending || (input && !text.trim())}
              type="submit"
            >
              {pending ? '处理中…' : prompt.button}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
