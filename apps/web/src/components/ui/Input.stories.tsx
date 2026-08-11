import type { Meta, StoryObj } from '@storybook/react';

import { Input } from './Input';

const meta: Meta<typeof Input> = {
  title: 'Composants/Input',
  component: Input,
  tags: ['autodocs'],
  argTypes: {
    error: { control: 'text' },
    hint: { control: 'text' },
  },
  args: { label: 'Nom complet', placeholder: 'ex. Awa Diop' },
};

export default meta;
type Story = StoryObj<typeof Input>;

export const Default: Story = {};
export const WithError: Story = {
  args: { label: 'Téléphone', error: 'Le numéro est requis pour la qualification.' },
};
export const CurrencyPrefix: Story = {
  args: { label: 'Montant demandé', prefix: 'FCFA', placeholder: '250 000', type: 'number' },
};
export const WithHint: Story = {
  args: { label: 'Email', hint: 'Lien d’activation envoyé à cette adresse.', type: 'email' },
};
