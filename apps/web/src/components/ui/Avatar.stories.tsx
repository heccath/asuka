import type { Meta, StoryObj } from '@storybook/react';

import { Avatar } from './Avatar';

const meta: Meta<typeof Avatar> = {
  title: 'Composants/Avatar',
  component: Avatar,
  tags: ['autodocs'],
  argTypes: { size: { control: 'select', options: ['sm', 'md', 'lg'] } },
  args: { name: 'Mamadou Ndiaye', size: 'md' },
};

export default meta;
type Story = StoryObj<typeof Avatar>;

export const Small: Story = { args: { size: 'sm' } };
export const Medium: Story = {};
export const Large: Story = { args: { size: 'lg' } };
export const Group: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Avatar name="Aïssatou Diallo" />
      <Avatar name="Oumar Sarr" />
      <Avatar name="Fatou Ba" />
      <Avatar name="Moussa Kane" />
    </div>
  ),
};
