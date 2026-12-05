import EstimatorPage from '@/components/estimator-page';

export default async function Page({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol } = await params;
  return <EstimatorPage symbol={symbol} />;
}
