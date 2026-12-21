'use strict';

const INFO_URL = 'https://api.hyperliquid.xyz/info';
const WS_URL = 'wss://api.hyperliquid.xyz/ws';

// Vetted non-crypto equity/macro/pre-IPO venues only (blocks unvetted permissionless crypto DEXs)
const ALLOWED_DEXS = new Set(['xyz', 'para', 'io', 'flx', 'km', 'vntl', 'cash', 'hyna']);

// Canonical underlying mapping so duplicate aliases (e.g. SP500/US500/USA500) deduplicate cleanly
const CANONICAL_ALIAS = {
  US500: 'SP500',
  USA500: 'SP500',
  XYZ100: 'USA100',
  USTECH: 'USA100',
  OIL: 'CL',
  USOIL: 'CL',
  WTI: 'CL',
  GAS: 'NATGAS',
  TENCENT: 'TCNT',
  JPN225: 'JP225',
  SKHY: 'SKHX',
  SEMI: 'SEMIS',
  OAI: 'OPENAI',
  SPCX: 'SPACEX',
  ANTH: 'ANTHROPIC',
  ANT: 'ANTHROPIC',
};

const LEVERAGED_ETFS = new Set(['SOXL', 'SOXS', 'TQQQ', 'KORU']);
const INVERSE_ETFS = new Set(['SOXS']);
const VALID_INTERVALS = new Set(['1m', '5m', '15m', '1h', '4h', '1d', '1w']);

// Clean educational feed labels (no crypto exchange / DeFi branding in student-facing UI)
const CATEGORY_FEED_LABELS = {
  stock: '24/7 Equity Feed',
  index: '24/7 Index & ETF Feed',
  macro: '24/7 Macro & Commodity Feed',
  preipo: '24/7 Private Valuation Feed',
};

