// Intégrations (D8, US-P-08) : fournisseurs, configuration sandbox, test,
// activation en production, suspension. Les secrets ne sont jamais affichés.
'use client';

import { useSession } from '../../../components/auth/AuthGate';
import { IntegrationsPanel } from '../../../components/integrations/IntegrationsPanel';
import { PageHeader } from '../../../components/ui';

export default function IntegrationsPage() {
  const { isDemo, permissions } = useSession();
  const canConfigure = permissions.some(
    p => p.module === 'parametrage' && p.action === 'configurer'
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intégrations"
        description="Mobile money, SMS et autres fournisseurs : configuration en sandbox, test, puis activation en production."
      />
      {isDemo ? (
        <p className="text-muted text-sm">
          Les intégrations ne sont pas disponibles en mode démonstration.
        </p>
      ) : (
        <IntegrationsPanel canConfigure={canConfigure} />
      )}
    </div>
  );
}
