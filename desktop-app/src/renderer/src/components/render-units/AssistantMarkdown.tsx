import { Streamdown, type Components, type PluginConfig } from 'streamdown'
import { cjk } from '@streamdown/cjk'
import { code } from '@streamdown/code'
import { math } from '@streamdown/math'
import { mermaid } from '@streamdown/mermaid'
import { referenceInlineRehypePlugins } from '@/lib/referenceInlineMarkdown'
import { referenceUrlTransform } from '@/lib/referenceInlineTarget'

// Adapt only the plugin composition boundary between separate Shiki type copies.
const plugins: PluginConfig = { code: code as unknown as PluginConfig['code'], math, mermaid, cjk }
const animation = { animation: 'fadeIn', duration: 120, sep: 'word' as const, stagger: 12 }
export function AssistantMarkdown({
  children,
  components,
  isAnimating = false
}: {
  children: string
  components: Components
  isAnimating?: boolean
}): React.JSX.Element {
  return (
    <Streamdown
      animated={animation}
      components={components}
      isAnimating={isAnimating}
      mode="streaming"
      plugins={plugins}
      rehypePlugins={referenceInlineRehypePlugins}
      urlTransform={referenceUrlTransform}
    >
      {children}
    </Streamdown>
  )
}
