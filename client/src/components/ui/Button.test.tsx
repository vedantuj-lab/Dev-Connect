import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';

describe('Button component', () => {
  it('renders children, applies octagonal cut classes, and invokes click handler when enabled', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Create Profile</Button>);
    const btn = screen.getByRole('button', { name: 'Create Profile' });
    expect(btn.className).toContain('btn-cut');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('applies btn-cut-border for secondary variant, light white/black fill for light variant, and btn-cut-sm for sm size', () => {
    render(
      <div>
        <Button variant="secondary" size="sm">
          Explore
        </Button>
        <Button variant="light" size="sm">
          Join
        </Button>
      </div>,
    );
    const exploreBtn = screen.getByRole('button', { name: 'Explore' });
    expect(exploreBtn.className).toContain('btn-cut-border');
    expect(exploreBtn.className).toContain('btn-cut-sm');

    const joinBtn = screen.getByRole('button', { name: 'Join' });
    expect(joinBtn.className).toContain('btn-cut');
    expect(joinBtn.className).toContain('bg-[#FFFFFF]');
    expect(joinBtn.className).toContain('text-[#000000]');
  });

  it('disables button while loading', () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Saving
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Saving' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });
});