// STRICT CURATED ALLOWLIST: China & School Compliance
// Excludes all cryptocurrencies, virtual-currency tokens, meme coins, and crypto-treasury proxies.
// Any unknown/new DEX ticker is automatically excluded unless explicitly vetted here.
const CURATED_ASSETS = {
  // US Mega-Cap Tech, Semiconductors, Software & AI
  NVDA: { name: 'NVIDIA Corp.', cat: 'stock', region: 'global' },
  AAPL: { name: 'Apple Inc.', cat: 'stock', region: 'global' },
  MSFT: { name: 'Microsoft Corp.', cat: 'stock', region: 'global' },
  AMZN: { name: 'Amazon.com, Inc.', cat: 'stock', region: 'global' },
  GOOGL: { name: 'Alphabet Inc.', cat: 'stock', region: 'global' },
  META: { name: 'Meta Platforms, Inc.', cat: 'stock', region: 'global' },
  TSLA: { name: 'Tesla, Inc.', cat: 'stock', region: 'global' },
  AMD: { name: 'Advanced Micro Devices', cat: 'stock', region: 'global' },
  AVGO: { name: 'Broadcom Inc.', cat: 'stock', region: 'global' },
  ARM: { name: 'Arm Holdings plc', cat: 'stock', region: 'global' },
  ASML: { name: 'ASML Holding N.V.', cat: 'stock', region: 'global' },
  AMAT: { name: 'Applied Materials, Inc.', cat: 'stock', region: 'global' },
  LRCX: { name: 'Lam Research Corp.', cat: 'stock', region: 'global' },
  INTC: { name: 'Intel Corp.', cat: 'stock', region: 'global' },
  MU: { name: 'Micron Technology, Inc.', cat: 'stock', region: 'global' },
  MRVL: { name: 'Marvell Technology, Inc.', cat: 'stock', region: 'global' },
  QCOM: { name: 'Qualcomm Inc.', cat: 'stock', region: 'global' },
  SMCI: { name: 'Super Micro Computer', cat: 'stock', region: 'global' },
  SNDK: { name: 'SanDisk Corp.', cat: 'stock', region: 'global' },
  WDC: { name: 'Western Digital Corp.', cat: 'stock', region: 'global' },
  STX: { name: 'Seagate Technology', cat: 'stock', region: 'global' },
  DELL: { name: 'Dell Technologies Inc.', cat: 'stock', region: 'global' },
  IBM: { name: 'IBM Corp.', cat: 'stock', region: 'global' },
  ORCL: { name: 'Oracle Corp.', cat: 'stock', region: 'global' },
  PLTR: { name: 'Palantir Technologies', cat: 'stock', region: 'global' },
  CRWD: { name: 'CrowdStrike Holdings', cat: 'stock', region: 'global' },
  PANW: { name: 'Palo Alto Networks', cat: 'stock', region: 'global' },
  SNOW: { name: 'Snowflake Inc.', cat: 'stock', region: 'global' },
  NET: { name: 'Cloudflare, Inc.', cat: 'stock', region: 'global' },
  NOW: { name: 'ServiceNow, Inc.', cat: 'stock', region: 'global' },
  NFLX: { name: 'Netflix, Inc.', cat: 'stock', region: 'global' },
  RDDT: { name: 'Reddit, Inc.', cat: 'stock', region: 'global' },
  ZM: { name: 'Zoom Communications', cat: 'stock', region: 'global' },
  TTWO: { name: 'Take-Two Interactive', cat: 'stock', region: 'global' },
  ACN: { name: 'Accenture plc', cat: 'stock', region: 'global' },
  GLW: { name: 'Corning Inc.', cat: 'stock', region: 'global' },
  TER: { name: 'Teradyne, Inc.', cat: 'stock', region: 'global' },
  COHR: { name: 'Coherent Corp.', cat: 'stock', region: 'global' },
  CIEN: { name: 'Ciena Corp.', cat: 'stock', region: 'global' },
  CRDO: { name: 'Credo Technology', cat: 'stock', region: 'global' },
  AAOI: { name: 'Applied Optoelectronics', cat: 'stock', region: 'global' },
  LITE: { name: 'Lumentum Holdings', cat: 'stock', region: 'global' },
  IONQ: { name: 'IonQ, Inc.', cat: 'stock', region: 'global' },
  NBIS: { name: 'Nebius Group N.V.', cat: 'stock', region: 'global' },
  CRWV: { name: 'CoreWeave, Inc.', cat: 'stock', region: 'global' },
  VST: { name: 'Vistra Corp.', cat: 'stock', region: 'global' },
  GEV: { name: 'GE Vernova Inc.', cat: 'stock', region: 'global' },
  BE: { name: 'Bloom Energy Corp.', cat: 'stock', region: 'global' },
  USAR: { name: 'USA Rare Earth', cat: 'stock', region: 'global' },
  // US Consumer, Healthcare, Financials, Energy & Industrials
  COST: { name: 'Costco Wholesale Corp.', cat: 'stock', region: 'global' },
  LLY: { name: 'Eli Lilly & Co.', cat: 'stock', region: 'global' },
  MRNA: { name: 'Moderna, Inc.', cat: 'stock', region: 'global' },
  HIMS: { name: 'Hims & Hers Health', cat: 'stock', region: 'global' },
  TWST: { name: 'Twist Bioscience Corp.', cat: 'stock', region: 'global' },
  CVX: { name: 'Chevron Corp.', cat: 'stock', region: 'global' },
  RIVN: { name: 'Rivian Automotive', cat: 'stock', region: 'global' },
  RKLB: { name: 'Rocket Lab USA, Inc.', cat: 'stock', region: 'global' },
  EBAY: { name: 'eBay Inc.', cat: 'stock', region: 'global' },
  RTX: { name: 'RTX Corp.', cat: 'stock', region: 'global' },
  NOK: { name: 'Nokia Corp.', cat: 'stock', region: 'global' },
  SOFI: { name: 'SoFi Technologies', cat: 'stock', region: 'global' },
  NU: { name: 'Nu Holdings Ltd.', cat: 'stock', region: 'global' },
  MELI: { name: 'MercadoLibre, Inc.', cat: 'stock', region: 'global' },
  BX: { name: 'Blackstone Inc.', cat: 'stock', region: 'global' },
  ICE: { name: 'Intercontinental Exchange', cat: 'stock', region: 'global' },
  HOOD: { name: 'Robinhood Markets', cat: 'stock', region: 'global' },
  // Asia-Pacific & Greater China Blue-Chip Equities
  TSM: { name: 'TSMC (Taiwan Semi)', cat: 'stock', region: 'asia' },
  UMC: { name: 'United Microelectronics', cat: 'stock', region: 'asia' },
  BABA: { name: 'Alibaba Group', cat: 'stock', region: 'asia' },
  TCNT: { name: 'Tencent Holdings', cat: 'stock', region: 'asia' },
  TENCENT: { name: 'Tencent Holdings', cat: 'stock', region: 'asia' },
  XIAOMI: { name: 'Xiaomi Corp.', cat: 'stock', region: 'asia' },
  CATL: { name: 'CATL (Contemporary Amperex)', cat: 'stock', region: 'asia' },
  SMSN: { name: 'Samsung Electronics', cat: 'stock', region: 'asia' },
  SKHX: { name: 'SK Hynix Inc.', cat: 'stock', region: 'asia' },
  SKHY: { name: 'SK Hynix (Synthetic)', cat: 'stock', region: 'asia' },
  KIOXIA: { name: 'Kioxia Holdings', cat: 'stock', region: 'asia' },
  SOFTBANK: { name: 'SoftBank Group', cat: 'stock', region: 'asia' },
  HYUNDAI: { name: 'Hyundai Motor Co.', cat: 'stock', region: 'asia' },
  NAVER: { name: 'NAVER Corp.', cat: 'stock', region: 'asia' },
  RELIANCE: { name: 'Reliance Industries', cat: 'stock', region: 'asia' },
  JIO: { name: 'Jio Platforms', cat: 'stock', region: 'asia' },
  GIGADEV: { name: 'GigaDevice Semiconductor', cat: 'stock', region: 'asia' },
  INNOLIGHT: { name: 'Zhongji Innolight', cat: 'stock', region: 'asia' },
  AMEC: { name: 'AMEC Semiconductor', cat: 'stock', region: 'asia' },
  CAMBRICON: { name: 'Cambricon Technologies', cat: 'stock', region: 'asia' },
  IBIDEN: { name: 'Ibiden Co., Ltd.', cat: 'stock', region: 'asia' },
  // Global Equity Indices & Sector/Country ETFs
  SP500: { name: 'S&P 500 Index', cat: 'index', region: 'global' },
  US500: { name: 'S&P 500 Index', cat: 'index', region: 'global' },
  USA500: { name: 'S&P 500 Index', cat: 'index', region: 'global' },
  USA100: { name: 'Nasdaq 100 Index', cat: 'index', region: 'global' },
  XYZ100: { name: 'Nasdaq 100 Proxy', cat: 'index', region: 'global' },
  USTECH: { name: 'US Tech 100 Index', cat: 'index', region: 'global' },
  SMALL2000: { name: 'Russell 2000 Index', cat: 'index', region: 'global' },
  MAG7: { name: 'Magnificent 7 Index', cat: 'index', region: 'global' },
  MAGS: { name: 'Magnificent 7 ETF', cat: 'index', region: 'global' },
  SMH: { name: 'VanEck Semiconductor ETF', cat: 'index', region: 'global' },
  SOXL: { name: 'Semis 3x Bull ETF', cat: 'index', region: 'global' },
  SOXS: { name: 'Semis 3x Bear ETF', cat: 'index', region: 'global' },
  TQQQ: { name: 'Nasdaq 100 3x Bull ETF', cat: 'index', region: 'global' },
  IGV: { name: 'Software Sector ETF', cat: 'index', region: 'global' },
  XLE: { name: 'Energy Select ETF', cat: 'index', region: 'global' },
  XBI: { name: 'Biotech Sector ETF', cat: 'index', region: 'global' },
  GDX: { name: 'Gold Miners ETF', cat: 'index', region: 'global' },
  URNM: { name: 'Uranium Miners ETF', cat: 'index', region: 'global' },
  TLT: { name: '20+ Yr US Treasury ETF', cat: 'index', region: 'global' },
  SEMIS: { name: 'Semiconductors Basket', cat: 'index', region: 'global' },
  SEMI: { name: 'Semiconductors Index', cat: 'index', region: 'global' },
  DEFENSE: { name: 'Defense Sector Index', cat: 'index', region: 'global' },
  ENERGY: { name: 'Energy Sector Index', cat: 'index', region: 'global' },
  NUCLEAR: { name: 'Nuclear Sector Index', cat: 'index', region: 'global' },
  ROBOT: { name: 'Robotics Index', cat: 'index', region: 'global' },
  NCLD: { name: 'Neocloud Infrastructure ETF', cat: 'index', region: 'global' },
  JP225: { name: 'Nikkei 225 Index (Japan)', cat: 'index', region: 'asia' },
  JPN225: { name: 'Nikkei 225 Index (Japan)', cat: 'index', region: 'asia' },
  KR200: { name: 'KOSPI 200 Index (Korea)', cat: 'index', region: 'asia' },
  NIFTY: { name: 'Nifty 50 Index (India)', cat: 'index', region: 'asia' },
  KWEB: { name: 'China Internet ETF', cat: 'index', region: 'asia' },
  KSTR: { name: 'STAR 50 Innovation ETF', cat: 'index', region: 'asia' },
  EWJ: { name: 'MSCI Japan ETF', cat: 'index', region: 'asia' },
  EWY: { name: 'MSCI South Korea ETF', cat: 'index', region: 'asia' },
  EWT: { name: 'MSCI Taiwan ETF', cat: 'index', region: 'asia' },
  KORU: { name: 'South Korea 3x Bull ETF', cat: 'index', region: 'asia' },
  EWZ: { name: 'MSCI Brazil ETF', cat: 'index', region: 'global' },
  // Commodities, FX & Interest Rates (Macro)
  GOLD: { name: 'Gold Spot', cat: 'macro', region: 'global' },
  SILVER: { name: 'Silver Spot', cat: 'macro', region: 'global' },
  CL: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
  OIL: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
  USOIL: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
  WTI: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
  BRENTOIL: { name: 'Brent Crude Oil', cat: 'macro', region: 'global' },
  NATGAS: { name: 'Natural Gas', cat: 'macro', region: 'global' },
  GAS: { name: 'Natural Gas', cat: 'macro', region: 'global' },
  COPPER: { name: 'Copper', cat: 'macro', region: 'global' },
  PLATINUM: { name: 'Platinum', cat: 'macro', region: 'global' },
  PALLADIUM: { name: 'Palladium', cat: 'macro', region: 'global' },
  DRAM: { name: 'DRAM Memory Spot Index', cat: 'macro', region: 'asia' },
  EUR: { name: 'EUR / USD', cat: 'macro', region: 'global' },
  GBP: { name: 'GBP / USD', cat: 'macro', region: 'global' },
  JPY: { name: 'USD / JPY', cat: 'macro', region: 'asia' },
  DXY: { name: 'US Dollar Index', cat: 'macro', region: 'global' },
  '10Y': { name: 'US 10Y Treasury Yield', cat: 'macro', region: 'global' },
  '2Y': { name: 'US 2Y Treasury Yield', cat: 'macro', region: 'global' },
  '30Y': { name: 'US 30Y Treasury Yield', cat: 'macro', region: 'global' },
  // 2026 Listed AI, Aerospace & Robotics Equities (Post-IPO)
  SPACEX: { name: 'SpaceX (NASDAQ: SPCX)', cat: 'stock', region: 'global' },
  SPCX: { name: 'SpaceX (NASDAQ: SPCX)', cat: 'stock', region: 'global' },
  ANTHROPIC: { name: 'Anthropic (NASDAQ: ANT)', cat: 'stock', region: 'global' },
  ANTH: { name: 'Anthropic (NASDAQ: ANT)', cat: 'stock', region: 'global' },
  ANT: { name: 'Anthropic (NASDAQ: ANT)', cat: 'stock', region: 'global' },
  CBRS: { name: 'Cerebras Systems (NASDAQ)', cat: 'stock', region: 'global' },
  UNITREE: { name: 'Unitree Robotics (688836.SS)', cat: 'stock', region: 'asia' },
  MINIMAX: { name: 'MiniMax Group (00100.HK)', cat: 'stock', region: 'asia' },
  ZHIPU: { name: 'Zhipu AI / Z.AI (2513.HK)', cat: 'stock', region: 'asia' },
  // Pre-IPO / Private Valuation Benchmarks (opt-in only, unchecked by default)
  OPENAI: { name: 'OpenAI (Pre-IPO Benchmark)', cat: 'preipo', region: 'global' },
  OAI: { name: 'OpenAI (Pre-IPO Benchmark)', cat: 'preipo', region: 'global' },
  OURA: { name: 'Oura Health (Pre-IPO Benchmark)', cat: 'preipo', region: 'global' },
};

