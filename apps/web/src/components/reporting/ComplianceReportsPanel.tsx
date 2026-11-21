'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  fetchRegulatory,
  fetchSocial,
  type ApiRegulatory,
  type ApiSocial,
} from '../../lib/reporting';
import { Card, StatStrip } from '../ui';

const CHANNELS: Record<string, string> = {
  guichet: 'Guichet',
  en_ligne: 'En ligne',
  agent: 'Agent terrain',
};

/** Rapport réglementaire LCB-FT (US-O-35) et rapport social. */
export function ComplianceReportsPanel() {
  const [regulatory, setRegulatory] = useState<ApiRegulatory | null>(null);
  const [social, setSocial] = useState<ApiSocial | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const [r, s] = await Promise.all([fetchRegulatory(), fetchSocial()]);
        setRegulatory(r);
        setSocial(s);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les rapports.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <p className="text-muted text-sm">Chargement des rapports…</p>;
  if (error) {
    return (
      <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
        {error}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {regulatory ? (
        <Card
          title="Rapport réglementaire LCB-FT"
          subtitle={`À jour au ${new Date(regulatory.asOf).toLocaleString('fr-FR')}`}
        >
          <StatStrip
            ariaLabel="Indicateurs LCB-FT"
            items={[
              {
                label: 'Alertes ouvertes',
                value: String(regulatory.alerts.ouvertes),
                tone: regulatory.alerts.ouvertes > 0 ? 'alert' : 'default',
              },
              { label: 'Alertes en analyse', value: String(regulatory.alerts.en_analyse) },
              { label: 'Alertes clôturées', value: String(regulatory.alerts.cloturees) },
              {
                label: 'Clients gelés',
                value: String(regulatory.frozenClients),
                tone: regulatory.frozenClients > 0 ? 'alert' : 'default',
              },
              { label: 'Déclarations (total)', value: String(regulatory.declarations.total) },
              { label: 'Déclarations (ce mois)', value: String(regulatory.declarations.lastMonth) },
            ]}
          />
        </Card>
      ) : null}
      {social ? (
        <Card
          title="Rapport social"
          subtitle={`À jour au ${new Date(social.asOf).toLocaleString('fr-FR')}`}
        >
          <StatStrip
            ariaLabel="Indicateurs sociaux"
            items={[
              { label: 'Clients actifs', value: String(social.reach.activeClients) },
              { label: 'KYC validés', value: String(social.reach.kycValidated) },
              {
                label: 'Couverture KYC',
                value: social.reach.kycCoverage.toLocaleString('fr-FR'),
                unit: '%',
              },
              { label: 'Ouvertures au guichet', value: String(social.onboarding.guichet) },
            ]}
          />
          <ul className="text-muted mt-4 space-y-1 text-sm">
            {social.onboarding.byChannel.map(c => (
              <li key={c.channel}>
                {CHANNELS[c.channel] ?? c.channel} : <span className="text-ink">{c.count}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
