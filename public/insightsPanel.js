/* MarketArena v2.0 — Live Stock Insights, Valuation & 24/7 Microstructure Stage
   Zero crypto-exchange branding; pulls curated intelligence + live price-adjusted stats */
(function (global) {
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function fmtPx(v) {
    if (!Number.isFinite(Number(v)) || Number(v) <= 0) return '—';
    const n = Number(v);
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: n >= 10 ? 2 : 3, maximumFractionDigits: n >= 10 ? 2 : 4 })}`;
  }
  function fmtPct(v) {
    if (!Number.isFinite(Number(v))) return '—';
    return `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(2)}%`;
  }
  function fmtCompact(v) {
    const n = Number(v || 0);
    if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
    return `$${n.toFixed(0)}`;
  }

  // Enriched classroom reference profiles for major US & Asian stocks not in vendor pre-IPO map
  const EXTRA_PROFILES = {
    NVDA: { sector: 'Technology', industry: 'Semiconductors & AI Compute', country: 'United States', exchange: 'NASDAQ', ceo: 'Jensen Huang', description: 'NVIDIA designs GPUs, accelerated computing systems, and CUDA/AI software platforms powering global AI datacenters, autonomous systems, and graphics.', keyDrivers: ['Datacenter AI training & inference GPU demand (Blackwell / Rubin architecture)', 'Hyperscaler capex cycles across US and global cloud providers', 'CUDA software moat & networking attach rates (InfiniBand / Spectrum-X)', 'Export controls and sovereign AI infrastructure expansion'] },
    AAPL: { sector: 'Technology', industry: 'Consumer Ecosystem & Services', country: 'United States', exchange: 'NASDAQ', ceo: 'Tim Cook', description: 'Apple designs consumer hardware (iPhone, Mac, iPad, Wearables) tightly integrated with high-margin recurring Services (App Store, iCloud, Apple Pay, TV+).', keyDrivers: ['Services revenue mix & gross margin expansion', 'Global iPhone upgrade cycle and on-device AI features', 'Greater China & India market share trajectory', 'Capital returns via share buybacks and dividends'] },
    MSFT: { sector: 'Technology', industry: 'Enterprise Cloud & AI Software', country: 'United States', exchange: 'NASDAQ', ceo: 'Satya Nadella', description: 'Microsoft leads enterprise cloud infrastructure (Azure), productivity software (Microsoft 365 + Copilot), developer platforms (GitHub), and gaming.', keyDrivers: ['Azure cloud growth and AI workload contribution', 'Microsoft 365 Copilot enterprise seat monetization', 'Capital expenditure ROI on AI datacenter capacity', 'Enterprise IT budget durability'] },
    TSLA: { sector: 'Consumer Discretionary', industry: 'EVs, Energy Storage & Autonomy', country: 'United States', exchange: 'NASDAQ', ceo: 'Elon Musk', description: 'Tesla manufactures electric vehicles, grid-scale Megapack energy storage, solar products, and develops Full Self-Driving (FSD) autonomy and Optimus robotics.', keyDrivers: ['Automotive gross margin vs. global EV pricing competition', 'Megapack utility-scale energy storage deployment growth', 'FSD software attach rates and Robotaxi regulatory milestones', 'China & European delivery volumes'] },
    BABA: { sector: 'Consumer & Cloud', industry: 'E-Commerce & Cloud Intelligence', country: 'China', exchange: 'NYSE / HKEX', ceo: 'Eddie Wu', description: 'Alibaba Group operates Taobao and Tmall e-commerce marketplaces in China, Alibaba International Digital Commerce, Cainiao logistics, and Alibaba Cloud (Qwen AI).', keyDrivers: ['Alibaba Cloud AI workload acceleration & Qwen enterprise adoption', 'Domestic GMV and customer management revenue (CMR) take-rate stability', 'International commerce scaling and unit economics', 'Share repurchase program and capital allocation'] },
    TCNT: { sector: 'Communication Services', industry: 'Social Ecosystem, Gaming & FinTech', country: 'China', exchange: 'HKEX', ceo: 'Pony Ma', description: 'Tencent operates WeChat/Weixin super-app, global gaming studios, Tencent Cloud, and digital payments/FinTech across China and international markets.', keyDrivers: ['Domestic & international flagship gaming pipeline', 'Weixin Video Accounts advertising monetization & AI ad targeting', 'FinTech & Business Services margin expansion', 'Disciplined cost control and shareholder buybacks'] },
    TSM: { sector: 'Technology', industry: 'Semiconductor Foundry', country: 'Taiwan', exchange: 'NYSE / TWSE', ceo: 'C.C. Wei', description: 'TSMC is the world’s largest dedicated semiconductor foundry, fabricating leading-edge 3nm/2nm AI accelerators and mobile processors for NVIDIA, Apple, AMD, and Qualcomm.', keyDrivers: ['Leading-edge N3/N2 wafer pricing power and CoWoS advanced packaging capacity', 'Global AI chip demand from hyperscalers and fabless leaders', 'Gross margin resilience across overseas fab ramp-up (US, Japan, Germany)', 'Semiconductor inventory cycle recovery in smartphones and PCs'] },
    SP500: { sector: 'Broad Market Index', industry: 'US Large-Cap Equities (500 Companies)', country: 'United States', exchange: 'Index Benchmark', ceo: 'S&P Dow Jones Indices', description: 'The S&P 500 tracks 500 leading US publicly traded companies weighted by float-adjusted market capitalization — the primary global equity performance benchmark.', keyDrivers: ['US corporate earnings growth and profit margins', 'Federal Reserve interest rate trajectory and inflation data', 'Mega-cap technology concentration vs. broader sector breadth', 'Global liquidity and Treasury yield movements'] },
  };

  async function renderInsightsStage(market, candles, game) {
    if (!market) return;
    const ticker = market.ticker.toUpperCase();
    const vendorProfile = global.HS?.getCuratedProfile?.(ticker) || null;
    const extra = EXTRA_PROFILES[ticker] || null;
    const profile = vendorProfile || extra || {
      sector: market.category === 'index' ? 'Market Index / ETF' : market.category === 'macro' ? 'Macro & Commodities' : 'Global Equities',
      industry: market.region === 'asia' ? 'Asia-Pacific Market' : 'Global Tracked Equity',
      country: market.region === 'asia' ? 'Asia-Pacific' : 'Global',
      exchange: '24/7 Reference Feed',
      description: `${market.companyName} (${ticker}) is tracked 24/7 in MarketArena for educational simulation, allowing students across Asia and global time zones to analyze price action, manage margin risk, and document investment theses during normal waking hours.`,
      keyDrivers: [
        'Quarterly earnings surprises, revenue growth, and forward management guidance',
        'Sector valuation multiples relative to historical averages and peer group',
        'Macroeconomic rates, FX moves, and regional capital flows',
        'Position sizing, stop-loss discipline, and funding-rate carry cost',
      ],
    };

    // Compute live analytics from available candles (52w/window high-low, realized vol, momentum)
    let hi = market.price, lo = market.price, volAnn = null, retWindow = null;
    if (Array.isArray(candles) && candles.length > 5) {
      hi = Math.max(...candles.map((c) => c.h));
      lo = Math.min(...candles.map((c) => c.l));
      const first = candles[0].c;
      if (first > 0) retWindow = ((market.price - first) / first) * 100;
      const rets = [];
      for (let i = 1; i < candles.length; i++) {
        if (candles[i - 1].c > 0) rets.push(Math.log(candles[i].c / candles[i - 1].c));
      }
      if (rets.length > 5) {
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const v = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
        volAnn = Math.sqrt(v) * Math.sqrt(252) * 100;
      }
    }

    document.getElementById('insTicker').textContent = ticker;
    document.getElementById('insCompany').textContent = profile.companyName || market.companyName;
    document.getElementById('insCatBadge').textContent = market.category.toUpperCase();
    document.getElementById('insSectorBadge').textContent = profile.sector || market.category;
    document.getElementById('insCountryBadge').textContent = profile.country || (market.region === 'asia' ? 'Asia-Pacific' : 'Global');
    document.getElementById('insLivePx').textContent = fmtPx(market.price);
    const chgEl = document.getElementById('insLiveChg');
    chgEl.textContent = `${market.change24h >= 0 ? '+' : ''}${market.change24h.toFixed(2)} (${fmtPct(market.change24hPct)})`;
    chgEl.className = `big-change ${market.change24hPct >= 0 ? 'pos-val' : 'neg-val'}`;

    const oraclePx = market.oraclePx || market.price;
    const basisBps = oraclePx > 0 ? ((market.price - oraclePx) / oraclePx) * 10000 : 0;
    const annFund = (Number(market.funding || 0) * 24 * 365 * 100).toFixed(2);
    const gameMaxLev = game ? Math.min(game.maxLeverage, market.maxLeverage || 20) : market.maxLeverage || 5;

    document.getElementById('insMetricsGrid').innerHTML = [
      ['Live Mark Price', fmtPx(market.markPx || market.price), '24/7 continuous mark'],
      ['Oracle Reference', fmtPx(oraclePx), `Basis: ${basisBps >= 0 ? '+' : ''}${basisBps.toFixed(1)} bps`],
      ['24h Trading Volume', fmtCompact(market.dayNtlVlm), 'Tracked 24/7 liquidity'],
      ['Open Interest', fmtCompact(market.openInterestUsd || market.dayNtlVlm * 0.3), 'Active contract depth'],
      ['1h Funding Rate', `${(Number(market.funding || 0) * 100).toFixed(4)}%`, `Ann: ${annFund}% (${Number(market.funding || 0) >= 0 ? 'Longs pay' : 'Shorts pay'})`],
      ['Game Max Leverage', `${gameMaxLev}×`, `Venue cap: ${market.maxLeverage || 10}×`],
      ['Chart Window Return', retWindow != null ? fmtPct(retWindow) : '—', `${candles?.length || 0} bars analyzed`],
      ['Realized Volatility', volAnn != null ? `${volAnn.toFixed(1)}%` : '—', 'Annualized bar volatility'],
    ]
      .map(([k, v, sub]) => `<div class="val-card"><span>${esc(k)}</span><strong>${esc(v)}</strong><small>${esc(sub)}</small></div>`)
      .join('');

    // Range bar
    const span = Math.max(1e-6, hi - lo);
    const pctPos = Math.max(0, Math.min(100, ((market.price - lo) / span) * 100));
    document.getElementById('insRangeLow').textContent = fmtPx(lo);
    document.getElementById('insRangeHigh').textContent = fmtPx(hi);
    document.getElementById('insRangeStatus').textContent = `${pctPos.toFixed(0)}% of current chart range`;
    document.getElementById('insRangeFill').style.width = `${pctPos}%`;
    document.getElementById('insRangePin').style.left = `${pctPos}%`;

    // Profile & Drivers
    document.getElementById('insDesc').textContent = profile.description || '';
    const metaPairs = [
      ['Sector', profile.sector || '—'],
      ['Industry', profile.industry || '—'],
      ['Region / Country', profile.country || '—'],
      ['Reference Exchange', profile.exchange || '24/7 Feed'],
      ...(profile.ceo ? [['Leadership', profile.ceo]] : []),
      ...(profile.refValuation ? [['Reference Valuation', profile.refValuation]] : []),
    ];
    document.getElementById('insMetaGrid').innerHTML = metaPairs
      .map(([k, v]) => `<div class="rule-box"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join('');

    const drivers = profile.keyDrivers || [];
    document.getElementById('insDriversList').innerHTML = drivers.map((d) => `<li>${esc(d)}</li>`).join('');
  }

  global.MAInsightsPanel = { renderInsightsStage };
})(window);