const STEP_SPLIT_FACTORS = [4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 50];

function normalizeSplitPrevDayPx(prevDayPx, price, category) {
  if (!Number.isFinite(prevDayPx) || !Number.isFinite(price) || prevDayPx <= 0 || price <= 0) return prevDayPx;
  if (category !== 'stock' && category !== 'index') return prevDayPx;
  const ratio = prevDayPx / price;
  const inv = price / prevDayPx;
  let bestErr = 0.08; // tighter 8% band avoids 4x/5x/6x overlap
  let bestVal = prevDayPx;
  for (const f of STEP_SPLIT_FACTORS) {
    const errDown = Math.abs(ratio - f) / f;
    if (errDown <= bestErr) {
      bestErr = errDown;
      bestVal = prevDayPx / f;
    }
    const errUp = Math.abs(inv - f) / f;
    if (errUp <= bestErr) {
      bestErr = errUp;
      bestVal = prevDayPx * f;
    }
  }
  return bestVal;
}

const FALLBACK_SEED = [
  { id: 'xyz:NVDA', ticker: 'NVDA', price: 148.50, prevDayPx: 144.80, dayNtlVlm: 85_000_000, funding: 0.000012, maxLeverage: 20 },
  { id: 'xyz:AAPL', ticker: 'AAPL', price: 234.20, prevDayPx: 231.90, dayNtlVlm: 42_000_000, funding: 0.000010, maxLeverage: 20 },
  { id: 'xyz:TSLA', ticker: 'TSLA', price: 342.80, prevDayPx: 335.10, dayNtlVlm: 74_000_000, funding: 0.000018, maxLeverage: 20 },
  { id: 'xyz:MSFT', ticker: 'MSFT', price: 432.60, prevDayPx: 429.40, dayNtlVlm: 31_000_000, funding: 0.000009, maxLeverage: 20 },
  { id: 'xyz:AMZN', ticker: 'AMZN', price: 214.15, prevDayPx: 211.00, dayNtlVlm: 28_000_000, funding: 0.000010, maxLeverage: 20 },
  { id: 'xyz:GOOGL', ticker: 'GOOGL', price: 184.90, prevDayPx: 186.20, dayNtlVlm: 24_000_000, funding: 0.000008, maxLeverage: 20 },
  { id: 'xyz:META', ticker: 'META', price: 598.40, prevDayPx: 591.20, dayNtlVlm: 26_000_000, funding: 0.000011, maxLeverage: 20 },
  { id: 'xyz:AMD', ticker: 'AMD', price: 152.30, prevDayPx: 155.10, dayNtlVlm: 19_000_000, funding: 0.000007, maxLeverage: 15 },
  { id: 'xyz:PLTR', ticker: 'PLTR', price: 68.75, prevDayPx: 65.40, dayNtlVlm: 38_000_000, funding: 0.000022, maxLeverage: 15 },
  { id: 'xyz:TSM', ticker: 'TSM', price: 352.00, prevDayPx: 346.50, dayNtlVlm: 18_500_000, funding: 0.000010, maxLeverage: 15 },
  { id: 'xyz:BABA', ticker: 'BABA', price: 89.90, prevDayPx: 88.20, dayNtlVlm: 16_200_000, funding: 0.000009, maxLeverage: 10 },
  { id: 'xyz:TCNT', ticker: 'TCNT', price: 54.60, prevDayPx: 53.90, dayNtlVlm: 12_400_000, funding: 0.000008, maxLeverage: 10 },
  { id: 'xyz:SMSN', ticker: 'SMSN', price: 134.70, prevDayPx: 132.90, dayNtlVlm: 9_800_000, funding: 0.000005, maxLeverage: 10 },
  { id: 'xyz:SKHX', ticker: 'SKHX', price: 835.60, prevDayPx: 822.40, dayNtlVlm: 8_900_000, funding: 0.000011, maxLeverage: 10 },
  { id: 'xyz:CATL', ticker: 'CATL', price: 36.40, prevDayPx: 35.80, dayNtlVlm: 7_400_000, funding: 0.000006, maxLeverage: 10 },
  { id: 'xyz:COST', ticker: 'COST', price: 962.00, prevDayPx: 956.50, dayNtlVlm: 8_100_000, funding: 0.000007, maxLeverage: 15 },
  { id: 'xyz:LLY', ticker: 'LLY', price: 792.40, prevDayPx: 801.00, dayNtlVlm: 11_300_000, funding: 0.000006, maxLeverage: 15 },
  { id: 'xyz:SP500', ticker: 'SP500', price: 6025.00, prevDayPx: 5998.00, dayNtlVlm: 65_000_000, funding: 0.000008, maxLeverage: 20 },
  { id: 'xyz:USA100', ticker: 'USA100', price: 21140.00, prevDayPx: 20980.00, dayNtlVlm: 58_000_000, funding: 0.000010, maxLeverage: 20 },
  { id: 'xyz:JP225', ticker: 'JP225', price: 58937.50, prevDayPx: 58450.00, dayNtlVlm: 14_500_000, funding: 0.000006, maxLeverage: 15 },
  { id: 'xyz:KR200', ticker: 'KR200', price: 764.65, prevDayPx: 758.20, dayNtlVlm: 8_200_000, funding: 0.000005, maxLeverage: 15 },
  { id: 'xyz:KWEB', ticker: 'KWEB', price: 32.15, prevDayPx: 31.40, dayNtlVlm: 11_000_000, funding: 0.000007, maxLeverage: 10 },
  { id: 'xyz:MAG7', ticker: 'MAG7', price: 54.80, prevDayPx: 54.10, dayNtlVlm: 15_000_000, funding: 0.000009, maxLeverage: 15 },
  { id: 'xyz:GOLD', ticker: 'GOLD', price: 2685.50, prevDayPx: 2668.00, dayNtlVlm: 48_000_000, funding: 0.000007, maxLeverage: 20 },
  { id: 'xyz:OIL', ticker: 'OIL', price: 70.45, prevDayPx: 71.20, dayNtlVlm: 19_000_000, funding: 0.000004, maxLeverage: 15 },
  { id: 'xyz:JPY', ticker: 'JPY', price: 151.40, prevDayPx: 152.10, dayNtlVlm: 12_000_000, funding: -0.000005, maxLeverage: 20 },
  { id: 'vntl:OPENAI', ticker: 'OPENAI', price: 305.00, prevDayPx: 298.00, dayNtlVlm: 13_000_000, funding: 0.000015, maxLeverage: 5 },
  { id: 'vntl:SPACEX', ticker: 'SPACEX', price: 225.00, prevDayPx: 221.50, dayNtlVlm: 11_500_000, funding: 0.000014, maxLeverage: 5 },
];

