// Modale dossier complet — contenu des listes clients / prospects.
// Affiche TOUT le dossier (identité, pièces, historique) avec les actions de
// décision KYC intégrées : aucune navigation vers une autre page.
'use client';

import { useState } from 'react';

import {
  CLIENT_STATUS_LABEL,
  isClient,
  PROSPECT_STATUS_LABEL,
  type Dossier,
} from '../../lib/demo-data';

import { Badge } from './Badge';
import { Button } from './Button';
import { DetailGrid } from './DetailGrid';
import { Input } from './Input';
import { Modal } from './Modal';
import { Tabs } from './Tabs';

const DEMO_DOCUMENTS = [
  {
    type: 'CNI',
    statut: 'valide',
    expireLe: '2030-12-31',
    ocr: { nom: 'DIALLO', prenom: 'Awa', dateNaissance: '1995-04-12' },
  },
  { type: 'Justificatif de revenus', statut: 'a_verifier', expireLe: '—', ocr: null },
];

export interface DossierModalProps {
  dossier: Dossier | null;
  onClose: () => void;
}

export function DossierModal({ dossier, onClose }: DossierModalProps) {
  const [decision, setDecision] = useState<'valide' | 'pieces_demandees' | 'refuse' | null>(null);
  const [motif, setMotif] = useState('');
  const [sent, setSent] = useState(false);

  const statutLabel = dossier
    ? isClient(dossier)
      ? CLIENT_STATUS_LABEL[dossier.statut]
      : (PROSPECT_STATUS_LABEL[dossier.statut] ?? dossier.statut)
    : '';

  const identite: [string, string][] = dossier
    ? isClient(dossier)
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
        ]
    : [];

  return (
    <Modal
      open={dossier !== null}
      onClose={onClose}
      size="lg"
      title={dossier ? `Dossier ${dossier.nom}` : 'Dossier'}
      description={dossier ? `${dossier.id} · ${dossier.agence} · ${statutLabel}` : undefined}
    >
      {dossier ? (
        <div className="space-y-6">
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
                        className="border-hairline flex items-center justify-between rounded-xl border p-3"
                      >
                        <div>
                          <p className="text-ink text-sm font-medium">{doc.type}</p>
                          {doc.ocr && (
                            <p className="text-muted text-xs">
                              OCR : {doc.ocr.nom} {doc.ocr.prenom} · {doc.ocr.dateNaissance}
                            </p>
                          )}
                          <p className="text-muted text-xs">Expire le {doc.expireLe}</p>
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
                  <p className="text-muted text-sm">
                    Inscription en ligne le 05/08/2026 · contrôle AML passé · aucun refus antérieur.
                  </p>
                ),
              },
            ]}
          />

          {/* Décision — intégrée à la modale, aucune navigation */}
          <div className="border-hairline border-t pt-5">
            <p className="text-ink mb-3 text-sm font-semibold">Décision de l&apos;agent</p>
            {sent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2.5 text-sm font-medium"
              >
                {decision === 'valide'
                  ? 'Le KYC est validé : le prospect devient client qualifié (prospect_qualifie).'
                  : decision === 'pieces_demandees'
                    ? 'Une demande de pièces a été envoyée au prospect.'
                    : 'Le refus a été enregistré avec son motif et tracé (audit + historique opposable).'}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setDecision('valide')}>Valider le KYC</Button>
                  <Button variant="secondary" onClick={() => setDecision('pieces_demandees')}>
                    Demander des pièces
                  </Button>
                  <Button variant="danger" onClick={() => setDecision('refuse')}>
                    Refuser le dossier
                  </Button>
                </div>
                {decision ? (
                  <div className="bg-elevated rounded-2xl p-4">
                    <p className="text-ink text-sm font-medium">
                      {decision === 'valide'
                        ? 'Confirmer la validation (le compte client sera activé, US-C-08).'
                        : decision === 'pieces_demandees'
                          ? 'Le prospect sera notifié des pièces manquantes (SMS).'
                          : 'Motif obligatoire du refus (opposable — US-C-07) :'}
                    </p>
                    {decision === 'refuse' && (
                      <div className="mt-3">
                        <Input
                          value={motif}
                          onChange={e => setMotif(e.target.value)}
                          placeholder="Identité incohérente avec la pièce fournie…"
                        />
                      </div>
                    )}
                    <div className="mt-3 flex gap-2">
                      <Button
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
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
