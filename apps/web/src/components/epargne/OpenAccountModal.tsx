// Ouverture d'un compte d'épargne : client (KYC validé), produit, dépôt initial.
'use client';

import { useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  openSavingsAccountApi,
  type ApiSavingsProduct,
  type SavingsChannel,
} from '../../lib/savings';
import { Button, Input, Modal, SearchableSelect } from '../ui';

import { fcfa, type RegisterOption } from './AccountActionModal';

export interface ClientOption {
  id: string;
  label: string;
}

interface Props {
  open: boolean;
  clients: ClientOption[];
  products: ApiSavingsProduct[];
  registers: RegisterOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}

export function OpenAccountModal({ open, clients, products, registers, onClose, onDone }: Props) {
  const [clientId, setClientId] = useState('');
  const [productId, setProductId] = useState('');
  const [deposit, setDeposit] = useState('');
  const [channel, setChannel] = useState<SavingsChannel>('guichet');
  const [registerId, setRegisterId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const product = products.find(p => p.id === productId);
  const amount = Number(deposit) || 0;
  const needsRegister = amount > 0 && channel === 'guichet';
  const invalid =
    !clientId ||
    !productId ||
    (product?.minInitialDeposit ? amount < product.minInitialDeposit : false) ||
    (needsRegister && !registerId);

  async function submit(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await openSavingsAccountApi({
        clientId,
        productId,
        initialDeposit: amount > 0 ? amount : undefined,
        channel: amount > 0 ? channel : undefined,
        registerId: registerId || undefined,
      });
      onDone(`Compte ${res.accountNo} ouvert.`);
      setClientId('');
      setProductId('');
      setDeposit('');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Ouverture impossible : réessayez dans un instant.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ouvrir un compte d’épargne"
      description="Le client doit avoir un dossier KYC validé et ne pas être gelé."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={invalid || busy} isLoading={busy} onClick={() => void submit()}>
            Ouvrir le compte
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
        <SearchableSelect
          label="Client"
          value={clientId}
          placeholder="Choisir un client"
          options={clients.map(c => ({ value: c.id, label: c.label }))}
          onChange={e => setClientId(e.target.value)}
        />
        <SearchableSelect
          label="Produit d’épargne"
          value={productId}
          placeholder={products.length ? 'Choisir un produit' : 'Aucun produit d’épargne actif'}
          options={products.map(p => ({
            value: p.id,
            label: p.annualRate ? `${p.name} (${p.annualRate} % par an)` : p.name,
          }))}
          hint={
            products.length === 0
              ? 'Créez d’abord un produit de type épargne dans Paramétrage.'
              : product?.minBalance
                ? `Solde minimum à conserver : ${fcfa(product.minBalance)}.`
                : undefined
          }
          onChange={e => setProductId(e.target.value)}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Dépôt initial (facultatif)"
            type="number"
            min={0}
            inputMode="numeric"
            prefix="FCFA"
            value={deposit}
            hint={
              product?.minInitialDeposit
                ? `Minimum ${fcfa(product.minInitialDeposit)} pour ce produit.`
                : undefined
            }
            onChange={e => setDeposit(e.target.value)}
          />
          {amount > 0 ? (
            <SearchableSelect
              label="Canal"
              value={channel}
              options={[
                { value: 'guichet', label: 'Guichet (caisse)' },
                { value: 'mobile_money', label: 'Mobile money' },
                { value: 'virement', label: 'Virement' },
              ]}
              onChange={e => setChannel(e.target.value as SavingsChannel)}
            />
          ) : null}
        </div>
        {needsRegister ? (
          <SearchableSelect
            label="Caisse du guichet"
            value={registerId}
            placeholder="Choisir une caisse ouverte"
            options={registers.filter(r => r.open).map(r => ({ value: r.id, label: r.name }))}
            onChange={e => setRegisterId(e.target.value)}
          />
        ) : null}
      </div>
    </Modal>
  );
}
