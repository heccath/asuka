// Supervision des sauvegardes et de la reprise après sinistre (D10c) : lecture
// seule — dernière sauvegarde, RPO/RTO observés, exercices de restauration.
'use client';

import { useSession } from '../../../components/auth/AuthGate';
import { BackupsOverview } from '../../../components/sauvegardes/BackupsOverview';
import { PageHeader } from '../../../components/ui';

export default function SauvegardesPage() {
  const { isDemo } = useSession();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Sauvegardes"
        description="État des sauvegardes, objectifs de reprise (RPO, RTO) et exercices de restauration."
      />
      {isDemo ? (
        <p className="text-muted text-sm">
          La supervision n’est pas disponible en mode démonstration.
        </p>
      ) : (
        <BackupsOverview />
      )}
    </div>
  );
}
