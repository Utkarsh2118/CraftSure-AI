'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Settings, LogOut, HelpCircle, UserCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useArtisanStudio } from '@/components/dashboard/ArtisanShell';
import { Button } from '@/components/ui/Button/Button';
import { Badge } from '@/components/ui/Badge/Badge';
import styles from './page.module.css';

export default function ArtisanSettingsPage() {
  const router = useRouter();
  const studio = useArtisanStudio();
  const { profile, artisanProfile: authArtisanProfile, signOut } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const activeWorkshop = studio?.artisanProfile ?? authArtisanProfile;

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
      router.replace('/auth/sign-in');
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Account &amp; Session</p>
        <h1 className={styles.title}>
          <Settings size={24} aria-hidden={true} /> Studio Settings
        </h1>
        <p className={styles.subtitle}>
          Review your authenticated session details, workshop identity, and support resources.
        </p>
      </header>

      <div className={styles.grid}>
        <section className={styles.card} aria-label="Account Summary">
          <h2 className={styles.cardTitle}>
            <UserCheck size={18} aria-hidden={true} /> Authenticated Account
          </h2>
          <dl className={styles.list}>
            <div className={styles.row}>
              <dt>Display Name</dt>
              <dd>{profile?.displayName ?? 'Artisan Account'}</dd>
            </div>
            <div className={styles.row}>
              <dt>Email</dt>
              <dd>{profile?.email ?? 'Unavailable'}</dd>
            </div>
            <div className={styles.row}>
              <dt>Account Role</dt>
              <dd>
                <Badge variant="status">{profile?.role ?? 'artisan'}</Badge>
              </dd>
            </div>
            {activeWorkshop && (
              <div className={styles.row}>
                <dt>Workshop Identity</dt>
                <dd>
                  {activeWorkshop.shopName} ({activeWorkshop.location.city},{' '}
                  {activeWorkshop.location.state})
                </dd>
              </div>
            )}
          </dl>

          <div className={styles.actions}>
            <Button
              type="button"
              variant="destructive"
              leftIcon={<LogOut size={16} aria-hidden={true} />}
              isLoading={isSigningOut}
              onClick={() => void handleSignOut()}
            >
              {isSigningOut ? 'Signing out...' : 'Sign Out'}
            </Button>
          </div>
        </section>

        <section className={styles.card} aria-label="Support and Guidance">
          <h2 className={styles.cardTitle}>
            <HelpCircle size={18} aria-hidden={true} /> Support &amp; Verification Help
          </h2>
          <p className={styles.text}>
            For changes to statutory GI numbers, Pehchan card documents, or shop ownership,
            contact the CraftSure AI platform verification team.
          </p>
          <p className={styles.text}>
            <strong>Verification Support:</strong> admin@craftsure.ai
          </p>
          <Link href="/about" className={styles.supportLink}>
            About CraftSure AI Verification Standards
          </Link>
        </section>
      </div>
    </div>
  );
}