class MarketRelay {
  constructor(options = {}) {
    this.enableNetwork = options.enableNetwork !== false;
    this.marketsById = new Map();
    this.marketsByIdLower = new Map();
    this.primaryByTicker = new Map();
    this.candleCache = new Map();
    this.orderBookCache = new Map();
    this.mode = 'initializing'; // 'live' | 'demo'
    this.ws = null;
    this.wsConnected = false;
    this.lastUpdated = 0;
    this.lastWsMsg = 0;
    this._subscribedDexs = new Set();
    this.listeners = new Set();
    this._refreshTimer = null;
    this._demoTimer = null;
    this._wsReconnectTimer = null;
    this._wsPingTimer = null;
    this._stopped = false;
    this._seedDemo();
  }

  onTick(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(event) {
    for (const fn of this.listeners) {
      try { fn(event); } catch (_) {}
    }
  }

  _seedDemo() {
    this.marketsById.clear();
    for (const s of FALLBACK_SEED) {
      const meta = CURATED_ASSETS[s.ticker];
      if (!meta) continue;
      const canonical = CANONICAL_ALIAS[s.ticker] || s.ticker;
      const change24h = s.price - s.prevDayPx;
      const change24hPct = s.prevDayPx > 0 ? (change24h / s.prevDayPx) * 100 : 0;
      this.marketsById.set(s.id, {
        id: s.id,
        dex: s.id.split(':')[0] || 'feed',
        feedLabel: CATEGORY_FEED_LABELS[meta.cat] || '24/7 Market Feed',
        ticker: canonical,
        rawTicker: s.ticker,
        canonicalTicker: canonical,
        companyName: meta.name,
        category: meta.cat,
        region: meta.region,
        leveragedEtf: LEVERAGED_ETFS.has(canonical),
        inverseEtf: INVERSE_ETFS.has(canonical),
        tradable: true,
        price: s.price,
        markPx: s.price,
        oraclePx: s.price,
        prevDayPx: s.prevDayPx,
        change24h,
        change24hPct,
        dayNtlVlm: s.dayNtlVlm,
        openInterestUsd: s.dayNtlVlm * 0.35,
        funding: s.funding,
        maxLeverage: s.maxLeverage,
        szDecimals: s.price >= 1000 ? 4 : 2,
        isPrimary: true,
      });
    }
    this._rebuildPrimaryIndex();
    this.mode = 'demo';
    this.lastUpdated = Date.now();
  }

  _rebuildPrimaryIndex() {
    this.primaryByTicker.clear();
    this.marketsByIdLower.clear();
    const byCanonical = new Map();
    for (const m of this.marketsById.values()) {
      m.isPrimary = false;
      this.marketsByIdLower.set(m.id.toLowerCase(), m);
      if (m.tradable === false) continue;
      const key = (m.canonicalTicker || CANONICAL_ALIAS[m.ticker] || m.ticker).toUpperCase();
      const prev = byCanonical.get(key);
      if (!prev || m.dayNtlVlm > prev.dayNtlVlm) {
        byCanonical.set(key, m);
      }
    }
    for (const [key, m] of byCanonical.entries()) {
      m.isPrimary = true;
      this.primaryByTicker.set(key, m);
    }
  }

  async start() {
    this._stopped = false;
    if (!this.enableNetwork) {
      this._startDemoTicks();
      return;
    }
    const ok = await this.refreshMarkets();
    if (ok) {
      this._connectWs();
    } else {
      this._startDemoTicks();
    }
    this._refreshTimer = setInterval(async () => {
      if (this._stopped) return;
      const liveOk = await this.refreshMarkets();
      if (liveOk && !this.wsConnected) {
        this._stopDemoTicks();
        this._connectWs();
      }
    }, 30_000);
    if (this._refreshTimer.unref) this._refreshTimer.unref();
  }

  stop() {
    this._stopped = true;
    if (this._refreshTimer) clearInterval(this._refreshTimer);
    if (this._demoTimer) clearInterval(this._demoTimer);
    if (this._wsReconnectTimer) clearTimeout(this._wsReconnectTimer);
    if (this._wsPingTimer) clearInterval(this._wsPingTimer);
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try { old.close(); } catch (_) {}
    }
  }

