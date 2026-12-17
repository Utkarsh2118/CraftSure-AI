import Link from 'next/link';
import styles from './Footer.module.css';

const MARKETPLACE_LINKS = [
  { href: '/browse', label: 'Browse Crafts' },
  { href: '/search', label: 'AI Visual Search' },
  { href: '/saved', label: 'Saved Items' },
  { href: '/cart', label: 'Shopping Cart' },
] as const;

const HERITAGE_LINKS = [
  { href: '/districts', label: 'Craft Districts' },
  { href: '/crafts', label: 'Craft Directory' },
  { href: '/about#provenance-rules', label: 'Provenance & Trust' },
  { href: '/about', label: 'About CraftSure AI' },
] as const;

const ACCOUNT_LINKS = [
  { href: '/artisan/apply', label: 'Sell with Us' },
  { href: '/orders', label: 'My Orders' },
  { href: '/auth/sign-in', label: 'Sign in' },
] as const;

export function Footer() {
  return (
    <footer className={styles.footer} role="contentinfo">
      <div className={styles.goldRule} aria-hidden="true" />
      <div className={styles.inner}>
        <div className={styles.grid}>
          {/* 1. Brand & Mission */}
          <div className={styles.brandCol}>
            <Link
              href="/"
              className={styles.brand}
              aria-label="CraftSure AI — Go to homepage"
            >
              <span className={styles.brandName}>CraftSure</span>
              <span className={styles.brandAi} aria-hidden="true">
                AI
              </span>
            </Link>

            <p className={styles.description}>
              An Uttar Pradesh handicraft and handloom marketplace connecting
              collectors with regional craft traditions and verified artisan
              storefronts.
            </p>

            <p className={styles.disclaimer}>
              AI visual similarity assists discovery by matching style and
              technique patterns; it is not proof of GI certification or
              authenticity.
            </p>
          </div>

          {/* 2. Marketplace */}
          <nav className={styles.navCol} aria-label="Marketplace">
            <h2 className={styles.heading}>Marketplace</h2>
            <ul className={styles.list}>
              {MARKETPLACE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={styles.link}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* 3. Heritage & Trust */}
          <nav className={styles.navCol} aria-label="Heritage and trust">
            <h2 className={styles.heading}>Heritage &amp; Trust</h2>
            <ul className={styles.list}>
              {HERITAGE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={styles.link}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* 4. Artisans & Account */}
          <nav className={styles.navCol} aria-label="Artisans and account">
            <h2 className={styles.heading}>Artisans &amp; Account</h2>
            <ul className={styles.list}>
              {ACCOUNT_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={styles.link}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className={styles.bottomBar}>
          <p className={styles.copyright}>
            © CraftSure AI. All rights reserved.
          </p>
          <p className={styles.regionNote}>
            Crafted for Uttar Pradesh artisan discovery &amp; provenance
            transparency.
          </p>
        </div>
      </div>
    </footer>
  );
}
