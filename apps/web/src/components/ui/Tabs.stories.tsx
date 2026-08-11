import type { Meta, StoryObj } from '@storybook/react';

import { Tabs } from './Tabs';

const meta: Meta<typeof Tabs> = {
  title: 'Composants/Tabs',
  component: Tabs,
  tags: ['autodocs'],
  args: {
    ariaLabel: 'Détails du dossier',
    tabs: [
      {
        id: 'info',
        label: 'Informations',
        content: <p className="text-sm text-slate-600">Fiche client et coordonnées.</p>,
      },
      {
        id: 'hist',
        label: 'Historique',
        badge: 12,
        content: (
          <p className="text-sm text-slate-600">
            Opérations et relances — tout est tracé dans l’audit.
          </p>
        ),
      },
      {
        id: 'docs',
        label: 'Documents',
        badge: 3,
        content: <p className="text-sm text-slate-600">Pièces KYC conservées 5 ans.</p>,
      },
    ],
  },
};

export default meta;
type Story = StoryObj<typeof Tabs>;

export const Default: Story = {};
export const ActiveFirst: Story = { args: { activeId: 'docs' } };
