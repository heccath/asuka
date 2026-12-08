// Fenêtre d'action sur un compte d'épargne : dépôt, retrait, transfert,
// blocage, déblocage, clôture. Chaque action appelle l'API réelle ; les
// erreurs du serveur (solde minimum, caisse fermée, gel…) sont affichées
// telles quelles, avec ce qu'il faut faire.
'use client';

import { useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  blockSavingsApi,
  closeSavingsApi,
  depositSavingsApi,
  transferSavingsApi,
  unblockSavingsApi,
  withdrawSavingsApi,
  type ApiSavingsAccount,
  type SavingsChannel,
} from '../../lib/savings';
import { Button, Input, Modal, SearchableSelect } from '../ui';

export type ActionKind = 'depot' | 'retrait' | 'transfert' | 'blocage' | 'deblocage' | 'cloture';

export interface RegisterOption {
  id: string;
  name: string;
  open: boolean;
}

export const fcfa = (n: number): string => `${n.toLocaleString('fr-FR')} FCFA`;

const TITLES: Record<ActionKind, string> = {
  depot: 'Dépôt',
  retrait: 'Retrait',
  transfert: 'Transfert vers un autre compte',
  blocage: 'Bloquer un montant',
  deblocage: 'Débloquer un montant',
  cloture: 'Clôturer le compte',
};

const CHANNELS = [
  { value: 'guichet', label: 'Guichet (caisse)' },
  { value: 'mobile_money', label: 'Mobile money' },
  { value: 'virement', label: 'Virement' },
];

interface Props {
  kind: ActionKind | null;
  account: ApiSavingsAccount | null;
  accounts: ApiSavingsAccount[];
  registers: RegisterOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}

export function AccountActionModal({ kind, account, accounts, registers, onClose, onDone }: Props) {
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('0');
  const [channel, setChannel] = useState<SavingsChannel>('guichet');
  const [registerId, setRegisterId] = useState('');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!kind || !account) return null;

  const balance = Number(account.balance);
  const blocked = Number(account.blockedAmount);
  const available = balance - blocked;
  const needsRegister = channel === 'guichet' && (kind === 'depot' || kind === 'retrait');
  const openRegisters = registers.filter(r => r.open);
  const value = Number(amount);

  const describe: Record<ActionKind, string> = {
    depot: `Solde actuel : ${fcfa(balance)}.`,
    retrait: `Disponible : ${fcfa(available)} (montant bloqué déduit).`,
    transfert: `Disponible : ${fcfa(available)}. La commission s'ajoute au montant débité.`,
    blocage: `Solde ${fcfa(balance)}, déjà bloqué ${fcfa(blocked)}.`,
    deblocage: `Montant actuellement bloqué : ${fcfa(blocked)}.`,
    cloture:
      balance > 0
        ? `Le solde de ${fcfa(balance)} doit être reversé au client pour clôturer.`
        : 'Le solde est nul : le compte peut être clôturé.',
  };

  const needsAmount = kind !== 'cloture';
  const needsReason = kind === 'blocage' || kind === 'deblocage' || kind === 'cloture';
  const payoutNeeded = kind === 'cloture' && balance > 0;
  const registerMissing = (needsRegister || (payoutNeeded && channel === 'guichet')) && !registerId;
  const invalid =
    (needsAmount && !(value > 0)) ||
    (needsReason && reason.trim().length < 3) ||
    (kind === 'transfert' && !target) ||
    registerMissing;

  async function submit(): Promise<void> {
    if (!account) return;
    setBusy(true);
    setError(null);
    try {
      const reg = registerId || undefined;
      if (kind === 'depot') {
        const res = await depositSavingsApi(account.id, value, channel, reg);
        onDone(
          res.status === 'execute'
            ? `Dépôt de ${fcfa(value)} enregistré${res.receiptNo ? ` (reçu ${res.receiptNo})` : ''}.`
            : 'Dépôt au-delà du plafond de la caisse : en attente de la validation d’un superviseur (Caisse).'
        );
      } else if (kind === 'retrait') {
        const res = await withdrawSavingsApi(account.id, value, channel, reg);
        onDone(
          res.status === 'en_attente_double_validation'
            ? 'Retrait au-delà du plafond de la caisse : en attente de la validation d’un superviseur (Caisse). Le solde n’a pas bougé.'
            : `Retrait de ${fcfa(value)} enregistré.`
        );
      } else if (kind === 'transfert') {
        await transferSavingsApi({
          fromAccountId: account.id,
          toAccountId: target,
          amount: value,
          fee: Number(fee) || 0,
        });
        onDone(`Transfert de ${fcfa(value)} exécuté.`);
      } else if (kind === 'blocage') {
        await blockSavingsApi(account.id, value, reason.trim());
        onDone(`${fcfa(value)} bloqués.`);
      } else if (kind === 'deblocage') {
        await unblockSavingsApi(account.id, value, reason.trim());
        onDone(`${fcfa(value)} débloqués.`);
      } else {
        const res = await closeSavingsApi(
          account.id,
          reason.trim(),
          payoutNeeded ? { channel, registerId: reg } : undefined
        );
        onDone(
          res.paidOut > 0
            ? `Compte clôturé, ${fcfa(res.paidOut)} reversés au client.`
            : 'Compte clôturé.'
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Action impossible : vérifiez la connexion et réessayez.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${TITLES[kind]} — ${account.clientName}`}
      description={`${account.accountNo}. ${describe[kind]}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={invalid || busy} isLoading={busy} onClick={() => void submit()}>
            Confirmer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {needsAmount ? (
            <Input
              label="Montant"
              type="number"
              min={0}
              inputMode="numeric"
              prefix="FCFA"
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
          ) : null}
          {kind === 'transfert' ? (
            <Input
              label="Commission"
              type="number"
              min={0}
              inputMode="numeric"
              prefix="FCFA"
              value={fee}
              onChange={e => setFee(e.target.value)}
            />
          ) : null}
          {kind === 'depot' || kind === 'retrait' || payoutNeeded ? (
            <SearchableSelect
              label={kind === 'cloture' ? 'Reversement du solde' : 'Canal'}
              value={channel}
              options={CHANNELS}
              onChange={e => setChannel(e.target.value as SavingsChannel)}
            />
          ) : null}
          {(needsRegister || (payoutNeeded && channel === 'guichet')) && (
            <SearchableSelect
              label="Caisse du guichet"
              value={registerId}
              placeholder="Choisir une caisse ouverte"
              options={openRegisters.map(r => ({ value: r.id, label: r.name }))}
              hint={
                openRegisters.length === 0
                  ? 'Aucune caisse ouverte : ouvrez la journée dans Caisse.'
                  : undefined
              }
              onChange={e => setRegisterId(e.target.value)}
            />
          )}
          {kind === 'transfert' ? (
            <SearchableSelect
              label="Compte bénéficiaire"
              value={target}
              placeholder="Choisir un compte"
              options={accounts
                .filter(a => a.id !== account.id && a.status === 'actif')
                .map(a => ({ value: a.id, label: `${a.clientName} — ${a.accountNo}` }))}
              onChange={e => setTarget(e.target.value)}
            />
          ) : null}
        </div>
        {needsReason ? (
          <Input
            label="Motif"
            value={reason}
            hint="3 caractères minimum ; conservé dans l’historique du compte."
            onChange={e => setReason(e.target.value)}
          />
        ) : null}
      </div>
    </Modal>
  );
}
