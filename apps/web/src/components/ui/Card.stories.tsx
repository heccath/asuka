import type { Meta, StoryObj } from '@storybook/react';

import { Badge } from './Badge';
import { Button } from './Button';
import { Card } from './Card';
import { StatCard } from './StatCard';

const meta: Meta<typeof Card> = {
  title: 'Composants/Card',
  component: Card,
  tags: ['autodocs'],
  args: {
    title: 'Tableau de bord',
    subtitle: 'Vue consolidée de la journée',
    children: (
      <div className="grid grid-cols-3 gap-4">
        <StatCard
          label="Encaissements"
          value="2 450 000 F"
          delta={{ value: '+12 %', direction: 'up', positive: true }}
        />
        <StatCard
          label="Décaissements"
          value="1 180 000 F"
          delta={{ value: '-3 %', direction: 'down', positive: false }}
        />
        <StatCard label="Crédits actifs" value="214" />
      </div>
    ),
  },
};

export default meta;
type Story = StoryObj<typeof Card>;

export const Default: Story = {};

export const WithoutHeader: Story = {
  args: {
    title: undefined,
    subtitle: undefined,
    children: <p className="text-sm text-slate-600">Contenu simple, sans entête.</p>,
  },
};

export const WithActions: Story = {
  args: {
    title: 'Clients du jour',
    actions: <Button size="sm">Nouveau client</Button>,
    children: (
      <ul className="space-y-2 text-sm text-slate-600">
        <li className="flex justify-between">
          <span>Awa Diallo</span>
          <Badge tone="success">Qualifiée</Badge>
        </li>
        <li className="flex justify-between">
          <span>Mamadou Traoré</span>
          <Badge tone="warning">À relancer</Badge>
        </li>
      </ul>
    ),
    footer: <span className="text-xs">2 dossiers ouverts</span>,
  },
};

export const WithoutPadding: Story = {
  args: {
    padded: false,
    title: 'Caisse 1 — Mouvements',
    children: (
      <div className="divide-y divide-slate-100">
        <div className="flex justify-between px-5 py-3 text-sm">
          <span className="text-slate-600">Dépôt — A. Camara</span>
          <span className="font-medium text-slate-900">+50 000 F</span>
        </div>
        <div className="flex justify-between px-5 py-3 text-sm">
          <span className="text-slate-600">Retrait — F. Koné</span>
          <span className="font-medium text-slate-900">−25 000 F</span>
        </div>
      </div>
    ),
  },
};
