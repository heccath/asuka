import type { Meta, StoryObj } from '@storybook/react';

import { StatCard } from './StatCard';

const meta: Meta<typeof StatCard> = {
  title: 'Composants/StatCard',
  component: StatCard,
  tags: ['autodocs'],
  argTypes: { tone: { control: 'select' } },
  args: {
    label: 'Portefeuille en cours',
    value: '3 650 000 FCFA',
    delta: { value: '4,2 %', direction: 'up', positive: true },
    hint: 'vs mois dernier',
  },
};

export default meta;
type Story = StoryObj<typeof StatCard>;

export const Brand: Story = { args: { tone: 'brand' } };
export const Success: Story = { args: { tone: 'success', label: 'Épargne collectée' } };
export const Danger: Story = {
  args: {
    tone: 'danger',
    label: 'Impayés > 30 j',
    delta: { value: '2 dossiers', direction: 'up', positive: false },
  },
};
export const Neutral: Story = {
  args: { tone: 'neutral', label: 'Taux de remboursement', value: '96,4 %' },
};
