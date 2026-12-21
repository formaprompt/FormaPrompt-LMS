import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Register from './Register';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('../contexts/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../lib/supabaseClient', () => ({ supabase: { functions: { invoke } } }));

it('permet au bénéficiaire de créer son compte sans passer par le paiement', async () => {
  invoke.mockResolvedValue({ data: { success: true }, error: null });
  render(<MemoryRouter initialEntries={['/register']}><Register /></MemoryRouter>);
  const user = userEvent.setup();
  const email = 'learner@example.test';
  const password = crypto.randomUUID();
  await user.type(screen.getByLabelText('Adresse e-mail'), email);
  await user.type(screen.getByLabelText('Mot de passe'), password);
  await user.type(screen.getByLabelText('Confirmer le mot de passe'), password);
  await user.click(screen.getByRole('button', { name: /inscrire/i }));
  expect(await screen.findByText(/confirmer votre compte/)).toBeVisible();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith('secure-password-auth', {
    body: { action: 'signup', email, password, redirect_path: '/dashboard' },
  });
});
