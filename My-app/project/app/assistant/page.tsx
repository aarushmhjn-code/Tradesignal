'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Send, Sparkles, User, AlertCircle,
  Plus, MessageSquare, Trash2,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AuthGuard } from '@/components/auth-guard';
import { useTier } from '@/hooks/use-tier';
import { supabase } from '@/lib/supabase-client';
import { useAuth } from '@/components/auth-provider';
import { cn } from '@/lib/utils';

type Message = {
  role: 'user' | 'assistant';
  content: string;
};

type SavedConversation = {
  id: string;
  title: string;
  messages: Message[];
  updated_at: string;
};

const WELCOME_MESSAGE: Message = {
  role: 'assistant',
  content:
    "Hi. Ask me about a stock, a financial term you don't understand, or what a price move means. I'll keep the explanation direct and practical.\n\nEducational information only. Not guaranteed financial advice.",
};

const SUGGESTED_PROMPTS = [
  'Explain what a P/E ratio means in simple terms',
  'Is AAPL a good stock for beginners?',
  'What does diversification mean?',
  'Explain dollar-cost averaging',
];

function AssistantContent() {
  const searchParams = useSearchParams();
  const stockQuery = searchParams.get('stock');

  const { user } = useAuth();
  const { tierConfig, settings, incrementPromptCount, loading: tierLoading } = useTier();
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [loadingConversationId, setLoadingConversationId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hasAutoSent = useRef(false);

  const loadConversations = useCallback(async () => {
    if (!user) {
      setConversations([]);
      setHistoryLoading(false);
      return;
    }

    setHistoryLoading(true);
    const { data, error: loadError } = await supabase
      .from('chat_conversations')
      .select('id, title, messages, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });

    if (loadError) {
      setSaveError('Could not load saved chats. Please try again.');
      setHistoryLoading(false);
      return;
    }

    setConversations((data ?? []) as SavedConversation[]);
    setSaveError(null);
    setHistoryLoading(false);
  }, [user]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  useEffect(() => {
    if (stockQuery && !hasAutoSent.current) {
      hasAutoSent.current = true;
      const prompt = `Give me a quick analysis of ${stockQuery.toUpperCase()} stock. Is it bullish or bearish right now?`;
      setInput(prompt);
    }
  }, [stockQuery]);

  const promptCount = settings?.prompt_count ?? 0;
  const maxPrompts = tierConfig.maxPrompts;
  const atPromptLimit = maxPrompts !== null && promptCount >= maxPrompts;

  const startNewChat = () => {
    if (loading) return;
    setConversationId(null);
    setMessages([WELCOME_MESSAGE]);
    setInput('');
    setError(null);
    setSaveError(null);
  };

  const openConversation = async (id: string) => {
    if (!user || loading || loadingConversationId) return;
    setLoadingConversationId(id);
    setSaveError(null);

    const { data, error: loadError } = await supabase
      .from('chat_conversations')
      .select('id, title, messages, updated_at')
      .eq('id', id)
      .eq('user_id', user.id)
      .single();

    if (loadError || !data) {
      setSaveError('Could not open that chat. Please try again.');
      setLoadingConversationId(null);
      return;
    }

    const savedMessages = Array.isArray(data.messages)
      ? data.messages.filter(
          (message): message is Message =>
            !!message &&
            (message.role === 'user' || message.role === 'assistant') &&
            typeof message.content === 'string'
        )
      : [];
    setConversationId(data.id);
    setMessages([WELCOME_MESSAGE, ...savedMessages]);
    setInput('');
    setError(null);
    setLoadingConversationId(null);
  };

  const deleteConversation = async (id: string) => {
    if (!user || loading || !window.confirm('Delete this chat? This cannot be undone.')) return;

    const { error: deleteError } = await supabase
      .from('chat_conversations')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (deleteError) {
      setSaveError('Could not delete that chat. Please try again.');
      return;
    }

    setConversations((previous) => previous.filter((conversation) => conversation.id !== id));
    if (conversationId === id) startNewChat();
  };

  const sendMessage = async (text: string) => {
    if (!text.trim() || loading) return;

    if (atPromptLimit) {
      setError(
        `You've used all ${maxPrompts} AI prompts on the ${tierConfig.name} plan this month. Upgrade for more.`
      );
      return;
    }

    const userMessage: Message = { role: 'user', content: text.trim() };
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setInput('');
    setLoading(true);
    setError(null);
    setSaveError(null);

    let savedConversationId = conversationId;
    const title = text.trim().replace(/\s+/g, ' ').slice(0, 80);
    const persistMessages = async (conversationMessages: Message[]) => {
      if (!user) throw new Error('Please sign in to save chats.');
      const payload = {
        messages: conversationMessages.slice(1),
        updated_at: new Date().toISOString(),
      };

      if (savedConversationId) {
        const { data, error: updateError } = await supabase
          .from('chat_conversations')
          .update(payload)
          .eq('id', savedConversationId)
          .eq('user_id', user.id)
          .select('id, title, messages, updated_at')
          .single();
        if (updateError) throw updateError;
        setConversations((previous) => [
          data as SavedConversation,
          ...previous.filter((conversation) => conversation.id !== data.id),
        ]);
        return;
      }

      const { data, error: insertError } = await supabase
        .from('chat_conversations')
        .insert({ user_id: user.id, title, ...payload })
        .select('id, title, messages, updated_at')
        .single();
      if (insertError) throw insertError;
      savedConversationId = data.id;
      setConversationId(data.id);
      setConversations((previous) => [
        data as SavedConversation,
        ...previous.filter((conversation) => conversation.id !== data.id),
      ]);
    };

    try {
      try {
        await persistMessages(newMessages);
      } catch {
        setSaveError('Your chat could not be saved. Check your connection and try again.');
      }

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const response = await fetch(`${supabaseUrl}/functions/v1/groq-chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          messages: newMessages
            .filter((m) => m !== WELCOME_MESSAGE)
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }

      const data = await response.json();

      if (data.error) {
        throw new Error(data.error);
      }

      if (!data.content || typeof data.content !== 'string') {
        throw new Error('The AI returned an unexpected response.');
      }

      const assistantMessage: Message = { role: 'assistant', content: data.content };
      setMessages((prev) => [...prev, assistantMessage]);
      try {
        await persistMessages([...newMessages, assistantMessage]);
      } catch {
        setSaveError('The reply was received, but this chat could not be saved.');
      }
      await incrementPromptCount();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      setError(message);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleSuggestion = (prompt: string) => {
    sendMessage(prompt);
  };


  return (
    <div className="mx-auto flex h-[calc(100dvh-10rem)] min-h-[24rem] max-w-6xl flex-col gap-4 px-4 py-4 sm:px-6 lg:h-[calc(100dvh-3rem)] lg:flex-row lg:py-6">
      <aside className="flex max-h-40 shrink-0 flex-col rounded-2xl border border-border/40 bg-card/20 p-3 lg:max-h-none lg:w-60">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Chat history</h2>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={startNewChat}
            disabled={loading}
          >
            <Plus className="h-4 w-4" />
            New chat
          </Button>
        </div>
        <div className="min-h-0 space-y-1 overflow-y-auto">
          {historyLoading ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">Loading chats…</p>
          ) : conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">Your saved stock chats will appear here.</p>
          ) : (
            conversations.map((conversation) => (
              <div
                key={conversation.id}
                className={cn(
                  'group flex items-center gap-1 rounded-lg',
                  conversation.id === conversationId ? 'bg-primary/10' : 'hover:bg-accent/60'
                )}
              >
                <button
                  type="button"
                  onClick={() => void openConversation(conversation.id)}
                  disabled={loading || loadingConversationId !== null}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left text-sm disabled:opacity-60"
                >
                  <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{conversation.title}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${conversation.title}`}
                  title="Delete chat"
                  onClick={() => void deleteConversation(conversation.id)}
                  disabled={loading}
                  className="mr-1 rounded p-1.5 text-muted-foreground opacity-70 transition-colors hover:bg-destructive/10 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <section className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
      {/* Header */}
      <div className="mb-4 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/20">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">AI Financial Coach</h1>
              <p className="text-sm text-muted-foreground">
                Plain-English answers for beginner investors
              </p>
            </div>
          </div>

        </div>

        {/* Prompt usage counter */}
        {!tierLoading && (
          <div className="mt-3 flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">AI prompts used:</span>
            <span className="font-medium">
              {promptCount}
              {maxPrompts !== null && <span className="text-muted-foreground"> / {maxPrompts}</span>}
            </span>
            {maxPrompts !== null && (
              <div className="ml-1 h-1.5 w-24 overflow-hidden rounded-full bg-secondary/50">
                <div
                  className={cn('h-full rounded-full transition-all', atPromptLimit ? 'bg-error' : 'bg-primary')}
                  style={{
                    width: `${Math.min(100, (promptCount / maxPrompts) * 100)}%`,
                  }}
                />
              </div>
            )}
            {atPromptLimit && (
              <Link href="/plans" className="ml-auto text-primary hover:underline">
                Upgrade for more
              </Link>
            )}
          </div>
        )}
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto scrollbar-hide rounded-2xl border border-border/40 bg-card/20 p-4 sm:p-6"
      >
        {messages.map((msg, i) => (
          <MessageBubble key={i} message={msg} />
        ))}

        {loading && (
          <div className="flex items-start gap-3 animate-fade-in-up">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 ring-1 ring-primary/20">
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm bg-secondary/50 px-4 py-3.5">
              <span className="typing-dot h-2 w-2 rounded-full bg-muted-foreground" />
              <span className="typing-dot h-2 w-2 rounded-full bg-muted-foreground" />
              <span className="typing-dot h-2 w-2 rounded-full bg-muted-foreground" />
            </div>
          </div>
        )}

        {messages.length === 1 && !loading && (
          <div className="space-y-2 pt-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground/60">
              Try asking
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => handleSuggestion(prompt)}
                  className="rounded-full border border-border/50 bg-card/40 px-4 py-2 text-sm text-muted-foreground transition-all hover:border-primary/30 hover:text-foreground"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {saveError && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {saveError}
        </div>
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="mt-4 flex shrink-0 gap-3">
        <Input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            atPromptLimit
              ? 'Prompt limit reached — upgrade your plan to continue'
              : 'Ask about a stock, a term, or anything finance...'
          }
          className="h-12 border-border/60 bg-card/50 text-base placeholder:text-muted-foreground/60 focus-visible:ring-primary/40"
          disabled={loading || atPromptLimit}
        />
        <Button
          type="submit"
          size="icon"
          className="h-12 w-12 shrink-0"
          disabled={loading || !input.trim() || atPromptLimit}
        >
          <Send className="h-5 w-5" />
        </Button>
      </form>
      </section>
    </div>
  );
}

export default function AssistantPage() {
  return (
    <AuthGuard>
      <AssistantContent />
    </AuthGuard>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === 'user';

  if (isUser) {
    return (
      <div className="flex items-start justify-end gap-3 animate-message-in">
        <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-4 py-3 text-sm text-primary-foreground">
          {message.content}
        </div>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary ring-1 ring-border/50">
          <User className="h-4 w-4 text-muted-foreground" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 animate-message-in">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 ring-1 ring-primary/20">
        <Sparkles className="h-4 w-4 text-primary" />
      </div>
      <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-secondary/50 px-4 py-3 text-sm leading-relaxed">
        {renderMessageContent(message.content)}
      </div>
    </div>
  );
}

function renderMessageContent(content: string) {
  const lines = content.split('\n');
  return (
    <>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('- ') || trimmed.startsWith('• ') || trimmed.startsWith('* ')) {
          const bulletText = trimmed.slice(2);
          return (
            <div key={i} className="flex gap-2 py-0.5">
              <span className="text-primary">•</span>
              <span>{bulletText}</span>
            </div>
          );
        }
        if (trimmed.startsWith('⚠️')) {
          return (
            <p key={i} className="mt-3 border-t border-border/30 pt-3 text-xs text-muted-foreground">
              {trimmed}
            </p>
          );
        }
        if (trimmed === '') {
          return <div key={i} className="h-2" />;
        }
        return <p key={i}>{trimmed}</p>;
      })}
    </>
  );
}
