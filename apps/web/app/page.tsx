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
