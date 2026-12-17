import Image from 'next/image';
import Link from 'next/link';
import { Footer, Header } from '@/components/layout';
import styles from './page.module.css';

const crafts = [
  {
    name: 'Chikankari',
    location: 'Lucknow',
    description: 'Delicate hand embroidery crafted with patience and timeless elegance.',
    imageSrc: '/images/products/chikankari-kurta.jpg',
    imageAlt: 'Hand-embroidered Lucknow Chikankari white cotton kurta',
    href: '/crafts/lucknow-chikankari',
  },
  {
    name: 'Banarasi Silk',
    location: 'Varanasi',
    description: 'Luxurious handloom silk weaving inspired by centuries of tradition.',
    imageSrc: '/images/products/banarasi-saree.jpg',
    imageAlt: 'Handwoven Banarasi silk saree with traditional zari brocade',
    href: '/crafts/banarasi-silk',
  },
  {
    name: 'Brass Handicrafts',
    location: 'Moradabad',
    description: 'Hand-engraved brassware shaped and chased by skilled artisan hands.',
    imageSrc: '/images/products/moradabad-brass-urn.jpg',
    imageAlt: 'Moradabad hand-engraved brass urn with floral motifs',
    href: '/crafts/moradabad-brassware',
  },
  {
    name: 'Terracotta',
    location: 'Gorakhpur',
    description: 'River clay, imagination and firing tradition transformed into art.',
    imageSrc: '/images/products/terracotta-elephant.jpg',
    imageAlt: 'Gorakhpur terracotta clay elephant sculpture with hand-applied filigree',
    href: '/crafts/gorakhpur-terracotta',
  },
] as const;

const highlights = [
  {
    number: '01',
    title: 'Discover Authentic Crafts',
    description:
      'Explore handmade products rooted in the regional craft heritage of Uttar Pradesh.',
  },
  {
    number: '02',
    title: 'Meet Artisan Communities',
    description:
      'Learn about the makers, traditional techniques and stories behind each creation.',
  },
  {
    number: '03',
    title: 'Explore Craft Regions',
    description:
      'Browse regional craft traditions by district, material and cultural identity.',
  },
] as const;

const aiSearchSteps = [
  {
    step: '01',
    title: 'Upload a craft photograph',
    description: 'Select or drop a clear photo of a textile, metalware, woodwork, or pottery piece.',
  },
  {
    step: '02',
    title: 'Discover visual style and technique matches',
    description:
      'Compare visual patterns against regional craft references and common technique signatures.',
  },
  {
    step: '03',
    title: 'Explore related crafts, districts and products',
    description:
      'Follow matching craft categories to their originating Uttar Pradesh districts and listings.',
  },
] as const;

const regionalHighlights = [
  {
    district: 'Lucknow',
    craft: 'Chikankari',
    description:
      'Delicate shadow-work (bakhiya), murri, and jaali hand embroidery practiced on fine cotton and mulmul.',
    href: '/districts/lucknow',
    linkLabel: 'Explore Lucknow crafts',
  },
  {
    district: 'Varanasi',
    craft: 'Banarasi Silk',
    description:
      'Handloom silk weaving known for kadwa brocade motifs and traditional metallic zari borders.',
    href: '/districts/varanasi',
    linkLabel: 'Explore Varanasi crafts',
  },
  {
    district: 'Moradabad',
    craft: 'Brassware',
    description:
      'Sand-cast brass vessels and decor finished with hand-chased naqqaashi engraving.',
    href: '/districts/moradabad',
    linkLabel: 'Explore Moradabad crafts',
  },
] as const;

const provenancePillars = [
  {
    number: '01',
    title: 'ODOP is not statutory GI recognition',
    description:
      'One District One Product (ODOP) promotes regional craft clusters, whereas Geographical Indication (GI) is a separate statutory status.',
  },
  {
    number: '02',
    title: 'Visual similarity is not proof of authenticity',
    description:
      'AI results indicate stylistic likeness only and never replace documented origin or authorized-user certification.',
  },
  {
    number: '03',
    title: 'Certificate verification workflow',
    description:
      'Items with an issued provenance record can be checked through the platform certificate verification workflow using its issued verification code.',
  },
] as const;

