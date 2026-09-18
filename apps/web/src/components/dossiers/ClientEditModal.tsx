'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import { updateClientApi, type ApiKycRow } from '../../lib/kyc';
import { fetchStructures } from '../../lib/structures';
import { Button, Input, Modal, PhoneInput, Select, isValidPhone } from '../ui';

export interface ClientEditModalProps {
  dossier: ApiKycRow | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

/** Modification d'un dossier (identité + agence) — utilisé par les files
 *  prospects et clients. L'agence est optionnelle (0038). */
export function ClientEditModal({ dossier, onClose, onSaved }: ClientEditModalProps) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [structureId, setStructureId] = useState('');
  const [agences, setAgences] = useState<{ value: string; label: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Réinitialise le formulaire à chaque changement de dossier (ajustement
  // pendant le rendu — pattern « You Might Not Need an Effect »).
  const [loadedId, setLoadedId] = useState<string | null>(null);
  if (dossier ? dossier.id !== loadedId : loadedId !== null) {
    setLoadedId(dossier?.id ?? null);
    setFirstName(dossier?.firstName ?? '');
    setLastName(dossier?.lastName ?? '');
    setPhone(dossier?.phone ?? '');
    setEmail(dossier?.email ?? '');
    setStructureId(dossier?.structureId ?? '');
    setError(null);
  }

  useEffect(() => {
    if (!dossier) return;
    let cancelled = false;
    fetchStructures()
      .then(rows => {
        if (cancelled) return;
        setAgences(
          rows
            .filter(s => s.type === 'agence' && s.active)
            .map(s => ({ value: s.id, label: s.name }))
        );
      })
      .catch(() => {
        if (!cancelled) setAgences([]);
      });
    return () => {
      cancelled = true;
    };
  }, [dossier]);

  const save = async (): Promise<void> => {
    if (!dossier) return;
    if (!firstName.trim() || !lastName.trim()) {
      setError('Prénom et nom sont requis.');
      return;
    }
    if (!isValidPhone(phone)) {
      setError('Numéro de téléphone invalide — vérifiez le format indiqué sous le champ.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateClientApi(dossier.id, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone,
        email: email.trim() || null,
        structureId: structureId || null,
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Modification impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={dossier !== null}
      onClose={onClose}
      title="Modifier le dossier"
      description={
        dossier
          ? `${(dossier.firstName ?? '') + ' ' + (dossier.lastName ?? '')}`.trim() || dossier.id
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button isLoading={busy} disabled={busy} onClick={() => void save()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <p
            role="alert"
            className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Prénom" value={firstName} onChange={e => setFirstName(e.target.value)} />
          <Input label="Nom" value={lastName} onChange={e => setLastName(e.target.value)} />
        </div>
        <PhoneInput label="Téléphone" value={phone} onChange={setPhone} />
        <Input
          label="Email (optionnel)"
          type="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="client@mail.sn"
        />
        <Select
          label="Agence de rattachement"
          value={structureId}
          onChange={e => setStructureId(e.target.value)}
          options={[{ value: '', label: '— Non affecté —' }, ...agences]}
          hint="Optionnel — le dossier peut rester sans agence."
        />
      </div>
    </Modal>
  );
}
