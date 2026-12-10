import { Page } from 'react-pdf'
import { useState } from 'react'

import { PdfPreviewDocument } from '../../preview/PdfPreviewDocument'

export function ReviewPdfPreview({ bytes }: { bytes: Uint8Array }): React.JSX.Element {
  const [pages, setPages] = useState<number>()
  return (
    <div className="overflow-auto rounded-md border bg-muted/10 p-3">
      <PdfPreviewDocument bytes={bytes} onPages={setPages}>
        {Array.from({ length: pages ?? 0 }, (_, index) => (
          <Page key={index} pageNumber={index + 1} className="mb-3 last:mb-0" />
        ))}
      </PdfPreviewDocument>
      {pages ? <p className="mt-2 text-xs text-muted-foreground">{pages} 页</p> : null}
    </div>
  )
}
