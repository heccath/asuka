import type { Meta, StoryObj } from '@storybook/react';

import { Badge, StatusBadge } from './Badge';

const meta: Meta<typeof Badge> = {
  title: 'Composants/Badge',
  component: Badge,
  tags: ['autodocs'],
  argTypes: { tone: { control: 'select' } },
  args: { children: 'KYC vérifié', tone: 'brand' },
};

export default meta;
type Story = StoryObj<typeof Badge>;

export const Neutral: Story = { args: { tone: 'neutral', children: 'Prospect' } };
export const Success: Story = { args: { tone: 'success', children: 'Validé' } };
export const Warning: Story = { args: { tone: 'warning', children: 'En attente' } };
export const Danger: Story = { args: { tone: 'danger', children: 'Bloqué' } };
export const Info: Story = { args: { tone: 'info', children: 'En cours' } };

export const Status: StoryObj<typeof StatusBadge> = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <StatusBadge tone="success" label="Validé" />
      <StatusBadge tone="warning" label="En attente" />
      <StatusBadge tone="danger" label="Bloqué" />
      <StatusBadge tone="info" label="En cours" />
      <StatusBadge tone="neutral" label="Prospect" />
      <StatusBadge tone="brand" label="KYC vérifié" />
    </div>
  ),
};
