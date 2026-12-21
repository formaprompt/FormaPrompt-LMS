BEGIN;

-- Sans confirmation, seule la situation du dossier est renvoyée.
-- L'identifiant attendu protège contre un changement de compte entre les deux clics.
CREATE FUNCTION public.admin_assign_iag_beneficiary(
  p_transaction_id uuid, p_expected_user_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  dossier record;
  learner record;
  existing public.course_access%ROWTYPE;
  result jsonb;
BEGIN
  IF private.is_strict_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Administrateur requis' USING ERRCODE = '42501';
  END IF;

  -- Même verrou que le traitement local des événements financiers.
  SELECT t.purchase_id, t.user_id, t.course_id, lower(btrim(i.beneficiary_email)) AS email
  INTO dossier
  FROM public.stripe_payment_transactions t
  JOIN public.purchases p ON p.id = t.purchase_id AND p.user_id = t.user_id
    AND p.course_id = t.course_id AND p.payment_status = 'paid'
    AND p.stripe_checkout_session_id = t.stripe_checkout_session_id
    AND p.stripe_payment_intent_id = t.stripe_payment_intent_id
    AND p.amount_total = t.amount_total AND p.currency = t.currency
  JOIN public.commercial_checkout_intents i ON i.id = t.checkout_intent_id
    AND i.user_id = t.user_id AND i.course_id = t.course_id
    AND i.stripe_checkout_session_id = t.stripe_checkout_session_id
    AND i.status = 'paid' AND i.sales_context = 'beneficiary'
    AND i.offer_classification = 'B2B' AND i.final_amount_cents = t.amount_total
    AND i.access_activation_policy = t.activation_policy
  JOIN public.stripe_webhook_events e ON e.event_id = p.stripe_event_id
    AND e.processing_result = 'processed' AND e.livemode IS TRUE
  WHERE t.id = p_transaction_id AND t.status = 'paid' AND t.payment_type = 'course'
    AND t.course_id = 'formation-ia-generative-elearning'
    AND t.activation_policy = 'deferred_beneficiary_assignment'
    AND t.amount_total > 0 AND t.currency = 'eur' AND t.amount_refunded = 0
    AND nullif(btrim(i.beneficiary_email), '') IS NOT NULL
    AND EXISTS (SELECT FROM public.commercial_consents c
      WHERE c.checkout_intent_id = i.id AND c.user_id = t.user_id AND c.course_id = t.course_id
        AND c.consent_type = 'cgv_acceptance' AND c.granted
        AND c.legal_document_version_id = i.cgv_document_version_id)
    AND NOT EXISTS (SELECT FROM public.stripe_payment_transactions other
      WHERE other.purchase_id = t.purchase_id AND other.id <> t.id)
    AND NOT EXISTS (SELECT FROM public.stripe_reconciliation_cases c
      WHERE (c.transaction_id = t.id OR c.purchase_id = p.id) AND c.status <> 'resolved')
    AND NOT EXISTS (SELECT FROM public.stripe_refunds r WHERE r.transaction_id = t.id
      OR r.stripe_payment_intent_id = t.stripe_payment_intent_id OR r.stripe_charge_id = t.stripe_charge_id)
    AND NOT EXISTS (SELECT FROM public.stripe_disputes d WHERE d.transaction_id = t.id
      OR d.stripe_payment_intent_id = t.stripe_payment_intent_id OR d.stripe_charge_id = t.stripe_charge_id)
  FOR UPDATE OF t, p, i;

  IF NOT FOUND THEN RETURN '{"state":"review"}'; END IF;
  result := jsonb_build_object('email', dossier.email);
  BEGIN
    SELECT u.id, u.email_confirmed_at, u.deleted_at, u.banned_until,
           u.is_anonymous, u.email_change
    INTO STRICT learner
    FROM auth.users u
    WHERE lower(btrim(u.email)) = dossier.email
    FOR SHARE OF u;
  EXCEPTION
    WHEN no_data_found THEN RETURN result || '{"state":"missing"}'::jsonb;
    WHEN too_many_rows THEN RETURN result || '{"state":"review"}'::jsonb;
  END;
  PERFORM 1 FROM public.profiles pr WHERE pr.id = learner.id AND pr.role = 'user'
    AND lower(btrim(pr.email)) = dossier.email FOR SHARE;
  IF NOT FOUND OR learner.id = dossier.user_id
    OR learner.deleted_at IS NOT NULL OR learner.banned_until > now()
    OR learner.is_anonymous IS TRUE OR nullif(learner.email_change, '') IS NOT NULL
    OR (p_expected_user_id IS NOT NULL AND p_expected_user_id <> learner.id)
  THEN RETURN result || '{"state":"review"}'::jsonb; END IF;
  IF learner.email_confirmed_at IS NULL THEN
    RETURN result || '{"state":"unconfirmed"}'::jsonb;
  END IF;

  SELECT * INTO existing FROM public.course_access
  WHERE purchase_id = dossier.purchase_id OR (user_id = learner.id AND course_id = dossier.course_id)
  ORDER BY (purchase_id IS NOT DISTINCT FROM dossier.purchase_id) DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    IF existing.purchase_id = dossier.purchase_id AND existing.user_id = learner.id
      AND existing.course_id = dossier.course_id AND existing.access_source = 'stripe'
      AND existing.status = 'active' AND (existing.expires_at IS NULL OR existing.expires_at > now())
    THEN RETURN result || '{"state":"active"}'::jsonb; END IF;
    RETURN result || '{"state":"review"}'::jsonb;
  END IF;

  IF p_expected_user_id IS NULL THEN
    RETURN result || jsonb_build_object('state','ready','user_id',learner.id);
  END IF;
  -- Le déclencheur d'audit courant journalise l'acteur, le compte et l'achat.
  PERFORM set_config('formaprompt.audit_reason', 'Attribution au bénéficiaire du paiement ' || p_transaction_id, true);
  INSERT INTO public.course_access (user_id, course_id, status, access_source, purchase_id)
  VALUES (learner.id, dossier.course_id, 'active', 'stripe', dossier.purchase_id)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN result || '{"state":"review"}'::jsonb; END IF;
  RETURN result || '{"state":"active"}'::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_iag_beneficiary(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_assign_iag_beneficiary(uuid,uuid) TO authenticated;

-- Remboursement total, litige perdu ou ouvert : le droit Stripe du bénéficiaire
-- est identifié par l'achat unique et le cours, même si le payeur est différent.
-- Aucun appel Stripe, aucun rejeu, aucun changement des données existantes.
DO $migration$
DECLARE
  src text := pg_get_functiondef('public.process_stripe_post_payment_event(jsonb)'::regprocedure);
  anchor text := 'AND user_id IS NOT DISTINCT FROM v_transaction.user_id';
BEGIN
  IF (length(src) - length(replace(src, anchor, ''))) <> 3 * length(anchor) THEN
    RAISE EXCEPTION 'Version inattendue du traitement financier local';
  END IF;
  EXECUTE replace(src, anchor, $new$AND (user_id IS NOT DISTINCT FROM v_transaction.user_id
          OR (v_transaction.activation_policy = 'deferred_beneficiary_assignment'
            AND v_transaction.course_id = 'formation-ia-generative-elearning'
            AND v_transaction.payment_type = 'course'
            AND access_source = 'stripe'))$new$);
END;
$migration$;

COMMIT;
