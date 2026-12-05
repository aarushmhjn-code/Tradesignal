import './globals.css';
import type { Metadata } from 'next';
import { Navbar } from '@/components/navbar';
import { AuthProvider } from '@/components/auth-provider';
import { JargonProvider } from '@/components/jargon-provider';
import { PaperTradingProvider } from '@/components/paper-trading-provider';

export const metadata: Metadata = {
  title: 'TradeSignal — Simple Stock Insights for Beginners',
  description:
    'Track stocks, forex, crypto, dividends, and paper trades with clear explanations and no noise.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background antialiased">
        <AuthProvider>
          <PaperTradingProvider>
            <JargonProvider>
              <div className="relative min-h-screen lg:flex">
                <Navbar />
                <main className="relative z-10 min-w-0 flex-1">{children}</main>
              </div>
            </JargonProvider>
          </PaperTradingProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
