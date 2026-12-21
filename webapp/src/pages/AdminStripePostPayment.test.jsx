import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminStripePostPayment from './AdminStripePostPayment';

const { rpc, invoke, tables } = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoke: vi.fn(),
  tables: {
    stripe_payment_transactions: [{ id: 'tx-1', status: 'paid', amount_total: 18700, amount_refunded: 0, currency: 'eur', course_id: 'formation-ia-act', created_at: '2026-08-22T10:00:00Z', stripe_payment_intent_id: 'pi_test_1' }],
    stripe_refunds: [],
    stripe_disputes: [],
    stripe_reconciliation_cases: [{ id: 'case-1', case_type: 'duplicate_payment', status: 'pending', severity: 'critical', summary: 'Un second paiement a été détecté.', occurrence_count: 1, detected_at: '2026-08-22T10:00:00Z' }],
    audit_log: [],
  },
}));

function builder(table) {
  return {
    select() { return this; },
    eq() { return this; },
    ilike() { return this; },
    order() { return this; },
    limit() { return Promise.resolve({ data: tables[table] || [], error: null }); },
    maybeSingle() {
      return Promise.resolve({ data: table === 'profiles' ? { role: 'admin' } : null, error: null });
    },
  };
}

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'admin-1' } } }) },
    from: vi.fn((table) => builder(table)),
    rpc,
    functions: { invoke },
  },
}));

describe('AdminStripePostPayment', () => {
  afterEach(() => {
    cleanup();
    rpc.mockReset();
    invoke.mockReset();
  });

  it('affiche les registres sans proposer de remboursement Stripe', async () => {
    render(<MemoryRouter><AdminStripePostPayment /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: /stripe après paiement/i })).toBeVisible();
    expect(await screen.findByText('pi_test_1')).toBeVisible();
    expect(screen.getByText(/aucun remboursement ni changement stripe/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /rembourser/i })).not.toBeInTheDocument();
  });

  it('exige une décision motivée pour examiner un doublon', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    render(<MemoryRouter><AdminStripePostPayment /></MemoryRouter>);
    await screen.findByRole('heading', { name: /stripe après paiement/i });
    await userEvent.click(screen.getByRole('button', { name: /réconciliation/i }));
    await userEvent.click(await screen.findByRole('button', { name: /traiter ce cas/i }));
    expect(screen.getByRole('dialog')).toBeVisible();
    await userEvent.type(screen.getByRole('textbox', { name: /motif administratif/i }), 'Doublon contrôlé avec les références Stripe.');
    await userEvent.click(screen.getByRole('button', { name: /enregistrer/i }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('admin_update_stripe_reconciliation_case', {
      p_case_id: 'case-1',
      p_status: 'reviewed',
      p_reason: 'Doublon contrôlé avec les références Stripe.',
    }));
  });
});

describe('Attribution du paiement e-learning', () => {
  const ordinary = tables.stripe_payment_transactions;
  const transaction = {
    ...ordinary[0], payment_type: 'course', purchase_id: 'order-fixture',
    course_id: 'formation-ia-generative-elearning', activation_policy: 'deferred_beneficiary_assignment',
  };
  const display = async (overrides = {}) => {
    tables.stripe_payment_transactions = [{ ...transaction, ...overrides }];
    render(<MemoryRouter><AdminStripePostPayment /></MemoryRouter>);
    await screen.findByText('pi_test_1');
  };
  afterEach(() => {
    cleanup();
    tables.stripe_payment_transactions = ordinary;
    rpc.mockReset();
    invoke.mockReset();
  });

  it.each([{ course_id: 'formation-ia' }, { activation_policy: 'immediate_after_payment' },
    { purchase_id: null }, { status: 'failed' }, { amount_refunded: 100 }])('écarte %o', async (changes) => {
    await display(changes);
    expect(screen.queryByText('Vérifier le bénéficiaire')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(['missing', 'unconfirmed', 'review', 'active'])('ne propose pas de confirmer si %s', async (state) => {
    rpc.mockResolvedValue({ data: { state, email: 'learner@example.test' } });
    await display();
    await userEvent.click(screen.getByText('Vérifier le bénéficiaire'));
    expect(await screen.findByText('learner@example.test')).toBeVisible();
    expect(screen.queryByText('Confirmer l’attribution')).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('impose la vérification et la confirmation du même compte, sans e-mail ni paiement', async () => {
    const email = 'learner@example.test';
    rpc.mockResolvedValueOnce({ data: { state: 'ready', email, user_id: 'learner' } })
      .mockResolvedValueOnce({ data: { state: 'active', email } });
    await display();
    expect(rpc).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('Vérifier le bénéficiaire'));
    expect(await screen.findByText(email)).toBeVisible();
    expect(rpc).toHaveBeenNthCalledWith(1, 'admin_assign_iag_beneficiary', {
      p_transaction_id: transaction.id, p_expected_user_id: null,
    });
    await userEvent.click(screen.getByText('Confirmer l’attribution'));
    expect(rpc).toHaveBeenNthCalledWith(2, 'admin_assign_iag_beneficiary', {
      p_transaction_id: transaction.id, p_expected_user_id: 'learner',
    });
    expect(await screen.findByText(/Accès actif pour ce bénéficiaire/)).toBeVisible();
    expect(screen.queryByText('Confirmer l’attribution')).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('demande une nouvelle vérification si la confirmation échoue', async () => {
    rpc.mockResolvedValueOnce({ data: { state: 'ready', user_id: 'learner' } })
      .mockRejectedValueOnce(new Error('offline'));
    await display();
    await userEvent.click(screen.getByText('Vérifier le bénéficiaire'));
    await userEvent.click(await screen.findByText('Confirmer l’attribution'));
    expect(await screen.findByText(/État du droit inconnu/)).toBeVisible();
    expect(screen.queryByText('Confirmer l’attribution')).toBeNull();
  });
});
