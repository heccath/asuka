import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';

import { Button } from './Button';
import { Input } from './Input';
import { Modal } from './Modal';
import { Select } from './Select';

const meta: Meta<typeof Modal> = {
  title: 'Composants/Modal',
  component: Modal,
  tags: ['autodocs'],
  args: {
    open: true,
    title: 'Nouveau crédit',
    description: 'Le dossier passera par l’évaluation, puis le comité (double validation + OTP).',
    children: (
      <div className="space-y-4">
        <Input label="Client" placeholder="Rechercher un client…" />
        <div className="grid grid-cols-2 gap-4">
          <Input label="Montant" prefix="FCFA" placeholder="250 000" />
          <Input label="Durée (mois)" type="number" defaultValue={12} />
        </div>
      </div>
    ),
    footer: (
      <>
        <Button variant="secondary">Annuler</Button>
        <Button>Créer la demande</Button>
      </>
    ),
  },
};

export default meta;
type Story = StoryObj<typeof Modal>;

export const Default: Story = {};

export const Small: Story = { args: { size: 'sm', title: 'Confirmer la clôture ?' } };

export const Large: Story = { args: { size: 'lg', title: 'Évaluation du dossier' } };

export const Interactive: Story = {
  render: function Interactive(args) {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(o => !o)}>{open ? 'Fermer' : 'Ouvrir le dialogue'}</Button>
        <Modal {...args} open={open} onClose={() => setOpen(false)} />
      </>
    );
  },
};

export const WithSelect: Story = {
  args: {
    children: (
      <div className="space-y-4">
        <Input label="Client" placeholder="Rechercher un client…" />
        <Select
          label="Produit"
          options={[
            { value: 'commerce', label: 'Crédit commerce' },
            { value: 'groupe', label: 'Crédit groupe' },
          ]}
        />
      </div>
    ),
  },
};
