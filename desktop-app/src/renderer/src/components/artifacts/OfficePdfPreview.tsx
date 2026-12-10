import { Page } from 'react-pdf'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { base64ToBytes } from '@/lib/base64ToBytes'
import { PdfPreviewDocument } from '../preview/PdfPreviewDocument'
import { usePdfPageWidth } from '../preview/usePdfPageWidth'
import { PresentationPanel } from './presentation/PresentationPanel'
import { parsePresentationInWorker } from './presentation/PresentationRendererAdapter'
import type { PresentationDocument } from './presentation/presentationTypes'
import type { ArtifactTabDescriptor } from './artifactTabDescriptor'
import type {
  ArtifactAnnotation,
  ArtifactAnnotationTarget
} from './annotations/artifactAnnotationTypes'
import type { ArtifactPreviewContent } from './useArtifactSource'

export default function OfficePdfPreview({
  content,
  fileKey,
  navigation,
  annotations,
  onRequestAnnotation
}: {
  content: Exclude<ArtifactPreviewContent, { kind: 'binary' }>
  fileKey: string
  navigation?: ArtifactTabDescriptor['navigation']
  annotations: readonly ArtifactAnnotation[]
  onRequestAnnotation?(target: ArtifactAnnotationTarget): void
}): React.JSX.Element {
  const [pages, setPages] = useState(0)
  const [outline, setOutline] = useState<PresentationDocument | null>()
  const bytes = useMemo(() => base64ToBytes(content.base64), [content.base64])
  const presentation = content.kind === 'pptx-pdf' ? content.presentationBase64 : undefined

  useEffect(() => {
    if (!presentation) return
    const controller = new AbortController()
    void parsePresentationInWorker(
      base64ToBytes(presentation).buffer,
      fileKey,
      controller.signal
    ).then(
      (document) => {
        if (!controller.signal.aborted) setOutline(document)
      },
      () => {
        if (!controller.signal.aborted) setOutline(null)
      }
    )
    return () => controller.abort()
  }, [fileKey, presentation])

  return (
    <PdfPreviewDocument bytes={bytes} className="h-full min-h-0" onPages={setPages}>
      {pages > 0 &&
        (content.kind !== 'pptx-pdf' ? (
          <DocumentPages pages={pages} pdf={content.kind === 'pdf'} />
        ) : outline === undefined ? (
          <p className="p-3 text-xs text-muted-foreground">正在准备幻灯片导航…</p>
        ) : (
          <PresentationPanel
            key={navigation?.requestId}
            document={presentationDocument(outline, pages)}
            navigation={navigation}
            annotations={annotations}
            onRequestAnnotation={onRequestAnnotation}
            onOpenHyperlink={(url) => void window.desktopApp.codex.openExternalHttpUrl(url)}
            renderPage={(pageNumber, width, thumbnail) => (
              <Page
                pageNumber={pageNumber}
                width={width}
                devicePixelRatio={thumbnail ? 1 : undefined}
                className={thumbnail ? 'presentation-pdf-thumbnail' : 'presentation-pdf-page'}
                renderAnnotationLayer={false}
                renderTextLayer={!thumbnail}
                loading={null}
              />
            )}
          />
        ))}
    </PdfPreviewDocument>
  )
}

function DocumentPages({ pages, pdf }: { pages: number; pdf: boolean }): React.JSX.Element {
  const [page, setPage] = useState(1)
  const previewRef = useRef<HTMLDivElement>(null)
  const width = usePdfPageWidth(previewRef)
  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-slot={pdf ? 'pdf-preview' : 'word-pdf-preview'}
    >
      <nav
        aria-label="文档页码"
        className="flex shrink-0 items-center justify-center gap-3 border-b px-3 py-1"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          上一页
        </Button>
        <span className="text-xs" aria-live="polite">
          {page} / {pages}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={page === pages}
          onClick={() => setPage(page + 1)}
        >
          下一页
        </Button>
      </nav>
      <div className="min-h-0 flex-1 overflow-auto bg-muted/30 p-3">
        <div ref={previewRef} className="mx-auto max-w-3xl">
          {width > 0 && <Page pageNumber={page} width={width} renderAnnotationLayer={false} />}
        </div>
      </div>
    </div>
  )
}

function presentationDocument(
  outline: PresentationDocument | null,
  pages: number
): PresentationDocument {
  if (outline?.slides.length === pages) return outline
  return {
    width: outline?.width ?? 16,
    height: outline?.height ?? 9,
    slides: Array.from({ length: pages }, (_, index) => ({
      id: `slide-${index + 1}`,
      number: index + 1,
      name: `幻灯片 ${index + 1}`,
      elements: []
    }))
  }
}