  isFeedStale() {
    if (this.mode !== 'live') return false;
    return Date.now() - this.lastUpdated > 120_000;
  }

  _startDemoTicks() {
    if (this._demoTimer) return;
    this._demoTimer = setInterval(() => {
      if (this._stopped || this.mode === 'live') return;
      const updates = {};
      for (const m of this.marketsById.values()) {
        const vol = m.category === 'index' ? 0.0004 : m.category === 'macro' ? 0.0005 : 0.0008;
        const delta = (Math.random() - 0.5) * 2 * vol;
        const nextPx = Math.max(0.01, Number((m.price * (1 + delta)).toFixed(m.price >= 100 ? 2 : 4)));
        m.price = nextPx;
        m.markPx = nextPx;
        m.oraclePx = nextPx;
        m.change24h = nextPx - m.prevDayPx;
        m.change24hPct = m.prevDayPx > 0 ? (m.change24h / m.prevDayPx) * 100 : 0;
        updates[m.id] = nextPx;
      }
      this.lastUpdated = Date.now();
      this._emit({ type: 'ticks', prices: updates, mode: this.mode, ts: this.lastUpdated });
    }, 2500);
    if (this._demoTimer.unref) this._demoTimer.unref();
  }

  _stopDemoTicks() {
    if (this._demoTimer) {
      clearInterval(this._demoTimer);
      this._demoTimer = null;
    }
  }

