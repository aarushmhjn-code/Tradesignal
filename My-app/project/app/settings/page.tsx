'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { AuthGuard } from '@/components/auth-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/components/auth-provider';
import { supabase } from '@/lib/supabase-client';

function SettingsContent() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDeleteAccount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!user?.email || email.trim().toLowerCase() !== user.email.toLowerCase()) {
      setError('Enter the email address for your signed-in account.');
      return;
    }

    setDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Your session expired. Please sign in again.');

      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/delete-account`, {
        method: 'POST',
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Account deletion failed.');
      if (!result.deleted) throw new Error('Account deletion could not be confirmed.');

      await signOut();
      router.replace('/sign-in');
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Account deletion failed. Please try again.');
      setPassword('');
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
      <p className="mt-2 text-muted-foreground">Manage your account and your personal data.</p>

      <section className="mt-8 rounded-2xl border border-destructive/30 bg-card/50 p-5 sm:p-7">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-destructive/10 p-2 text-destructive">
            <Trash2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-semibold">Delete your account</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              This permanently deletes your account, watchlist, alerts, settings, saved estimates, and conversations.
              This cannot be undone.
            </p>
          </div>
        </div>

        <div className="mt-5 flex gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <p>To confirm, enter the email and password for your signed-in account. Deletion happens immediately after verification.</p>
        </div>

        <form onSubmit={handleDeleteAccount} className="mt-5 space-y-4">
          <div>
            <label htmlFor="delete-account-email" className="mb-1.5 block text-sm font-medium">Account email</label>
            <Input
              id="delete-account-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={deleting}
            />
          </div>
          <div>
            <label htmlFor="delete-account-password" className="mb-1.5 block text-sm font-medium">Password</label>
            <Input
              id="delete-account-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={deleting}
            />
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

          <Button type="submit" variant="destructive" disabled={deleting || !email || !password}>
            {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
            {deleting ? 'Deleting account…' : 'Permanently delete account'}
          </Button>
        </form>
      </section>

      <p className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4" />
        Your password is used only to verify your identity and is never stored by this app.
      </p>
    </div>
  );
}

export default function SettingsPage() {
  return <AuthGuard><SettingsContent /></AuthGuard>;
}