export default function HomePage() {
  return (
    <>
      <Header />

      <main id="main-content" className={styles.main}>
        {/* HERO SECTION */}
        <section className={styles.heroSection}>
          <div className="container">
            <div className={styles.hero}>
              <div className={styles.heroContent}>
                <span className={styles.heroEyebrow}>
                  <span className={styles.heroDot} aria-hidden="true" />
                  MADE IN UTTAR PRADESH
                </span>

                <h1 className={styles.heroTitle}>
                  Every craft has a story.
                  <span className={styles.heroTitleAccent}>
                    Every artisan deserves a stage.
                  </span>
                </h1>

                <p className={styles.heroDescription}>
                  Discover the timeless beauty of Uttar Pradesh&apos;s handmade
                  treasures. Explore regional crafts, meet artisan communities,
                  and bring generations of creativity into your home.
                </p>

                <div className={styles.heroActions}>
                  <Link href="/browse" className={styles.heroPrimaryBtn}>
                    Explore Handcrafted Products
                    <span className={styles.heroPrimaryArrow} aria-hidden="true">
                      →
                    </span>
                  </Link>

                  <Link href="/districts" className={styles.heroSecondaryBtn}>
                    Discover Craft Regions
                  </Link>
                </div>

                <div className={styles.heroStats}>
                  <div className={styles.heroStat}>
                    <strong>ODOP</strong>
                    <span>District crafts</span>
                  </div>

                  <div className={styles.heroStatDivider} aria-hidden="true" />

                  <div className={styles.heroStat}>
                    <strong>Heritage</strong>
                    <span>Generations of skill</span>
                  </div>

                  <div className={styles.heroStatDivider} aria-hidden="true" />

                  <div className={styles.heroStat}>
                    <strong>Handmade</strong>
                    <span>Made by artisans</span>
                  </div>
                </div>
              </div>

              <div className={styles.heroVisual}>
                <div className={styles.heroCraftPanel}>
                  <div className={styles.heroPanelHeader}>
                    <span className={styles.heroPanelLabel}>
                      THE ART OF UTTAR PRADESH
                    </span>
                    <span className={styles.heroPanelTag}>Saharanpur</span>
                  </div>

                  <div className={styles.heroImageFrame}>
                    <Image
                      src="/images/products/saharanpur-screen.jpg"
                      alt="Hand-carved Saharanpur wooden jali screen showcasing intricate Uttar Pradesh joinery"
                      width={763}
                      height={508}
                      sizes="(max-width: 860px) 100vw, 440px"
                      priority
                      className={styles.heroImage}
                    />
                  </div>

                  <div className={styles.heroCraftInfo}>
                    <div>
                      <span className={styles.heroCraftSmall}>
                        CRAFTED WITH CULTURE
                      </span>
                      <p className={styles.heroCraftSubtitle}>
                        Tradition, beautifully preserved.
                      </p>
                    </div>

                    <span className={styles.heroCraftNumber} aria-hidden="true">
                      01
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CRAFT COLLECTION */}
        <section className={styles.collectionSection} aria-labelledby="heritage-crafts-heading">
          <div className="container">
            <div className={styles.sectionHeader}>
              <span className={styles.sectionEyebrow}>FROM THE HEART OF INDIA</span>

              <h2 id="heritage-crafts-heading" className={styles.sectionTitle}>
                Explore Our Craft Heritage
              </h2>

              <p className={styles.sectionLead}>
                Every region has its own identity. Every craft carries
                generations of knowledge, creativity and culture.
              </p>
            </div>

            <div className={styles.craftGrid}>
              {crafts.map((craft) => (
                <Link key={craft.name} href={craft.href} className={styles.craftCard}>
                  <div className={styles.craftImageWrap}>
                    <Image
                      src={craft.imageSrc}
                      alt={craft.imageAlt}
                      fill
                      sizes="(max-width: 560px) 100vw, (max-width: 1024px) 50vw, 280px"
                      className={styles.craftImage}
                    />
                  </div>

                  <span className={styles.craftLocation}>{craft.location}</span>
                  <h3 className={styles.craftTitle}>{craft.name}</h3>
                  <p className={styles.craftDescription}>{craft.description}</p>

                  <span className={styles.craftLinkLabel}>
                    Explore craft <span aria-hidden="true">→</span>
                  </span>
                </Link>
              ))}
            </div>

            <div className={styles.collectionActions}>
              <Link href="/browse" className={styles.collectionCta}>
                View All Crafts <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>

        {/* WHY CRAFTSURE */}
        <section className={styles.purposeSection} aria-labelledby="our-purpose-heading">
          <div className="container">
            <div className={styles.sectionHeader}>
              <span className={styles.sectionEyebrow}>OUR PURPOSE</span>

              <h2 id="our-purpose-heading" className={styles.sectionTitle}>
                Keeping tradition alive
              </h2>

              <p className={styles.sectionLead}>
                CraftSure AI connects culture, craftsmanship and discovery
                through a thoughtfully curated digital experience.
              </p>
            </div>

            <div className={styles.purposeGrid}>
              {highlights.map((item) => (
                <article key={item.number} className={styles.purposeCard}>
                  <span className={styles.purposeNumber} aria-hidden="true">
                    {item.number}
                  </span>
                  <h3 className={styles.purposeCardTitle}>{item.title}</h3>
                  <p className={styles.purposeCardDesc}>{item.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* AI VISUAL SEARCH SHOWCASE */}
        <section className={styles.aiSearchSection} aria-labelledby="ai-visual-search-heading">
          <div className="container">
            <div className={styles.aiSearchGrid}>
              <div className={styles.aiSearchIntro}>
                <span className={styles.sectionEyebrow}>AI-ASSISTED DISCOVERY</span>

                <h2 id="ai-visual-search-heading" className={styles.aiSearchTitle}>
                  Identify crafts by sight.
                </h2>

                <p className={styles.aiSearchLead}>
                  Have a photograph of a handloom weave, brass vessel, or carved
                  wood panel? Use CraftSure AI&apos;s visual search to explore
                  matching regional craft traditions and related marketplace items.
                </p>

                <p className={styles.aiDisclaimer}>
                  AI visual similarity is indicative only and does not establish GI
                  status, official certification or product authenticity.
                </p>

                <div className={styles.aiSearchActions}>
                  <Link href="/search" className={styles.heroPrimaryBtn}>
                    Try AI Visual Search
                    <span className={styles.heroPrimaryArrow} aria-hidden="true">
                      →
                    </span>
                  </Link>
                </div>
              </div>

              <ol className={styles.aiStepsList}>
                {aiSearchSteps.map((item) => (
                  <li key={item.step} className={styles.aiStepCard}>
                    <span className={styles.aiStepNumber} aria-hidden="true">
                      {item.step}
                    </span>
                    <div>
                      <h3 className={styles.aiStepTitle}>{item.title}</h3>
                      <p className={styles.aiStepDesc}>{item.description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* REGIONAL CRAFT HIGHLIGHTS */}
        <section className={styles.regionalSection} aria-labelledby="regional-highlights-heading">
          <div className="container">
            <div className={styles.sectionHeader}>
              <span className={styles.sectionEyebrow}>REGIONAL CRAFT COMMUNITIES</span>

              <h2 id="regional-highlights-heading" className={styles.sectionTitle}>
                Living traditions across Uttar Pradesh
              </h2>

              <p className={styles.sectionLead}>
                Each craft cluster carries distinct materials, tools and regional
                techniques shaped over generations.
              </p>
            </div>

            <div className={styles.regionalGrid}>
              {regionalHighlights.map((item) => (
                <article key={item.district} className={styles.regionalCard}>
                  <span className={styles.craftLocation}>{item.district}</span>
                  <h3 className={styles.regionalCardTitle}>{item.craft}</h3>
                  <p className={styles.regionalCardDesc}>{item.description}</p>
                  <Link href={item.href} className={styles.regionalCardLink}>
                    {item.linkLabel} <span aria-hidden="true">→</span>
                  </Link>
                </article>
              ))}
            </div>

            <div className={styles.regionalActions}>
              <Link href="/artisan/apply" className={styles.heroSecondaryBtn}>
                Apply to Sell Your Craft <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>

        {/* PROVENANCE & TRUST */}
        <section className={styles.provenanceSection} aria-labelledby="provenance-trust-heading">
          <div className="container">
            <div className={styles.sectionHeader}>
              <span className={styles.sectionEyebrow}>PROVENANCE &amp; INSTITUTIONAL TRUST</span>

              <h2 id="provenance-trust-heading" className={styles.sectionTitle}>
                Clarity before every purchase
              </h2>

              <p className={styles.sectionLead}>
                CraftSure AI separates regional promotion, stylistic AI matching,
                and audited provenance verification into clear standards.
              </p>
            </div>

            <div className={styles.provenanceGrid}>
              {provenancePillars.map((pillar) => (
                <article key={pillar.number} className={styles.provenanceCard}>
                  <span className={styles.purposeNumber} aria-hidden="true">
                    {pillar.number}
                  </span>
                  <h3 className={styles.purposeCardTitle}>{pillar.title}</h3>
                  <p className={styles.purposeCardDesc}>{pillar.description}</p>
                </article>
              ))}
            </div>

            <div className={styles.provenanceActions}>
              <Link href="/about#provenance-rules" className={styles.collectionCta}>
                Read Provenance Standards <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>

        {/* DISTRICTS CTA */}
        <section className={styles.districtsSection} aria-labelledby="discover-origin-heading">
          <div className="container">
            <div className={styles.districtsInner}>
              <span className={styles.districtsEyebrow}>DISCOVER THE ORIGIN</span>

              <h2 id="discover-origin-heading" className={styles.districtsTitle}>
                A craft for every district.
              </h2>

              <p className={styles.districtsLead}>
                Journey through the districts of Uttar Pradesh and discover
                the unique art forms that make every place special.
              </p>

              <Link href="/districts" className={styles.districtsCta}>
                Explore Districts <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
