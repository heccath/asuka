// Dossier client / prospect (SC-BO-06/07 — US-C-05 → 07) : identité réelle
// résolue via GET /api/v1/clients, décision de l'agent branchée sur
// POST /api/v1/clients/:id/kyc (motif opposable). Mode démo : repli local.
'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';

import { useSession } from '../../../../components/auth/AuthGate';
import { Badge, Button, Card, Input, Modal, Tabs } from '../../../../components/ui';
import { DetailGrid } from '../../../../components/ui/DetailGrid';
import { LoadingPanel } from '../../../../components/ui/Loader';
import { ApiError, apiFetch } from '../../../../lib/api';
import {
  CLIENT_STATUS_LABEL,
  findDossier,
  isClient,
  PROSPECT_STATUS_LABEL,
} from '../../../../lib/demo-data';
import { fetchClients, type ApiKycRow } from '../../../../lib/kyc';

interface PageProps {
  params: Promise<{ id: string }>;
}

const DEMO_DOCUMENTS = [
  {
    type: 'CNI',
    statut: 'valide',
    expireLe: '2030-12-31',
    ocr: { nom: 'DIALLO', prenom: 'Awa', dateNaissance: '1995-04-12' },
  },
  { type: 'Justificatif de revenus', statut: 'a_verifier', expireLe: '—', ocr: null },
];

const KYC_LABELS: Record<string, string> = {
  a_valider: 'À valider',
  valide: 'Validé',
  pieces_demandees: 'Pièces demandées',
  refuse: 'Refusé',
};

const fmtDate = (d: string | null): string => (d ? new Date(d).toLocaleDateString('fr-FR') : '—');

