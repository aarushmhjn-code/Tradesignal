'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase, type UserSettings } from '@/lib/supabase-client';
import { TIERS, type Tier } from '@/lib/tiers';
import { useAuth } from '@/components/auth-provider';

function nextResetDate() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return date.toISOString().slice(0, 10);
}

export function useTier() {
  const { user, session } = useAuth();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const ensureSettings = useCallback(async (): Promise<UserSettings | null> => {
    if (!user) {
      setSettings(null);
      return null;
    }

    const { data, error } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (data) {
      const row = data as UserSettings;
      if (row.prompt_reset_date <= new Date().toISOString().slice(0, 10)) {
        const { data: resetRow, error: resetError } = await supabase
          .from('user_settings')
          .update({
            prompt_count: 0,
            prompt_reset_date: nextResetDate(),
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', user.id)
          .select()
          .single();

        if (resetError) throw resetError;
        return resetRow as UserSettings;
      }
      return row;
    }

    const { data: newRow, error: insertError } = await supabase
      .from('user_settings')
      .insert({
        user_id: user.id,
        tier: 'free',
        prompt_count: 0,
        prompt_reset_date: nextResetDate(),
      })
      .select()
      .single();

    if (insertError) {
      throw insertError;
    }

    return newRow as UserSettings;
  }, [user]);

  const fetchSettings = useCallback(async () => {
    if (!user) {
      setSettings(null);
      setLoading(false);
      return;
    }

    try {
      const row = await ensureSettings();
      setSettings(row);
      setSettingsError(null);
    } catch (error) {
      setSettings(null);
      setSettingsError(error instanceof Error ? error.message : 'Could not load plan settings.');
    } finally {
      setLoading(false);
    }
  }, [ensureSettings, user]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings, user]);

  useEffect(() => {
    const handleTierUpdate = () => {
      void fetchSettings();
    };
    window.addEventListener('tier-updated', handleTierUpdate);
    return () => window.removeEventListener('tier-updated', handleTierUpdate);
  }, [fetchSettings]);

  const redirectToStripe = useCallback(async (
    endpoint: '/api/stripe/checkout' | '/api/stripe/portal',
    tier?: Exclude<Tier, 'free'>
  ): Promise<{ success: boolean; error: string | null }> => {
    if (!user || !session) {
      return { success: false, error: 'Please sign in to manage your plan.' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        ...(tier ? { body: JSON.stringify({ tier }) } : {}),
        signal: controller.signal,
      });
      const result = await response.json() as { url?: string; error?: string };
      if (!response.ok) {
        return { success: false, error: result.error || 'Could not open Stripe billing.' };
      }
      if (!result.url) return { success: false, error: 'Stripe did not return a billing URL.' };
      window.location.assign(result.url);
      return { success: true, error: null };
    } catch (error) {
      console.error('Could not open Stripe billing:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Could not open Stripe billing. Please try again.',
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }, [session, user]);

  const startCheckout = useCallback(
    (tier: Exclude<Tier, 'free'>) => redirectToStripe('/api/stripe/checkout', tier),
    [redirectToStripe]
  );
  const openBillingPortal = useCallback(
    () => redirectToStripe('/api/stripe/portal'),
    [redirectToStripe]
  );

  const incrementPromptCount = useCallback(async (): Promise<boolean> => {
    if (!user || !settings) return false;

    const tierConfig = TIERS[settings.tier];
    if (tierConfig.maxPrompts !== null && settings.prompt_count >= tierConfig.maxPrompts) {
      return false;
    }

    const newCount = settings.prompt_count + 1;
    const { error } = await supabase
      .from('user_settings')
      .update({ prompt_count: newCount, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    if (!error) {
      setSettings({ ...settings, prompt_count: newCount });
      return true;
    }
    return false;
  }, [settings, user]);

  return {
    settings,
    settingsError,
    loading,
    tier: settings?.tier ?? 'free',
    tierConfig: TIERS[settings?.tier ?? 'free'],
    hasSubscription: Boolean(settings?.stripe_subscription_id),
    startCheckout,
    openBillingPortal,
    incrementPromptCount,
    refetch: fetchSettings,
  };
}
