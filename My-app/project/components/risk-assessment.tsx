'use client';

import { useState } from 'react';
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type RiskProfile = 'Conservative Income' | 'Balanced Growth' | 'Dynamic Speculative';
type AgeRange = '18-30' | '31-50' | '51+';
type Goal = 'Long-term wealth building' | 'Learning short-term trading' | 'Generating dividend income';
type SwingComfort = 'Anxious when it drops' | 'Totally comfortable with fluctuations';

type Answers = {
  age: AgeRange | null;
  goal: Goal | null;
  comfort: SwingComfort | null;
};

const QUESTIONS: {
  key: keyof Answers;
  title: string;
  description: string;
  options: NonNullable<Answers[keyof Answers]>[];
}[] = [
  {
    key: 'age',
    title: 'What is your age range?',
    description: 'This helps tailor the learning examples, not determine what you should invest in.',
    options: ['18-30', '31-50', '51+'],
  },
  {
    key: 'goal',
    title: 'What would you most like to learn about?',
    description: 'Choose the goal that best matches what brought you here.',
    options: ['Long-term wealth building', 'Learning short-term trading', 'Generating dividend income'],
  },
  {
    key: 'comfort',
    title: 'How do you feel when prices swing?',
    description: 'There is no wrong answer. Markets can rise or fall.',
    options: ['Anxious when it drops', 'Totally comfortable with fluctuations'],
  },
];

const STARTER_WATCHLISTS: Record<RiskProfile, string[]> = {
  'Conservative Income': ['KO', 'JNJ', 'PG'],
  'Balanced Growth': ['AAPL', 'MSFT', 'AMZN'],
  'Dynamic Speculative': ['NVDA', 'TSLA', 'BTC-USD'],
};

function getProfile(answers: Answers): RiskProfile {
  if (
    answers.comfort === 'Anxious when it drops' ||
    (answers.age === '51+' && answers.goal === 'Generating dividend income')
  ) {
    return 'Conservative Income';
  }
  if (
    answers.age === '18-30' &&
    answers.goal === 'Learning short-term trading' &&
    answers.comfort === 'Totally comfortable with fluctuations'
  ) {
    return 'Dynamic Speculative';
  }
  return 'Balanced Growth';
}

const PROFILE_DESCRIPTIONS: Record<RiskProfile, string> = {
  'Conservative Income': 'Explore income-focused companies and learn how price changes can affect an investment.',
  'Balanced Growth': 'Explore established companies while learning about diversification and long-term growth.',
  'Dynamic Speculative': 'Explore higher-volatility examples and learn how quickly speculative assets can move.',
};

export function RiskAssessment({
  open,
  onComplete,
  onDismiss,
}: {
  open: boolean;
  onComplete: (profile: RiskProfile, starterSymbols: string[]) => Promise<void>;
  onDismiss: () => void;
}) {
  const [answers, setAnswers] = useState<Answers>({ age: null, goal: null, comfort: null });
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profile = getProfile(answers);
  const question = QUESTIONS[step];
  const selected = question ? answers[question.key] : null;

  const choose = (value: NonNullable<Answers[keyof Answers]>) => {
    setAnswers((current) => ({ ...current, [question.key]: value }));
    setError(null);
  };

  const finish = async () => {
    setSaving(true);
    setError(null);
    try {
      await onComplete(profile, STARTER_WATCHLISTS[profile]);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your starter watchlist.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !saving) onDismiss(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-border/50 bg-card/95 sm:max-w-lg">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <DialogTitle>{step < QUESTIONS.length ? 'A quick investing check-in' : 'Your learning profile'}</DialogTitle>
          <DialogDescription>
            {step < QUESTIONS.length
              ? `Question ${step + 1} of ${QUESTIONS.length}. This is for educational personalization only.`
              : 'We will add a few example assets to your watchlist so you can explore the app.'}
          </DialogDescription>
        </DialogHeader>

        {question ? (
          <section className="mt-3 space-y-4">
            <div>
              <h3 className="font-semibold">{question.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{question.description}</p>
            </div>
            <div className="grid gap-2">
              {question.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected === option}
                  onClick={() => choose(option)}
                  className={cn(
                    'rounded-xl border px-4 py-3 text-left text-sm transition-colors',
                    selected === option
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border/60 bg-secondary/20 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          </section>
        ) : (
          <section className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-primary">Your educational profile</p>
            <h3 className="mt-1 text-xl font-semibold">{profile}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{PROFILE_DESCRIPTIONS[profile]}</p>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              This profile is based only on your answers. It is not a measure of suitability and is not investment advice.
              The example watchlist is for learning, not a recommendation to buy.
            </p>
          </section>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            {step > 0 && step < QUESTIONS.length && (
              <Button variant="ghost" disabled={saving} onClick={() => setStep((current) => current - 1)}>
                <ArrowLeft className="mr-1 h-4 w-4" /> Back
              </Button>
            )}
            {step < QUESTIONS.length && (
              <Button
                disabled={!selected || saving}
                onClick={() => setStep((current) => current + 1)}
              >
                Continue <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            )}
            {step === QUESTIONS.length && (
              <Button disabled={saving} onClick={finish}>
                {saving ? 'Preparing watchlist…' : 'Build my starter watchlist'}
              </Button>
            )}
          </div>
          <Button variant="ghost" disabled={saving} onClick={onDismiss}>Not now</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
