// Membres d'un groupe solidaire : liste, ajout, retrait motivé et historique.
'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  addGroupMemberApi,
  fetchGroupHistory,
  removeGroupMemberApi,
  type ApiGroupMember,
  type ApiGroupMemberEvent,
} from '../../lib/groups';
import { fetchClients, type ApiKycRow } from '../../lib/kyc';
import { Button, Input, Select } from '../ui';

export const ROLE_LABELS: Record<string, string> = {
  president: 'Président·e',
  tresorier: 'Trésorier·ère',
  secretaire: 'Secrétaire',
};

export interface GroupMembersPanelProps {
  groupId: string;
  members: ApiGroupMember[];
  canModify: boolean;
  /** Le groupe est actif (ni clôturé) : seul cas où l'on modifie les membres. */
  editable: boolean;
  onChanged: () => void;
}

export function GroupMembersPanel({
  groupId,
  members,
  canModify,
  editable,
  onChanged,
}: GroupMembersPanelProps) {
  const [clients, setClients] = useState<ApiKycRow[]>([]);
  const [clientId, setClientId] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState<ApiGroupMemberEvent[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const active = members.filter(m => m.status === 'actif');
  const activeIds = new Set(active.map(m => m.clientId));
  const canEdit = canModify && editable;

  useEffect(() => {
    if (!canEdit) return;
    void fetchClients()
      .then(list => setClients(list))
      .catch(() => setClients([]));
  }, [canEdit]);

  useEffect(() => {
    if (!showHistory) return;
    void fetchGroupHistory(groupId)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [showHistory, groupId, members]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      <p className="text-muted text-xs">{active.length} membre(s) actif(s)</p>
      <ul className="divide-hairline border-hairline divide-y rounded-xl border">
        {members.map(m => (
          <li key={m.id} className="space-y-2 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-ink text-sm font-medium">
                  {m.lastName} {m.firstName}
                </p>
                <p className="text-muted text-xs">
                  {m.status === 'actif'
                    ? m.phone
                    : `Retiré${m.leftReason ? ` — ${m.leftReason}` : ''}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted text-xs">
                  {m.status === 'actif' ? (ROLE_LABELS[m.role ?? ''] ?? 'Membre') : 'Ancien membre'}
                </span>
                {canEdit && m.status === 'actif' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setRemoving(removing === m.clientId ? null : m.clientId);
                      setReason('');
                    }}
                  >
                    Retirer
                  </Button>
                ) : null}
              </div>
            </div>
            {removing === m.clientId ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Input
                    label="Motif du retrait"
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                  />
                </div>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={!reason.trim() || busy}
                  onClick={() =>
                    void run(async () => {
                      await removeGroupMemberApi(groupId, m.clientId, reason);
                      setRemoving(null);
                    })
                  }
                >
                  Confirmer le retrait
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {canEdit ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Select
              label="Ajouter un membre"
              value={clientId}
              onChange={e => setClientId(e.target.value)}
              placeholder="Choisir un client"
              options={clients
                .filter(c => !activeIds.has(c.id))
                .map(c => ({
                  label: `${c.lastName ?? ''} ${c.firstName ?? ''}`.trim() || c.id,
                  value: c.id,
                }))}
            />
          </div>
          <Button
            disabled={!clientId || busy}
            onClick={() =>
              void run(async () => {
                await addGroupMemberApi(groupId, { clientId });
                setClientId('');
              })
            }
          >
            Ajouter
          </Button>
        </div>
      ) : null}

      <button
        type="button"
        className="text-primary-600 text-sm font-medium underline"
        aria-expanded={showHistory}
        onClick={() => setShowHistory(v => !v)}
      >
        {showHistory ? 'Masquer l’historique' : 'Historique des membres'}
      </button>
      {showHistory ? (
        history.length === 0 ? (
          <p className="text-muted text-sm">Aucun mouvement enregistré.</p>
        ) : (
          <ul className="divide-hairline border-hairline divide-y rounded-xl border">
            {history.map(h => (
              <li key={h.id} className="px-3 py-2 text-sm">
                <span className="text-ink font-medium">
                  {h.lastName} {h.firstName}
                </span>{' '}
                — {h.event === 'ajout' ? 'ajouté' : 'retiré'} le{' '}
                {new Date(h.at).toLocaleDateString('fr-FR')}
                {h.reason ? <span className="text-muted"> ({h.reason})</span> : null}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
