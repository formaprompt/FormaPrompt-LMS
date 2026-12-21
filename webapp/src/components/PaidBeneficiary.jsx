import { useState } from 'react';
import { supabase } from '../lib/supabaseClient';

const MESSAGES = {
  missing: 'Compte introuvable. Le bénéficiaire doit créer son compte avec cette adresse et confirmer son e-mail.',
  unconfirmed: 'Le bénéficiaire doit encore confirmer son adresse e-mail.',
  ready: 'Compte vérifié. Contrôlez l’adresse avant de confirmer l’attribution de la formation IA générative e-learning.',
  active: 'Accès actif pour ce bénéficiaire, rattaché à cet achat.',
  review: 'Vérification manuelle nécessaire. Aucune attribution effectuée.',
  error: 'État du droit inconnu. Vérifiez à nouveau le dossier avant de poursuivre.',
};

export default function PaidBeneficiary({ transactionId }) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function checkOrAssign(expectedId) {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_assign_iag_beneficiary', {
        p_transaction_id: transactionId,
        p_expected_user_id: expectedId,
      });
      if (error || !Object.hasOwn(MESSAGES, data?.state)) throw new Error();
      setResult(data);
    } catch {
      setResult({ state: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Attribution au bénéficiaire">
      <h3>Accès e-learning du bénéficiaire</h3>
      <p>Cette action ne déclenche ni paiement ni envoi d’e-mail.</p>
      <div role="status" aria-live="polite">
        {result?.email && <strong>{result.email}</strong>}
        {result && <p>{MESSAGES[result.state]}</p>}
      </div>
      {result?.state === 'ready' && result.user_id && (
        <button type="button" className="btn btn-primary" disabled={busy}
          onClick={() => checkOrAssign(result.user_id)}>Confirmer l’attribution</button>
      )}
      {result?.state !== 'active' && (
        <button type="button" className="btn btn-secondary" disabled={busy}
          onClick={() => checkOrAssign(null)}>Vérifier le bénéficiaire</button>
      )}
    </section>
  );
}
