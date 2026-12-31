import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QrCode } from './QrCode';

describe('QrCode', () => {
  it('draws the token as an image', async () => {
    render(<QrCode value="ticket-token" label="QR code for seat A1" />);

    const image = await screen.findByRole('img', { name: 'QR code for seat A1' });
    expect(image.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
  });

  it('points to the typed code when it cannot be drawn', async () => {
    // Longer than any QR code holds.
    render(<QrCode value={'x'.repeat(8_000)} label="QR code for seat A1" />);

    expect((await screen.findByRole('alert')).textContent).toContain('Use the code below');
  });
});
