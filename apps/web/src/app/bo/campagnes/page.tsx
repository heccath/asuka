// Campagnes de relance programmées (D10a) : cible, canal, modèle, planification
// et suivi des envois, adossés au moteur de notifications. 100 % API.
'use client';

import { useSession } from '../../../components/auth/AuthGate';
import { CampaignsPanel } from '../../../components/campagnes/CampaignsPanel';
import { PageHeader } from '../../../components/ui';

export default function CampagnesPage() {
  const { isDemo, permissions } = useSession();
  const has = (action: string): boolean =>
    permissions.some(p => p.module === 'notifications' && p.action === action);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campagnes"
        description="Relances programmées par SMS, e-mail ou notification : choisissez la cible, le modèle et la date, puis suivez chaque envoi."
      />
      {isDemo ? (
        <p className="text-muted text-sm">
          Les campagnes ne sont pas disponibles en mode démonstration.
        </p>
      ) : (
        <CampaignsPanel canCreate={has('creer')} canRun={has('executer')} />
      )}
    </div>
  );
}
