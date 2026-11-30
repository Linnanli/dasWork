export interface HeaderLink {
  href: string
  label: string
  badge?: string
  external?: boolean
  active?: boolean
  analyticsLocation?: string
  onClick?: () => string | undefined
  children?: HeaderLink[]
}

interface HeaderLabels {
  desktop: string
  mobile: string
  docs: string
  resources: string
  articles: string
  careers: string
  enterprise: string
  pricing: string
  pricing_badge: string
}

interface HeaderNavigationOptions {
  labels: HeaderLabels
  language: string
  englishSite: boolean
  pathname: string
  docsActive?: boolean
  enterpriseHref?: string
  onEnterpriseClick?: () => string | undefined
}

export function getHeaderLinks(options: HeaderNavigationOptions): HeaderLink[] {
  const { labels, pathname, docsActive = false } = options
  const desktop: HeaderLink = {
    href: '/',
    label: labels.desktop,
    active: !docsActive && pathname === '/'
  }

  /* 暂时隐藏桌面版以外的菜单入口。
  const { language, englishSite, enterpriseHref, onEnterpriseClick } = options
  const chinese = language.toLowerCase().startsWith('zh')
  const mobile: HeaderLink = {
    href: '/mobile',
    label: labels.mobile,
    active: !docsActive && pathname.startsWith('/mobile')
  }
  const docs: HeaderLink = {
    href: `/docs/${chinese ? 'zh-cn' : 'en'}/`,
    label: labels.docs,
    active: docsActive
  }
  const enterprise: HeaderLink = {
    href: enterpriseHref ?? (chinese ? 'https://enterprise.cherryai.com.cn' : 'https://enterprise.cherryai.com'),
    label: labels.enterprise,
    external: true,
    analyticsLocation: 'header_enterprise',
    onClick: onEnterpriseClick
  }
  const pricing: HeaderLink = {
    href: '/subscription',
    label: labels.pricing,
    badge: englishSite ? labels.pricing_badge : undefined,
    active: !docsActive && (pathname === '/subscription' || pathname.startsWith('/subscription/'))
  }
  const resourceLinks: HeaderLink[] = [
    {
      href: '/resources/articles/',
      label: labels.articles,
      active: !docsActive && pathname.startsWith('/resources/articles')
    }
  ]
  const resources: HeaderLink = {
    href: '/resources',
    label: labels.resources,
    active: resourceLinks.some((item) => item.active),
    children: resourceLinks
  }

  return englishSite
    ? [desktop, mobile, pricing, enterprise, resources, docs]
    : [
        desktop,
        mobile,
        pricing,
        enterprise,
        resources,
        { href: '/careers', label: labels.careers, active: !docsActive && pathname === '/careers' },
        docs
      ]
  */
  return [desktop]
}