  async hlInfo(payload, timeoutMs = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(INFO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`Feed HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async refreshMarkets() {
    if (!this.enableNetwork) return false;
    try {
      const dexsRaw = await this.hlInfo({ type: 'perpDexs' });
      const dexs = (Array.isArray(dexsRaw) ? dexsRaw : [])
        .filter((d) => d && typeof d.name === 'string' && ALLOWED_DEXS.has(d.name.toLowerCase()))
        .filter((d) => !d.assetToStreamingOiCap || d.assetToStreamingOiCap.length > 0);

      const results = await Promise.allSettled(
        dexs.map(async (d) => ({ dex: d, resp: await this.hlInfo({ type: 'metaAndAssetCtxs', dex: d.name }) }))
      );

      const nextMap = new Map();
      const succeededDexs = new Set();
      for (const r of results) {
        if (r.status !== 'fulfilled') continue;
        const { dex, resp } = r.value;
        if (!Array.isArray(resp) || resp.length < 2) continue;
        succeededDexs.add(dex.name);
        const universe = resp[0]?.universe || [];
        const ctxs = resp[1] || [];
        for (let i = 0; i < universe.length; i++) {
          const u = universe[i];
          const ctx = ctxs[i] || {};
          if (!u?.name) continue;
          const fullId = u.name.includes(':') ? u.name : `${dex.name}:${u.name}`;
          const ticker = (fullId.includes(':') ? fullId.split(':')[1] : fullId).toUpperCase();

          // STRICT CURATED ALLOWLIST CHECK: excludes all crypto/meme/unvetted tickers
          const curated = CURATED_ASSETS[ticker];
          if (!curated) continue;
          const canonical = CANONICAL_ALIAS[ticker] || ticker;
          const canonicalMeta = CURATED_ASSETS[canonical] || curated;

          const markPx = parseFloat(ctx.markPx);
          const midPx = ctx.midPx != null ? parseFloat(ctx.midPx) : NaN;
          const oraclePx = parseFloat(ctx.oraclePx);
          const price =
            Number.isFinite(midPx) && midPx > 0
              ? midPx
              : Number.isFinite(markPx) && markPx > 0
              ? markPx
              : oraclePx;
          if (!Number.isFinite(price) || price <= 0) continue;

          const dayNtlVlm = parseFloat(ctx.dayNtlVlm) || 0;
          const tradable = dayNtlVlm >= 100;

          const rawPrevDayPx = parseFloat(ctx.prevDayPx);
          const prevDayPx = normalizeSplitPrevDayPx(
            Number.isFinite(rawPrevDayPx) && rawPrevDayPx > 0 ? rawPrevDayPx : price,
            price,
            canonicalMeta.cat
          );
          const openInterest = parseFloat(ctx.openInterest) || 0;
          const openInterestUsd = openInterest * (Number.isFinite(markPx) ? markPx : price);
          const funding = parseFloat(ctx.funding) || 0;
          const change24h = price - prevDayPx;
          const change24hPct = prevDayPx > 0 ? (change24h / prevDayPx) * 100 : 0;

          nextMap.set(fullId, {
            id: fullId,
            dex: dex.name,
            feedLabel: CATEGORY_FEED_LABELS[canonicalMeta.cat] || '24/7 Market Feed',
            ticker: canonical,
            rawTicker: ticker,
            canonicalTicker: canonical,
            companyName: canonicalMeta.name,
            category: canonicalMeta.cat,
            region: canonicalMeta.region,
            leveragedEtf: LEVERAGED_ETFS.has(canonical),
            inverseEtf: INVERSE_ETFS.has(canonical),
            tradable,
            price,
            markPx: Number.isFinite(markPx) && markPx > 0 ? markPx : price,
            oraclePx: Number.isFinite(oraclePx) && oraclePx > 0 ? oraclePx : price,
            prevDayPx,
            change24h,
            change24hPct,
            dayNtlVlm,
            openInterestUsd,
            funding,
            maxLeverage: Math.min(20, u.maxLeverage || 10),
            szDecimals: u.szDecimals ?? 2,
            isPrimary: false,
          });
        }
      }

      if (nextMap.size > 0) {
        // Preserve cached live markets for any DEX whose refresh transiently timed out
        if (this.mode === 'live' && this.marketsById.size > 0) {
          for (const [id, prev] of this.marketsById.entries()) {
            if (prev.dex && !succeededDexs.has(prev.dex) && !nextMap.has(id)) {
              nextMap.set(id, prev);
            }
          }
        }
        this.marketsById = nextMap;
        this._rebuildPrimaryIndex();
        this.mode = 'live';
        this.lastUpdated = Date.now();
        this._stopDemoTicks();
        this._subscribeMissingDexs();
        this._emit({ type: 'refresh', count: this.primaryByTicker.size, mode: 'live', ts: this.lastUpdated });
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  _subscribeMissingDexs() {
    if (!this.ws || !this.wsConnected || this.ws.readyState !== 1) return;
    for (const m of this.marketsById.values()) {
      if (m.dex && !this._subscribedDexs.has(m.dex)) {
        try {
          this.ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'allMids', dex: m.dex } }));
          this._subscribedDexs.add(m.dex);
        } catch (_) {}
      }
    }
  }

  _connectWs() {
    if (this._stopped || !this.enableNetwork || typeof WebSocket === 'undefined') return;
    if (this._wsReconnectTimer) {
      clearTimeout(this._wsReconnectTimer);
      this._wsReconnectTimer = null;
    }
    if (this._wsPingTimer) {
      clearInterval(this._wsPingTimer);
      this._wsPingTimer = null;
    }
    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try { prev.close(); } catch (_) {}
    }
    this._subscribedDexs.clear();
    try {
      const ws = new WebSocket(WS_URL);
      this.ws = ws;
      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        this.wsConnected = true;
        this.lastWsMsg = Date.now();
        this._subscribeMissingDexs();
        this._wsPingTimer = setInterval(() => {
          if (this.ws !== ws || !this.wsConnected) return;
          if (Date.now() - this.lastWsMsg > 75_000) {
            clearInterval(this._wsPingTimer);
            this._wsPingTimer = null;
            this.wsConnected = false;
            this.ws = null;
            try { ws.close(); } catch (_) {}
            if (!this._stopped && !this._wsReconnectTimer) {
              this._wsReconnectTimer = setTimeout(() => {
                this._wsReconnectTimer = null;
                this._connectWs();
              }, 5000);
              if (this._wsReconnectTimer.unref) this._wsReconnectTimer.unref();
            }
            return;
          }
          try { ws.send(JSON.stringify({ method: 'ping' })); } catch (_) {}
        }, 30_000);
        if (this._wsPingTimer.unref) this._wsPingTimer.unref();
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        this.lastWsMsg = Date.now();
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg?.channel === 'allMids' && msg?.data?.mids) {
            const mids = msg.data.mids;
            const changed = {};
            let count = 0;
            for (const [coin, rawPx] of Object.entries(mids)) {
              const px = parseFloat(rawPx);
              if (!Number.isFinite(px) || px <= 0) continue;
              const m = this.marketsById.get(coin);
              if (!m) continue;
              if (m.price !== px) {
                m.price = px;
                // Guard markPx against thin off-hours orderbook wicks (>5% from oracle)
                if (!m.oraclePx || Math.abs(px - m.oraclePx) / m.oraclePx <= 0.05) {
                  m.markPx = px;
                }
                m.change24h = px - m.prevDayPx;
                m.change24hPct = m.prevDayPx > 0 ? (m.change24h / m.prevDayPx) * 100 : 0;
                changed[coin] = px;
                count++;
              }
            }
            if (count > 0) {
              this.lastUpdated = Date.now();
              this._emit({ type: 'ticks', prices: changed, mode: this.mode, ts: this.lastUpdated });
            }
          }
        } catch (_) {}
      });

      ws.addEventListener('close', () => {
        if (this.ws !== ws) return;
        this.wsConnected = false;
        this.ws = null;
        if (this._wsPingTimer) {
          clearInterval(this._wsPingTimer);
          this._wsPingTimer = null;
        }
        if (!this._stopped && !this._wsReconnectTimer) {
          this._wsReconnectTimer = setTimeout(() => {
            this._wsReconnectTimer = null;
            this._connectWs();
          }, 5000);
          if (this._wsReconnectTimer.unref) this._wsReconnectTimer.unref();
        }
      });

      ws.addEventListener('error', () => {
        if (this.ws !== ws) return;
        this.wsConnected = false;
      });
    } catch (_) {
      this.wsConnected = false;
    }
  }

  getMarket(symbolOrTicker) {
    if (!symbolOrTicker) return null;
    const raw = String(symbolOrTicker).trim();
    const direct = this.marketsById.get(raw) || this.marketsByIdLower.get(raw.toLowerCase());
    if (direct) return direct;
    const upper = raw.toUpperCase();
    const canonical = CANONICAL_ALIAS[upper] || upper;
    return this.primaryByTicker.get(canonical) || this.primaryByTicker.get(upper) || null;
  }

  setTestPrice(symbolOrTicker, price) {
    const m = this.getMarket(symbolOrTicker);
    if (!m) return null;
    const px = Number(price);
    m.price = px;
    m.markPx = px;
    m.oraclePx = px;
    m.change24h = px - m.prevDayPx;
    m.change24hPct = m.prevDayPx > 0 ? (m.change24h / m.prevDayPx) * 100 : 0;
    this.lastUpdated = Date.now();
    return m;
  }

  listMarkets({ primaryOnly = true, categories = null } = {}) {
    let list = primaryOnly ? Array.from(this.primaryByTicker.values()) : Array.from(this.marketsById.values());
    if (Array.isArray(categories) && categories.length > 0) {
      const allowed = new Set(categories);
      list = list.filter((m) => allowed.has(m.category));
    }
    return list.sort((a, b) => b.dayNtlVlm - a.dayNtlVlm);
  }

  getBenchmarkPrice(symbol = 'SP500') {
    const aliases = [symbol, 'SP500', 'US500', 'USA500'];
    for (const a of aliases) {
      const m = this.getMarket(a);
      if (m && m.price > 0) return m.price;
    }
    return null;
  }

  _setCacheBounded(map, key, val, maxEntries) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > maxEntries) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }
  }

  async getCandles(symbolId, interval = '15m', barCount = 240) {
    const m = this.getMarket(symbolId);
    if (!m) return null; // Reject unvetted/crypto symbols cleanly
    const safeInterval = VALID_INTERVALS.has(interval) ? interval : '15m';
    const safeBars = Math.min(500, Math.max(60, Math.round(Number(barCount) || 240)));
    const coin = m.id;
    const key = `${coin}:${safeInterval}:${safeBars}`;
    const cached = this.candleCache.get(key);
    if (cached && Date.now() - cached.ts < 12_000) return cached.candles;

    const intervalMsMap = {
      '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': 3_600_000,
      '4h': 14_400_000, '1d': 86_400_000, '1w': 604_800_000,
    };
    const stepMs = intervalMsMap[safeInterval] || 900_000;
    const endTime = Date.now();
    const startTime = endTime - stepMs * safeBars;

    if (this.enableNetwork && this.mode === 'live') {
      try {
        const raw = await this.hlInfo({
          type: 'candleSnapshot',
          req: { coin, interval: safeInterval, startTime, endTime },
        });
        if (Array.isArray(raw) && raw.length > 0) {
          const candles = raw
            .map((c) => ({
              t: Number(c.t),
              o: parseFloat(c.o),
              h: parseFloat(c.h),
              l: parseFloat(c.l),
              c: parseFloat(c.c),
              v: parseFloat(c.v) || 0,
            }))
            .filter((c) => Number.isFinite(c.o) && Number.isFinite(c.c))
            .sort((a, b) => a.t - b.t);
          this._setCacheBounded(this.candleCache, key, { ts: Date.now(), candles }, 250);
          return candles;
        }
      } catch (_) {}
      // If live fetch transiently failed, prefer stale real book over synthetic levels
      if (cached?.book && (cached.book.bids?.length || cached.book.asks?.length)) return cached.book;
    }

    // Synthetic candle series anchored to current price when offline
    const basePx = m.price;
    const count = Math.min(240, safeBars);
    const synthStart = endTime - stepMs * (count - 1);
    const candles = [];
    let cur = basePx * 0.97;
    const drift = (basePx - cur) / count;
    for (let i = 0; i < count; i++) {
      const t = synthStart + i * stepMs;
      const open = cur;
      const shock = (Math.sin(i * 0.37) * 0.0035 + (Math.random() - 0.5) * 0.007) * open;
      const close = i === count - 1 ? basePx : Math.max(0.01, open + drift + shock);
      const high = Math.max(open, close) * (1 + Math.random() * 0.0025);
      const low = Math.min(open, close) * (1 - Math.random() * 0.0025);
      candles.push({
        t,
        o: Number(open.toFixed(4)),
        h: Number(high.toFixed(4)),
        l: Number(low.toFixed(4)),
        c: Number(close.toFixed(4)),
        v: Math.round(1000 + Math.random() * 15000),
      });
      cur = close;
    }
    this._setCacheBounded(this.candleCache, key, { ts: Date.now(), candles }, 250);
    return candles;
  }

  async getOrderBook(symbolId) {
    const m = this.getMarket(symbolId);
    if (!m) return null; // Reject unvetted/crypto symbols cleanly
    const coin = m.id;
    const cached = this.orderBookCache.get(coin);
    if (cached && Date.now() - cached.ts < 2_500) return cached.book;

    if (this.enableNetwork && this.mode === 'live') {
      try {
        const raw = await this.hlInfo({ type: 'l2Book', coin });
        if (raw && Array.isArray(raw.levels)) {
          const book = {
            bids: (raw.levels[0] || []).slice(0, 10).map((l) => ({ px: parseFloat(l.px), sz: parseFloat(l.sz) })),
            asks: (raw.levels[1] || []).slice(0, 10).map((l) => ({ px: parseFloat(l.px), sz: parseFloat(l.sz) })),
          };
          this._setCacheBounded(this.orderBookCache, coin, { ts: Date.now(), book }, 150);
          return book;
        }
      } catch (_) {}
      // If live fetch transiently failed, prefer stale real book over synthetic levels
      if (cached?.book && (cached.book.bids?.length || cached.book.asks?.length)) return cached.book;
    }
    const px = m.price;
    const spread = px * 0.0004;
    const bids = [];
    const asks = [];
    for (let i = 0; i < 8; i++) {
      bids.push({ px: Number((px - spread * (i + 0.5)).toFixed(px >= 100 ? 2 : 4)), sz: Number((50 + i * 24).toFixed(2)) });
      asks.push({ px: Number((px + spread * (i + 0.5)).toFixed(px >= 100 ? 2 : 4)), sz: Number((45 + i * 22).toFixed(2)) });
    }
    const book = { bids, asks };
    this._setCacheBounded(this.orderBookCache, coin, { ts: Date.now(), book }, 150);
    return book;
  }
}

module.exports = {
  MarketRelay,
  CURATED_ASSETS,
  CATEGORY_FEED_LABELS,
  normalizeSplitPrevDayPx,
  FALLBACK_SEED,
};
