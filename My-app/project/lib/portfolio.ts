export type TransactionInput = {
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  unit_price: number;
  currency: 'USD' | 'EUR' | 'GBP' | 'JPY';
  traded_at: string;
};

export type PortfolioTransaction = TransactionInput & {
  id: string;
  user_id: string;
  created_at: string;
};

export type PortfolioHolding = {
  symbol: string;
  quantity: number;
};

export type PortfolioMetrics = {
  total_investment: Partial<Record<TransactionInput['currency'], number>>;
  current_holdings: PortfolioHolding[];
  dividend_shares: PortfolioHolding[];
};

const MAX_IMPORT_ROWS = 5000;
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const SUPPORTED_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'JPY']);

export function summarizeHoldings(transactions: PortfolioTransaction[]): PortfolioHolding[] {
  const quantities = new Map<string, number>();
  for (const transaction of transactions) {
    const sign = transaction.side === 'buy' ? 1 : -1;
    quantities.set(
      transaction.symbol,
      (quantities.get(transaction.symbol) || 0) + sign * Number(transaction.quantity)
    );
  }
  return Array.from(quantities, ([symbol, quantity]) => ({ symbol, quantity }))
    .filter((holding) => Math.abs(holding.quantity) > 1e-8)
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export function summarizePortfolio(
  transactions: PortfolioTransaction[],
  dividendSymbols: string[] = []
): PortfolioMetrics {
  const total_investment: PortfolioMetrics['total_investment'] = {};
  for (const transaction of transactions) {
    const transactionValue = Number(transaction.quantity) * Number(transaction.unit_price);
    const direction = transaction.side === 'buy' ? 1 : -1;
    total_investment[transaction.currency] =
      (total_investment[transaction.currency] || 0) + direction * transactionValue;
  }

  const current_holdings = summarizeHoldings(transactions);
  const dividendSymbolSet = new Set(dividendSymbols);
  const dividend_shares = current_holdings.filter(
    (holding) => holding.quantity > 0 && dividendSymbolSet.has(holding.symbol)
  );

  return { total_investment, current_holdings, dividend_shares };
}

function parseCsv(text: string): unknown[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('The CSV contains an unfinished quoted field.');
  row.push(field);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  return rows;
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function parseDate(value: unknown): string {
  let date: Date;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    date = new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86_400_000));
  } else {
    const text = String(value ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      throw new Error('Dates must use YYYY-MM-DD format.');
    }
    date = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
      throw new Error('A transaction has an invalid date.');
    }
  }
  if (Number.isNaN(date.getTime())) throw new Error('A transaction has an invalid date.');
  return date.toISOString().slice(0, 10);
}

function parseRows(rows: unknown[][]): TransactionInput[] {
  if (rows.length < 2) throw new Error('The file needs a header row and at least one transaction.');
  if (rows.length - 1 > MAX_IMPORT_ROWS) {
    throw new Error(`Import up to ${MAX_IMPORT_ROWS.toLocaleString()} transactions per file.`);
  }

  const headers = rows[0].map(normalizeHeader);
  const column = (...names: string[]) => headers.findIndex((header) => names.includes(header));
  const symbolColumn = column('symbol', 'ticker');
  const sideColumn = column('side', 'transaction_type', 'type');
  const quantityColumn = column('quantity', 'shares');
  const priceColumn = column('price', 'unit_price', 'price_per_share');
  const dateColumn = column('date', 'traded_at', 'trade_date');
  const currencyColumn = column('currency');

  if ([symbolColumn, sideColumn, quantityColumn, priceColumn, dateColumn].some((index) => index < 0)) {
    throw new Error('Required columns: symbol, side, quantity, price, date. Currency is optional.');
  }

  return rows.slice(1).map((row, index) => {
    const line = index + 2;
    const symbol = String(row[symbolColumn] ?? '').trim().toUpperCase();
    const side = String(row[sideColumn] ?? '').trim().toLowerCase();
    const quantity = Number(row[quantityColumn]);
    const unitPrice = Number(row[priceColumn]);
    const currency = String(row[currencyColumn] ?? 'USD').trim().toUpperCase() || 'USD';

    if (!/^[A-Z0-9]{1,10}(?:-[A-Z]{3,5}|=X)?$/.test(symbol)) {
      throw new Error(`Row ${line} has an invalid ticker symbol.`);
    }
    if (side !== 'buy' && side !== 'sell') {
      throw new Error(`Row ${line}: side must be "buy" or "sell".`);
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      throw new Error(`Row ${line}: quantity and price must be greater than zero.`);
    }
    if (!SUPPORTED_CURRENCIES.has(currency)) {
      throw new Error(`Row ${line}: currency must be USD, EUR, GBP, or JPY.`);
    }

    return {
      symbol,
      side,
      quantity,
      unit_price: unitPrice,
      currency: currency as TransactionInput['currency'],
      traded_at: parseDate(row[dateColumn]),
    };
  });
}

export async function parsePortfolioImport(file: File): Promise<TransactionInput[]> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Choose a file smaller than 10 MB.');
  const extension = file.name.toLowerCase().split('.').pop();
  if (extension === 'csv') return parseRows(parseCsv(await file.text()));
  if (extension !== 'xlsx') throw new Error('Choose a CSV or Excel .xlsx file.');

  const { default: readXlsxFile } = await import('read-excel-file/browser');
  const sheets = await readXlsxFile(file);
  const firstSheet = sheets[0];
  if (!firstSheet?.data.length) throw new Error('The workbook does not contain a worksheet.');
  return parseRows(firstSheet.data);
}
