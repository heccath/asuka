import type { Meta, StoryObj } from '@storybook/react';

import { Avatar } from './Avatar';
import { DataTable, type Column } from './DataTable';
import { StatusBadge } from './Badge';

interface Row {
  id: string;
  client: string;
  amount: number;
  status: 'actif' | 'en_retard' | 'cloture';
}

const data: Row[] = [
  { id: '1', client: 'Aïssatou Diallo', amount: 500_000, status: 'actif' },
  { id: '2', client: 'Oumar Sarr', amount: 1_200_000, status: 'en_retard' },
  { id: '3', client: 'Fatou Ba', amount: 750_000, status: 'actif' },
  { id: '4', client: 'Moussa Kane', amount: 300_000, status: 'cloture' },
];

const columns: Column<Row>[] = [
  {
    key: 'client',
    header: 'Client',
    sortable: true,
    render: r => (
      <span className="flex items-center gap-2.5">
        <Avatar name={r.client} size="sm" />
        <span className="font-medium text-slate-800">{r.client}</span>
      </span>
    ),
  },
  {
    key: 'amount',
    header: 'Montant',
    align: 'right',
    sortable: true,
    render: r => <span className="tabular">{r.amount.toLocaleString('fr-FR')} FCFA</span>,
  },
  {
    key: 'status',
    header: 'Statut',
    align: 'center',
    render: r =>
      r.status === 'actif' ? (
        <StatusBadge tone="success" label="Actif" />
      ) : r.status === 'en_retard' ? (
        <StatusBadge tone="danger" label="En retard" />
      ) : (
        <StatusBadge tone="neutral" label="Clôturé" />
      ),
  },
];

const meta: Meta<typeof DataTable<Row>> = {
  title: 'Composants/DataTable',
  component: DataTable<Row>,
  tags: ['autodocs'],
};

export default meta;
type Story = StoryObj<typeof DataTable<Row>>;

export const Default: Story = {
  args: { columns, data, rowKey: r => r.id },
};
export const Loading: Story = {
  args: { columns, data: [], rowKey: r => r.id, loading: true },
};
export const Empty: Story = {
  args: {
    columns,
    data: [],
    rowKey: r => r.id,
    emptyMessage: 'Aucun crédit à afficher pour cette agence.',
  },
};
