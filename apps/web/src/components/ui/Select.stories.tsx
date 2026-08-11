import type { Meta, StoryObj } from '@storybook/react';

import { Select } from './Select';

const meta: Meta<typeof Select> = {
  title: 'Composants/Select',
  component: Select,
  tags: ['autodocs'],
  args: {
    label: 'Produit envisagé',
    options: [
      { value: 'commerce', label: 'Crédit commerce' },
      { value: 'groupe', label: 'Crédit groupe' },
      { value: 'micro', label: 'Micro-entreprise' },
      { value: 'epargne', label: 'Épargne' },
    ],
  },
};

export default meta;
type Story = StoryObj<typeof Select>;

export const Default: Story = {};
export const WithPlaceholder: Story = { args: { placeholder: 'Choisir un produit…' } };
export const WithError: Story = {
  args: { label: 'Agence', error: 'L’agence de rattachement est obligatoire.' },
};
