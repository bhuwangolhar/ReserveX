import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, renderApp } from '@/test/render';

describe('RegisterPage', () => {
  it('leaves out an empty phone and shows "email taken" on the email field', async () => {
    const { fetchMock } = renderApp('/register', (url) =>
      url.endsWith('/auth/register')
        ? apiError(409, 'EMAIL_TAKEN', 'That email is already registered')
        : apiError(401, 'UNAUTHORIZED'),
    );
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'Asha Rao' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ASHA@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('That email is already registered')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/auth/register'))?.[1].body;
    expect(typeof sent === 'string' ? JSON.parse(sent) : null).toEqual({
      fullName: 'Asha Rao',
      email: 'asha@example.com',
      password: 'long-enough-1',
    });
  });
});
