'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  activateIntegrationApi,
  configureIntegrationApi,
  fetchIntegrations,
  fetchProviders,
  suspendIntegrationApi,
  testIntegrationApi,
  type ApiIntegration,
  type ApiProvider,
} from '../../lib/integrations';
import { Badge, Button, Card, Input, Modal, type BadgeProps } from '../ui';

const STATUS: Record<string, { label: string; tone: NonNullable<BadgeProps['tone']> }> = {
  configured: { label: 'Configurée', tone: 'neutral' },
  tested: { label: 'Testée en sandbox', tone: 'info' },
  active: { label: 'Active', tone: 'success' },
  suspended: { label: 'Suspendue', tone: 'danger' },
};

const CATEGORIES: Record<string, string> = {
  mobile_money: 'Mobile money',
  sms: 'SMS',
  kyc: 'Vérification d’identité',
  bank: 'Banque',
  email: 'E-mail',
};

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

export interface IntegrationsPanelProps {
  canConfigure: boolean;
}

/** Fournisseurs, configuration sandbox, test, activation en production, suspension. */
export function IntegrationsPanel({ canConfigure }: IntegrationsPanelProps) {
  const [providers, setProviders] = useState<ApiProvider[]>([]);
  const [integrations, setIntegrations] = useState<ApiIntegration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [configuring, setConfiguring] = useState<ApiProvider | null>(null);
  const [toActivate, setToActivate] = useState<ApiIntegration | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [merchantCode, setMerchantCode] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, i] = await Promise.all([fetchProviders(), fetchIntegrations()]);
      setProviders(p);
      setIntegrations(i);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Intégrations indisponibles.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Différé : le chargement initial ne met pas à jour l'état pendant l'effet.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function act(key: string, fn: () => Promise<unknown>, done: string): Promise<void> {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(done);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible.');
    } finally {
      setBusy(null);
    }
  }

  function openConfigure(provider: ApiProvider, existing?: ApiIntegration): void {
    setApiKey('');
    setMerchantCode(existing?.merchantCode ?? '');
    setConfiguring(provider);
  }

  function submitConfigure(): void {
    const provider = configuring;
    if (!provider) return;
    setConfiguring(null);
    void act(
      `cfg-${provider.code}`,
      () =>
        configureIntegrationApi({
          providerCode: provider.code,
          environment: 'sandbox',
          credentials: apiKey ? { apiKey } : {},
          merchantCode: merchantCode.trim() || undefined,
        }),
      `${provider.name} configuré en sandbox. Lancez le test avant l’activation.`
    );
    setApiKey('');
  }

  const byProvider = new Map(integrations.map(i => [i.provider.code, i]));

  return (
    <div className="space-y-4">
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {loading ? <p className="text-muted text-sm">Chargement…</p> : null}

      <div className="grid gap-4 md:grid-cols-2">
        {providers.map(provider => {
          const cfg = byProvider.get(provider.code);
          const status = cfg ? (STATUS[cfg.status] ?? STATUS.configured) : null;
          return (
            <Card
              key={provider.code}
              title={provider.name}
              subtitle={CATEGORIES[provider.category] ?? provider.category}
              actions={
                status ? (
                  <Badge tone={status.tone}>{status.label}</Badge>
                ) : (
                  <Badge>Non configurée</Badge>
                )
              }
            >
              {cfg ? (
                <dl className="text-muted grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt>Environnement</dt>
                  <dd className="text-ink">
                    {cfg.environment === 'production' ? 'Production' : 'Sandbox'}
                  </dd>
                  <dt>Code marchand</dt>
                  <dd className="text-ink">{cfg.merchantCode ?? '—'}</dd>
                  <dt>Identifiants</dt>
                  <dd className="text-ink">
                    {cfg.hasCredentials ? 'Enregistrés (masqués)' : 'Absents'}
                  </dd>
                  <dt>Test sandbox</dt>
                  <dd className="text-ink">{fmtDate(cfg.sandboxValidatedAt)}</dd>
                  <dt>Activée le</dt>
                  <dd className="text-ink">{fmtDate(cfg.activatedAt)}</dd>
                </dl>
              ) : (
                <p className="text-muted text-sm">Aucune configuration pour ce fournisseur.</p>
              )}
              {canConfigure ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => openConfigure(provider, cfg)}>
                    {cfg ? 'Reconfigurer' : 'Configurer'}
                  </Button>
                  {cfg && cfg.environment === 'sandbox' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={busy === `test-${cfg.id}`}
                      onClick={() =>
                        void act(
                          `test-${cfg.id}`,
                          () => testIntegrationApi(cfg.id),
                          'Test sandbox réussi.'
                        )
                      }
                    >
                      Tester en sandbox
                    </Button>
                  ) : null}
                  {cfg && cfg.status === 'tested' ? (
                    <Button size="sm" onClick={() => setToActivate(cfg)}>
                      Activer en production
                    </Button>
                  ) : null}
                  {cfg && cfg.status === 'active' ? (
                    <Button
                      size="sm"
                      variant="danger-soft"
                      isLoading={busy === `sus-${cfg.id}`}
                      onClick={() =>
                        void act(
                          `sus-${cfg.id}`,
                          () => suspendIntegrationApi(cfg.id),
                          'Intégration suspendue.'
                        )
                      }
                    >
                      Suspendre
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      <Modal
        open={configuring !== null}
        onClose={() => setConfiguring(null)}
        title={configuring ? `Configurer ${configuring.name}` : ''}
        description="La configuration se fait toujours en sandbox ; l’activation en production exige un test réussi."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfiguring(null)}>
              Annuler
            </Button>
            <Button onClick={submitConfigure}>Enregistrer</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Clé d’API"
            type="password"
            autoComplete="off"
            hint="Chiffrée à l’enregistrement, jamais réaffichée. Laisser vide efface la clé existante."
            value={apiKey}
            onChange={e => setApiKey(e.target.value)}
          />
          <Input
            label="Code marchand"
            value={merchantCode}
            onChange={e => setMerchantCode(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={toActivate !== null}
        onClose={() => setToActivate(null)}
        size="sm"
        title="Activer en production ?"
        description={
          toActivate
            ? `${toActivate.provider.name} traitera des opérations réelles dès l’activation.`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setToActivate(null)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                const target = toActivate;
                setToActivate(null);
                if (target) {
                  void act(
                    `act-${target.id}`,
                    () => activateIntegrationApi(target.id),
                    'Intégration activée en production.'
                  );
                }
              }}
            >
              Activer
            </Button>
          </>
        }
      >
        <p className="text-muted text-sm">
          Le test sandbox a été validé le {fmtDate(toActivate?.sandboxValidatedAt ?? null)}.
        </p>
      </Modal>
    </div>
  );
}
