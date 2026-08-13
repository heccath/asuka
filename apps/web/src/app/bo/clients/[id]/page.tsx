// Dossier client / prospect (SC-BO-06/07 — Sprint 3–4) : identité réelle du
// dossier (résolue par id depuis lib/demo-data), pièces (OCR), historique et
// décision de l'agent (valider / demander des pièces / refuser avec motif
// opposable US-C-07). Données de démonstration en socle.
'use client';

import Link from 'next/link';
import { use, useState } from 'react';

import { Badge, Button, Card, Input, Modal, Tabs } from '../../../../components/ui';
import {
  CLIENT_STATUS_LABEL,
  findDossier,
  isClient,
  PROSPECT_STATUS_LABEL,
} from '../../../../lib/demo-data';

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

export default function ClientDetailPage({ params }: PageProps) {
  const { id } = use(params);
  const [decision, setDecision] = useState<'valide' | 'pieces_demandees' | 'refuse' | null>(null);
  const [motif, setMotif] = useState('');
  const [sent, setSent] = useState(false);

  const dossier = findDossier(id);

  if (!dossier) {
    return (
      <div className="space-y-6">
        <section>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
            Back-office · IMF Dakar
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Dossier introuvable</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Le dossier « {id} » n&apos;existe pas dans le jeu de démonstration.
          </p>
        </section>
        <Card>
          <p className="text-sm text-slate-600">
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
    : PROSPECT_STATUS_LABEL[dossier.statut] ?? dossier.statut;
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
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Dossier {dossier.nom}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          {dossier.id} · {dossier.agence} — {statutLabel} (données de démonstration).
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
                content: (
                  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {identite.map(([k, v]) => (
                      <div key={k} className="border-b border-slate-100 pb-2">
                        <dt className="text-xs font-medium text-slate-400 uppercase">{k}</dt>
                        <dd className="mt-0.5 text-sm font-medium text-slate-800">{v}</dd>
                      </div>
                    ))}
                  </dl>
                ),
              },
              {
                id: 'pieces',
                label: 'Pièces',
                content: (
                  <div className="space-y-3">
                    {DEMO_DOCUMENTS.map(doc => (
                      <div
                        key={doc.type}
                        className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-800">{doc.type}</p>
                          {doc.ocr && (
                            <p className="text-xs text-slate-500">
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
                  <p className="text-sm text-slate-500">
                    Inscription en ligne le 05/08/2026 · contrôle AML passé · aucun refus antérieur.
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
              <div className="mt-4 space-y-3 rounded-2xl bg-slate-50 p-4">
                <p className="text-sm font-medium text-slate-700">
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
        <p className="text-sm text-slate-600">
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
