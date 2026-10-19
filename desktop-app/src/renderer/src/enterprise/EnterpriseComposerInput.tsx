import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  COMMAND_PRIORITY_HIGH,
  KEY_ENTER_COMMAND
} from 'lexical'
import { ComposerEditorSurface } from '@/composer/ComposerEditorSurface'

type Props = {
  value: string
  disabled: boolean
  canSubmit: boolean
  onChange(value: string): void
  onSubmit(): void
}
/** Same Composer editor; business submission retains the draft instead of optimistic clearing. */
export function EnterpriseComposerInput(props: Props): React.JSX.Element {
  const config = useMemo(
    () => ({
      namespace: 'aui-enterprise-composer',
      onError: () => console.warn('enterprise composer unavailable')
    }),
    []
  )
  return (
    <LexicalComposer initialConfig={config}>
      <ComposerEditorSurface
        aria-label="任务目标"
        className="relative min-h-28 rounded-xl border bg-background px-3 py-3 text-base leading-6 [&_.aui-lexical-input]:min-h-20 [&_.aui-lexical-input]:outline-none [&_.aui-lexical-placeholder]:pointer-events-none [&_.aui-lexical-placeholder]:absolute [&_.aui-lexical-placeholder]:top-3 [&_.aui-lexical-placeholder]:text-muted-foreground"
        placeholder="输入任务目标"
      >
        <BusinessComposerSync {...props} />
      </ComposerEditorSurface>
    </LexicalComposer>
  )
}
function BusinessComposerSync(props: Props): null {
  const [editor] = useLexicalComposerContext()
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  }, [props])
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) => {
        const text = editorState.read(() =>
          $getRoot()
            .getChildren()
            .map((child) => child.getTextContent())
            .join('\n')
        )
        if (text !== latest.current.value) latest.current.onChange(text)
      }),
    [editor]
  )
  useEffect(() => {
    if (
      editor.getEditorState().read(() =>
        $getRoot()
          .getChildren()
          .map((child) => child.getTextContent())
          .join('\n')
      ) === props.value
    )
      return
    editor.update(() => {
      const root = $getRoot()
      root.clear()
      for (const line of props.value.split('\n'))
        root.append($createParagraphNode().append($createTextNode(line)))
    })
  }, [editor, props.value])
  useEffect(() => {
    editor.setEditable(!props.disabled)
  }, [editor, props.disabled])
  useEffect(
    () =>
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (event) => {
          if (!event || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey)
            return false
          event.preventDefault()
          if (latest.current.canSubmit && !latest.current.disabled) latest.current.onSubmit()
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
    [editor]
  )
  return null
}
