CREATE POLICY "update_own_price_alerts" ON public.price_alerts
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
