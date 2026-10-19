import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { PlainTextPlugin } from '@lexical/react/LexicalPlainTextPlugin'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'

/** Shared existing Composer surface; its owner supplies state and authorized keyboard actions. */
export const ComposerEditorSurface = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<'div'> & { placeholder?: string; children: ReactNode }
>(function ComposerEditorSurface({ placeholder, children, className, ...rest }, ref) {
  return (
    <div
      ref={ref}
      className={className ? `aui-lexical-editor ${className}` : 'aui-lexical-editor'}
      {...rest}
      style={{ overflowY: 'auto', ...rest.style }}
    >
      <PlainTextPlugin
        contentEditable={
          <ContentEditable aria-label={rest['aria-label']} className="aui-lexical-input" />
        }
        placeholder={
          placeholder ? <div className="aui-lexical-placeholder">{placeholder}</div> : null
        }
        ErrorBoundary={LexicalErrorBoundary}
      />
      <HistoryPlugin />
      {children}
    </div>
  )
})
