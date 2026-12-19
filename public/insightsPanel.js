/* MarketArena v2.0 | Live Stock Insights, Valuation & 24/7 Microstructure Stage
   Zero crypto-exchange branding; accurate timeframe-adjusted volatility + curated classroom profiles */
(function (global) {
  const NO_USD_PREFIX = new Set(['JPY', 'JP225', 'JPN225', 'KR200', 'NIFTY']);

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function fmtPx(v, ticker = '') {
    if (!Number.isFinite(Number(v)) || Number(v) <= 0) return '--';
    const n = Number(v);
    const prefix = NO_USD_PREFIX.has(String(ticker || '').toUpperCase()) ? '' : '$';
    return `${prefix}${n.toLocaleString('en-US', { minimumFractionDigits: n >= 10 ? 2 : 3, maximumFractionDigits: n >= 10 ? 2 : 4 })}`;
  }
  function fmtPct(v) {
    if (!Number.isFinite(Number(v))) return '--';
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

  // Enriched classroom reference profiles for major US, Asian, Index, Macro & Pre-IPO instruments
  const CURATED_PROFILES = {
    NVDA: { sector: 'Technology', industry: 'Semiconductors & AI Compute', country: 'United States', exchange: 'NASDAQ', ceo: 'Jensen Huang', description: 'NVIDIA designs GPUs, accelerated computing systems, and CUDA/AI software platforms powering global AI datacenters, autonomous systems, and graphics.', keyDrivers: ['Datacenter AI training & inference GPU demand (Blackwell / Rubin architecture)', 'Hyperscaler capex cycles across US and global cloud providers', 'CUDA software moat & networking attach rates (InfiniBand / Spectrum-X)', 'Export controls and sovereign AI infrastructure expansion'] },
    AAPL: { sector: 'Technology', industry: 'Consumer Ecosystem & Services', country: 'United States', exchange: 'NASDAQ', ceo: 'Tim Cook', description: 'Apple designs consumer hardware (iPhone, Mac, iPad, Wearables) tightly integrated with high-margin recurring Services (App Store, iCloud, Apple Pay, TV+).', keyDrivers: ['Services revenue mix & gross margin expansion', 'Global iPhone upgrade cycle and on-device AI features', 'Greater China & India market share trajectory', 'Capital returns via share buybacks and dividends'] },
    MSFT: { sector: 'Technology', industry: 'Enterprise Cloud & AI Software', country: 'United States', exchange: 'NASDAQ', ceo: 'Satya Nadella', description: 'Microsoft leads enterprise cloud infrastructure (Azure), productivity software (Microsoft 365 + Copilot), developer platforms (GitHub), and gaming.', keyDrivers: ['Azure cloud growth and AI workload contribution', 'Microsoft 365 Copilot enterprise seat monetization', 'Capital expenditure ROI on AI datacenter capacity', 'Enterprise IT budget durability'] },
    AMZN: { sector: 'Consumer & Cloud', industry: 'E-Commerce, Cloud (AWS) & Digital Ads', country: 'United States', exchange: 'NASDAQ', ceo: 'Andy Jassy', description: 'Amazon operates the leading global e-commerce logistics network, Amazon Web Services (AWS) cloud infrastructure, and a fast-growing retail advertising business.', keyDrivers: ['AWS cloud revenue re-acceleration & custom AI silicon (Trainium)', 'North America & International retail operating margin expansion', 'High-margin Prime Video and sponsored-listing ad growth', 'Fulfillment automation and regionalized delivery costs'] },
    GOOGL: { sector: 'Communication Services', industry: 'Search, Digital Video & Cloud AI', country: 'United States', exchange: 'NASDAQ', ceo: 'Sundar Pichai', description: 'Alphabet owns Google Search, YouTube, Android, Google Cloud, Waymo autonomous vehicles, and DeepMind AI research.', keyDrivers: ['Search & YouTube advertising monetization alongside AI Overviews', 'Google Cloud margin expansion and enterprise AI workloads', 'Antitrust regulatory remedies and distribution agreements', 'Waymo commercial robotaxi scaling and capex discipline'] },
    META: { sector: 'Communication Services', industry: 'Social Platforms & AI Advertising', country: 'United States', exchange: 'NASDAQ', ceo: 'Mark Zuckerberg', description: 'Meta operates Facebook, Instagram, WhatsApp, and Threads, monetizing global social engagement through AI-driven performance advertising.', keyDrivers: ['Ad impression volume & AI-targeted average price per ad', 'Reels and WhatsApp Business messaging monetization', 'AI datacenter capex vs. free cash flow generation', 'Reality Labs operating losses and AR/AI glasses adoption'] },
    TSLA: { sector: 'Consumer Discretionary', industry: 'EVs, Energy Storage & Autonomy', country: 'United States', exchange: 'NASDAQ', ceo: 'Elon Musk', description: 'Tesla manufactures electric vehicles, grid-scale Megapack energy storage, solar products, and develops Full Self-Driving (FSD) autonomy and Optimus robotics.', keyDrivers: ['Automotive gross margin vs. global EV pricing competition', 'Megapack utility-scale energy storage deployment growth', 'FSD software attach rates and Robotaxi regulatory milestones', 'China & European delivery volumes'] },
    AMD: { sector: 'Technology', industry: 'Semiconductors (CPUs & AI GPUs)', country: 'United States', exchange: 'NASDAQ', ceo: 'Lisa Su', description: 'AMD designs high-performance server CPUs (EPYC), datacenter AI accelerators (Instinct MI-series), PC processors (Ryzen), and adaptive SoCs.', keyDrivers: ['Instinct datacenter AI GPU adoption at hyperscalers', 'EPYC server CPU market share gains vs. Intel', 'Embedded & gaming segment cycle recovery', 'Foundry capacity allocation at TSMC'] },
    AVGO: { sector: 'Technology', industry: 'Custom AI Silicon & Infrastructure Software', country: 'United States', exchange: 'NASDAQ', ceo: 'Hock Tan', description: 'Broadcom builds custom AI accelerators (XPUs) for hyperscalers, high-speed datacenter networking chips, and enterprise virtualization software (VMware).', keyDrivers: ['Custom AI XPU design wins and ramp schedules', 'Ethernet AI cluster networking demand (Tomahawk/Jericho)', 'VMware subscription conversion and operating margin synergy', 'Free cash flow and dividend growth'] },
    PLTR: { sector: 'Technology', industry: 'Enterprise AI & Defense Analytics', country: 'United States', exchange: 'NASDAQ', ceo: 'Alex Karp', description: 'Palantir builds Foundry, Gotham, and AIP software platforms enabling governments and enterprises to operationalize complex data and AI workflows.', keyDrivers: ['US commercial AIP bootcamp-to-contract conversion velocity', 'Government & defense AI modernization budgets', 'Rule-of-40 growth + GAAP operating margin sustainability', 'Valuation multiple sensitivity to growth deceleration'] },
    BABA: { sector: 'Consumer & Cloud', industry: 'E-Commerce & Cloud Intelligence', country: 'China', exchange: 'NYSE / HKEX', ceo: 'Eddie Wu', description: 'Alibaba Group operates Taobao and Tmall e-commerce marketplaces in China, Alibaba International Digital Commerce, Cainiao logistics, and Alibaba Cloud (Qwen AI).', keyDrivers: ['Alibaba Cloud AI workload acceleration & Qwen enterprise adoption', 'Domestic GMV and customer management revenue (CMR) take-rate stability', 'International commerce scaling and unit economics', 'Share repurchase program and capital allocation'] },
    TCNT: { sector: 'Communication Services', industry: 'Social Ecosystem, Gaming & FinTech', country: 'China', exchange: 'HKEX', ceo: 'Pony Ma', description: 'Tencent operates WeChat/Weixin super-app, global gaming studios, Tencent Cloud, and digital payments/FinTech across China and international markets.', keyDrivers: ['Domestic & international flagship gaming pipeline', 'Weixin Video Accounts advertising monetization & AI ad targeting', 'FinTech & Business Services margin expansion', 'Disciplined cost control and shareholder buybacks'] },
    TSM: { sector: 'Technology', industry: 'Semiconductor Foundry', country: 'Taiwan', exchange: 'NYSE / TWSE', ceo: 'C.C. Wei', description: 'TSMC is the world’s largest dedicated semiconductor foundry, fabricating leading-edge 3nm/2nm AI accelerators and mobile processors for NVIDIA, Apple, AMD, and Qualcomm.', keyDrivers: ['Leading-edge N3/N2 wafer pricing power and CoWoS advanced packaging capacity', 'Global AI chip demand from hyperscalers and fabless leaders', 'Gross margin resilience across overseas fab ramp-up (US, Japan, Germany)', 'Semiconductor inventory cycle recovery in smartphones and PCs'] },
    SMSN: { sector: 'Technology', industry: 'Memory Semiconductors & Consumer Electronics', country: 'South Korea', exchange: 'KRX', ceo: 'Jun Young-hyun', description: 'Samsung Electronics is a global leader in DRAM/NAND memory, smartphone hardware (Galaxy), displays, and contract semiconductor foundry.', keyDrivers: ['HBM (High-Bandwidth Memory) qualification and AI datacenter share', 'DRAM & NAND memory pricing cycle and wafer inventory levels', 'Foundry yield competitiveness at 2nm/3nm nodes', 'KRW/USD exchange rate and smartphone margins'] },
    SKHX: { sector: 'Technology', industry: 'AI Memory (HBM & DRAM)', country: 'South Korea', exchange: 'KRX', ceo: 'Kwak Noh-jung', description: 'SK Hynix is the leading supplier of High-Bandwidth Memory (HBM3E/HBM4) paired with leading AI accelerators, alongside enterprise DRAM and NAND.', keyDrivers: ['HBM supply contracts and pricing power with AI GPU leaders', 'Next-generation HBM4 yield ramp and capex intensity', 'Conventional DRAM and enterprise SSD demand cycles', 'South Korea semiconductor export trends'] },
    CATL: { sector: 'Industrials', industry: 'EV & Energy Storage Batteries', country: 'China', exchange: 'SZSE', ceo: 'Robin Zeng', description: 'Contemporary Amperex Technology (CATL) is the world’s largest lithium-ion battery manufacturer for electric vehicles and utility-scale energy storage.', keyDrivers: ['Global EV battery market share across China and Europe', 'Utility-scale energy storage system (ESS) shipment growth', 'Lithium carbonate input cost trends and gross margin per GWh', 'Next-generation sodium-ion and solid-state battery commercialization'] },
    UNITREE: { sector: 'Industrials & Robotics', industry: 'Humanoid & Quadruped Robotics', country: 'China', exchange: 'SSE STAR (688836)', ceo: 'Wang Xingxing', description: 'Unitree Robotics (Hangzhou Yushu Technology) designs and manufactures humanoid and quadruped robots, actuator systems, and embodied AI platforms. Listed on the Shanghai STAR Market in August 2026.', keyDrivers: ['Commercial humanoid and industrial quadruped unit shipment growth', 'Actuator, motor, and sensor BOM cost reduction at scale', 'Embodied AI software partnerships and enterprise deployment', 'R&D investment cadence vs. gross margin progression'] },
    MINIMAX: { sector: 'Technology', industry: 'Foundation & Multimodal AI', country: 'China', exchange: 'HKEX (00100.HK)', ceo: 'Yan Junjie', description: 'MiniMax Group develops multimodal foundation models and consumer/enterprise AI applications including Hailuo AI, Talkie, and the MiniMax M-series models. Listed on the Hong Kong Stock Exchange in January 2026.', keyDrivers: ['Global consumer app monetization (Hailuo AI, Talkie) and retention', 'Enterprise API adoption for multimodal text, audio, and video models', 'Inference cost efficiency vs. compute infrastructure spend', 'Competitive positioning among Chinese and global foundation model labs'] },
    ZHIPU: { sector: 'Technology', industry: 'Foundation AI & Enterprise Models', country: 'China', exchange: 'HKEX (2513.HK)', ceo: 'Zhang Peng', description: 'Zhipu AI (Z.AI Co., Ltd.) builds the GLM series of large language and agentic models for enterprise, developer, and public-sector deployments. Listed on the Hong Kong Stock Exchange in January 2026.', keyDrivers: ['Enterprise and government GLM model deployment contracts', 'API usage volume and developer ecosystem growth', 'Compute efficiency and domestic AI chip optimization', 'Path from high R&D spend toward operating leverage'] },
    CBRS: { sector: 'Technology', industry: 'AI Semiconductors & Wafer-Scale Compute', country: 'United States', exchange: 'NASDAQ (CBRS)', ceo: 'Andrew Feldman', description: 'Cerebras Systems builds wafer-scale AI processors (WSE) and high-speed inference cloud systems for enterprise and sovereign AI workloads. Listed on Nasdaq in May 2026.', keyDrivers: ['High-speed AI inference cloud revenue growth', 'Customer diversification across hyperscalers and sovereign AI', 'Next-generation wafer-scale chip yield and foundry capacity at TSMC', 'Gross margin expansion across hardware systems vs. cloud inference'] },
    SP500: { sector: 'Broad Market Index', industry: 'US Large-Cap Equities (500 Companies)', country: 'United States', exchange: 'Index Benchmark', ceo: 'S&P Dow Jones Indices', description: 'The S&P 500 tracks 500 leading US publicly traded companies weighted by float-adjusted market capitalization, serving as the primary global equity benchmark.', keyDrivers: ['US corporate earnings growth and profit margins', 'Federal Reserve interest rate trajectory and inflation data', 'Mega-cap technology concentration vs. broader sector breadth', 'Global liquidity and Treasury yield movements'] },
    USA100: { sector: 'Broad Market Index', industry: 'US Large-Cap Technology & Growth (100 Companies)', country: 'United States', exchange: 'NASDAQ Index', description: 'Tracks the 100 largest non-financial companies listed on NASDAQ, heavily weighted toward mega-cap technology, semiconductors, and cloud software.', keyDrivers: ['Mega-cap tech earnings beats and AI capex trajectories', 'Long-duration equity sensitivity to 10-year US Treasury yields', 'Semiconductor and software sector rotation', 'Index concentration among top 10 constituents'] },
    JP225: { sector: 'Asia-Pacific Index', industry: 'Japanese Blue-Chip Equities (225 Companies)', country: 'Japan', exchange: 'Tokyo Stock Exchange', description: 'The Nikkei 225 is a price-weighted index of 225 leading Japanese equities across exporters, robotics, semiconductors, and financials.', keyDrivers: ['USD/JPY currency moves impacting Japanese exporter earnings', 'Bank of Japan interest rate normalization policy', 'Tokyo Stock Exchange corporate governance & buyback reforms', 'Global industrial and semiconductor capital spending'] },
    KR200: { sector: 'Asia-Pacific Index', industry: 'South Korean Large-Cap Equities (200 Companies)', country: 'South Korea', exchange: 'Korea Exchange', description: 'The KOSPI 200 tracks the 200 largest South Korean stocks, heavily anchored by memory semiconductors (Samsung, SK Hynix), autos, and battery supply chains.', keyDrivers: ['Global HBM and memory semiconductor export cycles', 'KRW/USD exchange rate and foreign institutional flows', 'Corporate Value-Up governance reforms in Korea', 'Global EV and industrial export demand'] },
    KWEB: { sector: 'Asia-Pacific ETF', industry: 'China Internet & E-Commerce Basket', country: 'China', exchange: 'NYSE Arca', description: 'Tracks overseas-listed Chinese internet leaders including Tencent, Alibaba, PDD, Meituan, JD.com, and Baidu.', keyDrivers: ['China domestic consumption & fiscal/monetary stimulus signals', 'Platform e-commerce competition and take-rate stabilization', 'Cloud & domestic AI monetization across Chinese tech leaders', 'Global emerging-market allocation flows and USD/CNH moves'] },
    GOLD: { sector: 'Macro & Commodities', industry: 'Precious Metals Spot Benchmark', country: 'Global', exchange: '24/7 Spot Benchmark', description: 'Gold serves as a global monetary reserve asset, inflation hedge, and geopolitical safe haven actively traded across Asian, European, and US sessions.', keyDrivers: ['US real interest rates (TIPS yields) and Federal Reserve policy', 'Central bank physical reserve accumulation (especially APAC/EM)', 'US Dollar Index (DXY) strength or weakness', 'Geopolitical risk and sovereign fiscal deficits'] },
    CL: { sector: 'Macro & Commodities', industry: 'WTI Crude Oil Benchmark', country: 'Global', exchange: '24/7 Energy Benchmark', description: 'West Texas Intermediate (WTI) crude oil is a primary global energy pricing benchmark sensitive to supply quotas, inventories, and industrial growth.', keyDrivers: ['OPEC+ production quotas and spare capacity decisions', 'US shale output and weekly EIA crude inventory builds/draws', 'Global manufacturing PMI and China/India refinery demand', 'Middle East & shipping-lane geopolitical supply risks'] },
    JPY: { sector: 'Macro & FX', industry: 'USD / JPY Currency Pair', country: 'Japan / Global', exchange: '24/7 FX Benchmark', description: 'USD/JPY measures Japanese Yen per US Dollar, a key macro indicator for Asia-Pacific equities, carry trades, and global liquidity.', keyDrivers: ['US-Japan 10-year sovereign yield spread', 'Bank of Japan monetary policy shifts and FX intervention risk', 'Global carry-trade positioning and risk-off unwinds', 'Japan wage growth and domestic inflation prints'] },
    OPENAI: { sector: 'Private Benchmark', industry: 'Frontier AI Research & Enterprise Models', country: 'United States', exchange: 'Pre-IPO Valuation Benchmark', description: 'Simulated educational benchmark tracking private valuation sentiment for OpenAI (ChatGPT, enterprise APIs, and frontier reasoning models). Confidential S-1 filed, targeting a public debut in 2027.', keyDrivers: ['Annualized recurring revenue (ARR) across consumer & enterprise tiers', 'Compute infrastructure scaling and inference cost reductions', 'Competitive pace against rival frontier AI labs', 'Expected 2027 IPO timing and corporate structure milestones'] },
    SPACEX: { sector: 'Aerospace & Telecom', industry: 'Orbital Launch & Satellite Broadband (Starlink)', country: 'United States', exchange: 'NASDAQ (SPCX)', ceo: 'Elon Musk', description: 'Space Exploration Technologies Corp. (SpaceX) operates the Falcon launch fleet, Starship heavy-lift program, and Starlink global satellite broadband network. Listed on Nasdaq in June 2026.', keyDrivers: ['Starlink global subscriber growth and enterprise/aviation contracts', 'Starship orbital launch cadence and payload cost per kg', 'Government & commercial launch backlog market share', 'Free cash flow generation vs. orbital infrastructure capex'] },
    ANTHROPIC: { sector: 'Technology', industry: 'Frontier AI & Enterprise Models', country: 'United States', exchange: 'NASDAQ (ANT)', ceo: 'Dario Amodei', description: 'Anthropic, PBC develops the Claude family of frontier AI models, developer coding tools, and enterprise agent platforms. Listed on the Nasdaq Global Select Market in November 2026.', keyDrivers: ['Enterprise API and coding-assistant revenue growth', 'Strategic cloud distribution partnerships (AWS Bedrock, Google Cloud Vertex)', 'Model benchmark leadership and inference efficiency', 'Gross margin progression vs. frontier training compute spend'] },
  };

  function computeAnnualizedVolatility(candles) {
    if (!Array.isArray(candles) || candles.length < 6) return null;
    const dts = [];
    const rets = [];
    for (let i = 1; i < candles.length; i++) {
      const dt = Number(candles[i].t) - Number(candles[i - 1].t);
      if (dt > 0) dts.push(dt);
      if (candles[i - 1].c > 0 && candles[i].c > 0) {
        rets.push(Math.log(candles[i].c / candles[i - 1].c));
      }
    }
    if (rets.length < 5 || dts.length === 0) return null;
    dts.sort((a, b) => a - b);
    const medianDtMs = dts[Math.floor(dts.length / 2)];
    const barsPerYear =
      medianDtMs >= 80_000_000 && medianDtMs <= 95_000_000
        ? 252
        : (365.25 * 86_400_000) / Math.max(60_000, medianDtMs);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
    return Math.sqrt(variance) * Math.sqrt(barsPerYear) * 100;
  }

  let _lastRenderedKey = '';

  function updateInsightsLivePriceOnly(market) {
    if (!market) return;
    const ticker = market.ticker.toUpperCase();
    const pxEl = document.getElementById('insLivePx');
    const chgEl = document.getElementById('insLiveChg');
    if (pxEl) pxEl.textContent = fmtPx(market.price, ticker);
    if (chgEl) {
      chgEl.textContent = `${market.change24h >= 0 ? '+' : ''}${market.change24h.toFixed(2)} (${fmtPct(market.change24hPct)})`;
      chgEl.className = `big-change ${market.change24hPct >= 0 ? 'pos-val' : 'neg-val'}`;
    }
  }

  async function renderInsightsStage(market, candles, game, { force = false } = {}) {
    if (!market) return;
    const ticker = market.ticker.toUpperCase();
    const key = `${market.id}:${candles?.length || 0}:${candles?.[candles.length - 1]?.t || 0}:${game?.id || ''}:${game?.maxLeverage || ''}`;
    if (!force && key === _lastRenderedKey) {
      updateInsightsLivePriceOnly(market);
      return;
    }
    _lastRenderedKey = key;

    const profile = CURATED_PROFILES[ticker] || {
      sector: market.category === 'index' ? 'Market Index / ETF' : market.category === 'macro' ? 'Macro & Commodities' : market.category === 'preipo' ? 'Private Valuation Benchmark' : 'Global Equities',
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

    let hi = market.price, lo = market.price, retWindow = null;
    if (Array.isArray(candles) && candles.length > 5) {
      hi = Math.max(market.price, ...candles.map((c) => c.h));
      lo = Math.min(market.price, ...candles.map((c) => c.l));
      const first = candles[0].c;
      if (first > 0) retWindow = ((market.price - first) / first) * 100;
    }
    const volAnn = computeAnnualizedVolatility(candles);

    document.getElementById('insTicker').textContent = ticker;
    document.getElementById('insCompany').textContent = profile.companyName || market.companyName;
    document.getElementById('insCatBadge').textContent = market.category.toUpperCase();
    document.getElementById('insSectorBadge').textContent = profile.sector || market.category;
    document.getElementById('insCountryBadge').textContent = profile.country || (market.region === 'asia' ? 'Asia-Pacific' : 'Global');
    updateInsightsLivePriceOnly(market);

    const refPx = market.oraclePx || market.price;
    const basisBps = refPx > 0 ? ((market.price - refPx) / refPx) * 10000 : 0;
    const annFund = (Number(market.funding || 0) * 24 * 365 * 100).toFixed(2);
    const gameMaxLev = game ? Math.min(game.maxLeverage, market.maxLeverage || 20) : market.maxLeverage || 5;

    document.getElementById('insMetricsGrid').innerHTML = [
      ['Live Mark Price', fmtPx(market.markPx || market.price, ticker), '24/7 continuous mark'],
      ['Reference Price', fmtPx(refPx, ticker), `Spread: ${basisBps >= 0 ? '+' : ''}${basisBps.toFixed(1)} bps`],
      ['24h Trading Volume', fmtCompact(market.dayNtlVlm), 'Tracked 24/7 liquidity'],
      ['Open Interest', fmtCompact(market.openInterestUsd || market.dayNtlVlm * 0.3), 'Active contract depth'],
      ['1h Funding Rate', `${(Number(market.funding || 0) * 100).toFixed(4)}%`, `Ann: ${annFund}% (${Number(market.funding || 0) >= 0 ? 'Longs pay' : 'Shorts pay'})`],
      ['Game Max Leverage', `${gameMaxLev}×`, `Asset max: ${market.maxLeverage || 10}×`],
      ['Chart Window Return', retWindow != null ? fmtPct(retWindow) : '--', `${candles?.length || 0} bars analyzed`],
      ['Realized Volatility', volAnn != null ? `${volAnn.toFixed(1)}%` : '--', 'Annualized (bar-adjusted)'],
    ]
      .map(([k, v, sub]) => `<div class="val-card"><span>${esc(k)}</span><strong>${esc(v)}</strong><small>${esc(sub)}</small></div>`)
      .join('');

    const span = Math.max(1e-6, hi - lo);
    const pctPos = Math.max(0, Math.min(100, ((market.price - lo) / span) * 100));
    document.getElementById('insRangeLow').textContent = fmtPx(lo, ticker);
    document.getElementById('insRangeHigh').textContent = fmtPx(hi, ticker);
    document.getElementById('insRangeStatus').textContent = `${pctPos.toFixed(0)}% of current chart range`;
    document.getElementById('insRangeFill').style.width = `${pctPos}%`;
    document.getElementById('insRangePin').style.left = `${pctPos}%`;

    document.getElementById('insDesc').textContent = profile.description || '';
    const metaPairs = [
      ['Sector', profile.sector || '--'],
      ['Industry', profile.industry || '--'],
      ['Region / Country', profile.country || '--'],
      ['Reference Exchange', profile.exchange || '24/7 Feed'],
      ...(profile.ceo ? [['Leadership', profile.ceo]] : []),
    ];
    document.getElementById('insMetaGrid').innerHTML = metaPairs
      .map(([k, v]) => `<div class="rule-box"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join('');

    const drivers = profile.keyDrivers || [];
    document.getElementById('insDriversList').innerHTML = drivers.map((d) => `<li>${esc(d)}</li>`).join('');
  }

  global.MAInsightsPanel = { renderInsightsStage, updateInsightsLivePriceOnly };
})(window);