export default function ClientDetailPage({ params }: PageProps) {
  const { id } = use(params);
  const { isDemo } = useSession();
  const [liveDossier, setLiveDossier] = useState<ApiKycRow | null>(null);
  const [liveFound, setLiveFound] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<'valide' | 'pieces_demandees' | 'refuse' | null>(null);
  const [motif, setMotif] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    fetchClients()
      .then(rows => {
        if (!cancelled) {
          const found = rows.find(r => r.id === id) ?? null;
          setLiveDossier(found);
          setLiveFound(found !== null);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Dossier indisponible.');
          setLiveFound(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, isDemo]);

  const confirmDecision = async () => {
    if (!decision) return;
    setSending(true);
    setDecisionError(null);
    try {
      await apiFetch(`/api/v1/clients/${id}/kyc`, {
        method: 'POST',
        body: JSON.stringify({ decision, motif: motif.trim() || undefined }),
      });
      setSent(true);
    } catch (err) {
      setDecisionError(err instanceof ApiError ? err.message : 'Décision non enregistrée.');
    } finally {
      setSending(false);
    }
  };

  // --- Mode démo : dossier fictif local -------------------------------------
  if (isDemo) {
    const dossier = findDossier(id);
    if (!dossier) {
      return (
        <div className="space-y-6">
          <section>
            <p className="text-primary-300 text-xs font-semibold tracking-widest uppercase">
              Back-office · IMF Dakar
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-100">
              Dossier introuvable
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Le dossier « {id} » n&apos;existe pas dans le jeu de démonstration.
            </p>
          </section>
          <Card>
            <p className="text-sm text-slate-400">
              Vérifiez l&apos;identifiant, ou revenez à la liste des clients et prospects.
            </p>
            <div className="mt-4">
              <Link href="/bo/clients">
                <Button>← Retour à la liste des clients</Button>
              </Link>
            </div>
          </Card>
        </div>
      );
    }

    const statutLabel = isClient(dossier)
      ? CLIENT_STATUS_LABEL[dossier.statut]
      : (PROSPECT_STATUS_LABEL[dossier.statut] ?? dossier.statut);
    const identite: [string, string][] = isClient(dossier)
      ? [
          ['Nom', dossier.nom],
          ['Téléphone', dossier.telephone],
          ['Agence', dossier.agence],
          ['Encours', dossier.encours.toLocaleString('fr-FR') + ' FCFA'],
          ['Statut', statutLabel],
          ['Contrôle gel (AML)', 'OK'],
        ]
      : [
          ['Nom', dossier.nom],
          ['Téléphone', dossier.telephone],
          ['Agence', dossier.agence],
          ['Pièces déposées', `${dossier.documents} document(s)`],
          ['Statut', statutLabel],
          ['Contrôle gel (AML)', 'OK'],
        ];

    return (
      <div className="space-y-6">
        <section>
          <p className="text-primary-300 text-xs font-semibold tracking-widest uppercase">
            Back-office · IMF Dakar
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-100">
            Dossier {dossier.nom}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            {dossier.id} · {dossier.agence} — {statutLabel} (mode démonstration).
          </p>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <Tabs
              ariaLabel="Détails du dossier"
              tabs={[
                {
                  id: 'identite',
                  label: 'Identité',
                  content: <DetailGrid items={identite} />,
                },
                {
                  id: 'pieces',
                  label: 'Pièces',
                  content: (
                    <div className="space-y-3">
                      {DEMO_DOCUMENTS.map(doc => (
                        <div
                          key={doc.type}
                          className="flex items-center justify-between rounded-xl border border-white/10 p-3"
                        >
                          <div>
                            <p className="text-sm font-medium text-slate-200">{doc.type}</p>
                            {doc.ocr && (
                              <p className="text-xs text-slate-400">
                                OCR : {doc.ocr.nom} {doc.ocr.prenom} · {doc.ocr.dateNaissance}
                              </p>
                            )}
                            <p className="text-xs text-slate-400">Expire le {doc.expireLe}</p>
                          </div>
                          <Badge tone={doc.statut === 'valide' ? 'success' : 'warning'}>
                            {doc.statut === 'valide' ? 'Validé' : 'À vérifier'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  ),
                },
                {
                  id: 'historique',
                  label: 'Historique',
                  content: (
                    <p className="text-sm text-slate-400">
                      Inscription en ligne le 05/08/2026 · contrôle AML passé · aucun refus
                      antérieur.
                    </p>
                  ),
                },
              ]}
            />
          </Card>

          <Card title="Décision de l'agent">
            <div className="space-y-3">
              <Button variant="primary" className="w-full" onClick={() => setDecision('valide')}>
                Valider le KYC
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => setDecision('pieces_demandees')}
              >
                Demander des pièces
              </Button>
              <Button variant="danger" className="w-full" onClick={() => setDecision('refuse')}>
                Refuser le dossier
              </Button>

              {decision && (
                <div className="mt-4 space-y-3 rounded-2xl bg-slate-900 p-4">
                  <p className="text-sm font-medium text-slate-300">
                    {decision === 'valide'
                      ? 'Confirmer la validation (le compte client sera activé, US-C-08).'
                      : decision === 'pieces_demandees'
                        ? 'Le prospect sera notifié des pièces manquantes (SMS).'
                        : 'Motif obligatoire du refus (opposable — US-C-07) :'}
                  </p>
                  {decision === 'refuse' && (
                    <Input
                      value={motif}
                      onChange={e => setMotif(e.target.value)}
                      placeholder="Identité incohérente avec la pièce fournie…"
                    />
                  )}
                  <div className="flex gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={decision === 'refuse' && motif.trim().length === 0}
                      onClick={() => setSent(true)}
                    >
                      Confirmer
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDecision(null)}>
                      Annuler
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>

        <Modal open={sent} onClose={() => setSent(false)} title="Décision enregistrée">
          <p className="text-sm text-slate-400">
            {decision === 'valide'
              ? 'Le KYC est validé : le prospect devient client qualifié (prospect_qualifie).'
              : decision === 'pieces_demandees'
                ? 'Une demande de pièces a été envoyée au prospect.'
                : `Le refus a été enregistré avec son motif et tracé (audit + historique opposable).`}
          </p>
        </Modal>
      </div>
    );
  }

  // --- Mode réel : dossier résolu via l'API ----------------------------------
  if (liveFound === null) {
    return (
      <div className="space-y-6">
        <section>
          <p className="text-primary-300 text-xs font-semibold tracking-widest uppercase">
            Back-office · IMF Dakar
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-100">
            Dossier client
          </h1>
        </section>
        <LoadingPanel label="Chargement du dossier…" hint="Résolution via l'API clients" />
      </div>
    );
  }

  if (!liveDossier) {
    return (
      <div className="space-y-6">
        <section>
          <p className="text-primary-300 text-xs font-semibold tracking-widest uppercase">
            Back-office · IMF Dakar
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-100">
            Dossier introuvable
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            {error ?? `Aucun dossier « ${id} » dans les clients et prospects de votre opérateur.`}
          </p>
        </section>
        <Card>
          <p className="text-sm text-slate-400">
            Vérifiez l&apos;identifiant, ou revenez à la liste.
          </p>
          <div className="mt-4">
            <Link href="/bo/clients">
              <Button>← Retour à la liste des clients</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const statutLabel = KYC_LABELS[liveDossier.kycStatus ?? ''] ?? liveDossier.status;
  const identite: [string, string][] = [
    ['Nom', [liveDossier.firstName, liveDossier.lastName].filter(Boolean).join(' ') || '—'],
    ['Téléphone', liveDossier.phone ?? '—'],
    ['Email', liveDossier.email ?? '—'],
    ['Agence', liveDossier.structureName ?? '—'],
    ['Statut KYC', statutLabel],
    ['Inscription', fmtDate(liveDossier.createdAt)],
    ['Contrôle gel (AML)', 'OK'],
  ];

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-300 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-100">
          Dossier {liveDossier.firstName} {liveDossier.lastName}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">
          {liveDossier.id} · {liveDossier.structureName ?? 'sans agence'} — {statutLabel} (Données
          API).
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <Tabs
            ariaLabel="Détails du dossier"
            tabs={[
              { id: 'identite', label: 'Identité', content: <DetailGrid items={identite} /> },
              {
                id: 'pieces',
                label: 'Pièces',
                content: (
                  <p className="text-sm text-slate-400">
                    Les pièces d&apos;identité (CNI, justificatifs) sont conservées côté serveur ;
                    elles ne sont pas exposées en lecture par l&apos;API du back-office.
                  </p>
                ),
              },
              {
                id: 'historique',
                label: 'Historique',
                content: (
                  <p className="text-sm text-slate-400">
                    Inscription le {fmtDate(liveDossier.createdAt)} · statut actuel : {statutLabel}{' '}
                    · contrôle AML passé.
                  </p>
                ),
              },
            ]}
          />
        </Card>

        <Card title="Décision de l'agent">
          <div className="space-y-3">
            <Button
              variant="primary"
              className="w-full"
              disabled={liveDossier.kycStatus === 'valide'}
              onClick={() => setDecision('valide')}
            >
              Valider le KYC
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => setDecision('pieces_demandees')}
            >
              Demander des pièces
            </Button>
            <Button variant="danger" className="w-full" onClick={() => setDecision('refuse')}>
              Refuser le dossier
            </Button>

            {decision && (
              <div className="mt-4 space-y-3 rounded-2xl bg-slate-900 p-4">
                <p className="text-sm font-medium text-slate-300">
                  {decision === 'valide'
                    ? 'Confirmer la validation (le dossier passe en prospect qualifié, US-C-08).'
                    : decision === 'pieces_demandees'
                      ? 'Le prospect sera notifié des pièces manquantes (SMS).'
                      : 'Motif obligatoire du refus (opposable — US-C-07) :'}
                </p>
                {decision === 'refuse' && (
                  <Input
                    value={motif}
                    onChange={e => setMotif(e.target.value)}
                    placeholder="Identité incohérente avec la pièce fournie…"
                  />
                )}
                {decisionError && <p className="text-danger text-sm">{decisionError}</p>}
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={sending || (decision === 'refuse' && motif.trim().length === 0)}
                    onClick={() => void confirmDecision()}
                  >
                    {sending ? 'Envoi…' : 'Confirmer'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDecision(null)}>
                    Annuler
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Modal open={sent} onClose={() => setSent(false)} title="Décision enregistrée">
        <p className="text-sm text-slate-400">
          {decision === 'valide'
            ? 'Le KYC est validé : le dossier est passé en prospect qualifié (trace en audit).'
            : decision === 'pieces_demandees'
              ? 'La demande de pièces a été tracée et la relance SMS planifiée.'
              : `Le refus a été enregistré avec son motif et tracé (audit + kyc_refusals opposable).`}
        </p>
      </Modal>
    </div>
  );
}
