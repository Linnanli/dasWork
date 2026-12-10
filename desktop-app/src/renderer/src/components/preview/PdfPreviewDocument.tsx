import { Document, pdfjs } from 'react-pdf'
import { useMemo, type ReactNode } from 'react'

import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString()

const options = { isEvalSupported: false }

export function PdfPreviewDocument({
  bytes,
  className,
  children,
  onPages
}: {
  bytes: Uint8Array
  className?: string
  children: ReactNode
  onPages(count: number): void
}): React.JSX.Element {
  const file = useMemo(() => ({ data: bytes.slice() }), [bytes])
  return (
    <Document
      file={file}
      options={options}
      className={className}
      loading={<p className="p-3 text-xs text-muted-foreground">正在加载 PDF…</p>}
      error={
        <p role="alert" className="p-3 text-sm text-destructive">
          无法预览此 PDF。
        </p>
      }
      onLoadSuccess={({ numPages }) => onPages(numPages)}
    >
      {children}
    </Document>
  )
}
