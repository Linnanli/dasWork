import { type FC, Fragment } from 'react'
import { useTranslation } from 'react-i18next'

import Footer from '@/components/website/Footer'
import SectionDivider from '@/components/website/SectionDivider'
import { usePageMeta } from '@/hooks/usePageMeta'
import { isEnglishSite } from '@/utils/urls'
import FAQSection from './components/FAQSection'
import FeaturesSection from './components/FeaturesSection'
import HeroSection from './components/HeroSection'
import HighlightsSection from './components/HighlightsSection'
import ProvidersSection from './components/ProvidersSection'
import TeamCollaborationSection from './components/TeamCollaborationSection'
import WhySection from './components/WhySection'

const HomePage: FC = () => {
  usePageMeta('home')
  const { i18n } = useTranslation()
  const isEn = isEnglishSite(i18n.resolvedLanguage || i18n.language)

  const sections = isEn
    ? [WhySection, TeamCollaborationSection, ProvidersSection]
    : [FeaturesSection, TeamCollaborationSection, ProvidersSection, HighlightsSection]

  return (
    <div className="bg-background min-h-screen">
      <HeroSection />
      {sections.map((Section, index) => (
        <Fragment key={index}>
          <SectionDivider />
          <Section />
        </Fragment>
      ))}
      <FAQSection />
      <Footer />
    </div>
  )
}

export default HomePage
