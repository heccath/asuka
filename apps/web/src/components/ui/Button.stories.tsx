import type { Meta, StoryObj } from '@storybook/react';

import { Button } from './Button';

const meta: Meta<typeof Button> = {
  title: 'Composants/Button',
  component: Button,
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: ['primary', 'secondary', 'ghost', 'danger'],
    },
    size: { control: 'select', options: ['sm', 'md', 'lg'] },
    isLoading: { control: 'boolean' },
    disabled: { control: 'boolean' },
  },
  args: { children: 'Valider le KYC', variant: 'primary', size: 'md' },
};

export default meta;
type Story = StoryObj<typeof Button>;

export const Primary: Story = {};
export const Secondary: Story = { args: { variant: 'secondary', children: 'Exporter le rapport' } };
export const Ghost: Story = { args: { variant: 'ghost', children: 'Annuler' } };
export const Danger: Story = { args: { variant: 'danger', children: 'Bloquer le compte' } };
export const Small: Story = { args: { size: 'sm', children: 'Nouveau crédit' } };
export const Large: Story = { args: { size: 'lg', children: 'Enregistrer le prospect' } };
export const Loading: Story = { args: { isLoading: true, children: 'Envoi…' } };
export const Disabled: Story = { args: { disabled: true, children: 'Action indisponible' } };
