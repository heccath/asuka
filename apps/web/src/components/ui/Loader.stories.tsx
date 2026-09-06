import type { Meta, StoryObj } from '@storybook/react';

import { Loader, LoadingPanel, SplashLoader } from './Loader';

const meta: Meta<typeof Loader> = {
  title: 'Composants/Loader',
  component: Loader,
  tags: ['autodocs'],
  argTypes: {
    size: { control: 'select', options: ['sm', 'md', 'lg'] },
    label: { control: 'text' },
  },
  args: { size: 'md' },
};

export default meta;
type Story = StoryObj<typeof Loader>;

export const Inline: Story = {};
export const InlineSmall: Story = { args: { size: 'sm' } };
export const InlineLarge: Story = { args: { size: 'lg' } };
export const InlineLabeled: Story = { args: { label: 'Chargement du portefeuille…' } };

// --- Niveaux panneau et splash ---------------------------------------------

export const Panel: Story = {
  render: () => (
    <div className="w-full max-w-xl">
      <LoadingPanel label="Chargement du dossier client…" hint="Résolution via l'API" />
    </div>
  ),
};
export const PanelCompact: Story = {
  render: () => (
    <div className="w-full max-w-xl">
      <LoadingPanel tall={false} label="Chargement du journal…" />
    </div>
  ),
};
export const Splash: Story = {
  render: () => (
    <div className="-m-4 h-[600px] overflow-hidden rounded-xl border border-slate-200">
      <SplashLoader />
    </div>
  ),
};
