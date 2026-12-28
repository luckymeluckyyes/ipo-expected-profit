const cheerio = require('cheerio');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function cleanText(str) {
  return (str || '').replace(/\s+/g, ' ').trim();
}

function parseNumber(str) {
  if (!str) return null;
  const normalized = str.replace(/,/g, '').replace(/−/g, '-');
  const m = normalized.match(/[+-]?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

function parseUpperPrice(priceBand) {
  if (!priceBand) return null;
  const cleaned = priceBand.replace(/,/g, '');
  const nums = cleaned.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length === 0) return null;
  return parseFloat(nums[nums.length - 1]);
}

function parseGmpCell(gmpText, upperPrice) {
  const text = cleanText(gmpText).replace(/−/g, '-');
  let gmpAmount = 0;
  let gmpPercent = 0;

  const rupeeMatch = text.match(/([+-]?\s*₹\s*\d+(?:\.\d+)?)/);
  const pctMatch = text.match(/([+-]?\s*\d+(?:\.\d+)?)\s*%/);

  if (rupeeMatch) {
    gmpAmount = parseFloat(rupeeMatch[1].replace(/[₹\s]/g, '')) || 0;
  }
  if (pctMatch) {
    gmpPercent = parseFloat(pctMatch[1].replace(/\s/g, '')) || 0;
  } else if (upperPrice && upperPrice > 0 && gmpAmount !== 0) {
    gmpPercent = Number(((gmpAmount / upperPrice) * 100).toFixed(1));
  }

  return { gmpAmount, gmpPercent, rawGmp: text };
}

function splitCompanyAndExchange(rawName, defaultBoard) {
  const text = cleanText(rawName);
  const exchanges = ['BSE & NSE', 'NSE & BSE', 'NSE Emerge', 'BSE SME', 'NSE SME', 'NSE', 'BSE'];
  for (const ex of exchanges) {
    if (text.endsWith(' ' + ex)) {
      return {
        name: text.slice(0, -(ex.length + 1)).trim(),
        exchange: ex,
      };
    }
  }
  return { name: text, exchange: defaultBoard };
}

function normalizeName(name) {
  return cleanText(name)
    .toLowerCase()
    .replace(/\b(ltd|limited|ipo|mb|sme|nse|bse|emerge)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function classifyStatus(statusText) {
  const s = (statusText || '').toLowerCase();
  if (s.includes('open') && !s.includes('opens')) return 'open';
  if (s.includes('closes') || s.includes('day ') || s.includes('live') || s.includes('final day')) {
    return 'open';
  }
  if (s.includes('opens') || s.includes('upcoming')) return 'upcoming';
  if (s.includes('closed') || s.includes('allotment') || s.includes('lists') || s.includes('listed')) {
    return 'closed';
  }
  return 'upcoming';
}

function parseMainOrSmeTable($, table, board) {
  const rows = [];
  $(table)
    .find('tr')
    .slice(1)
    .each((_, tr) => {
      const cells = $(tr)
        .find('th, td')
        .map((__, td) => cleanText($(td).text()))
        .get();
      if (cells.length < 8) return;

      const rawHref = $(tr).find('a').first().attr('href') || '';
      const detailUrl = rawHref
        ? rawHref.startsWith('http')
          ? rawHref
          : 'https://ipomaster.net' + rawHref
        : null;

      const { name, exchange } = splitCompanyAndExchange(cells[0], board);
      const dates = cells[1];
      const priceBand = cells[2];
      const upperPrice = parseUpperPrice(priceBand);
      const lotSize = parseNumber(cells[3]) || 0;
      const minInvestment = parseNumber(cells[4]) || (upperPrice && lotSize ? upperPrice * lotSize : 0);
      const { gmpAmount, gmpPercent, rawGmp } = parseGmpCell(cells[5], upperPrice);
      const subscription = parseNumber(cells[6]);
      const sizeText = cells[7];
      const sizeCr = parseNumber(sizeText);
      const status = cells[8] || '';
      const statusCategory = classifyStatus(status);
      const estListing = upperPrice ? Number((upperPrice + gmpAmount).toFixed(2)) : null;
      const estGainPerLot = lotSize ? Math.round(gmpAmount * lotSize) : null;

      rows.push({
        id: normalizeName(name) + '-' + board.toLowerCase(),
        name,
        board,
        exchange,
        dates,
        priceBand,
        upperPrice,
        lotSize,
        minInvestment,
        gmpAmount,
        gmpPercent,
        rawGmp,
        estListing,
        estGainPerLot,
        subscription,
        subscriptionText: cells[6] || '—',
        sizeText: sizeText || '—',
        sizeCr,
        status: status || 'Upcoming',
        statusCategory,
        detailUrl,
      });
    });
  return rows;
}

function parseGmpTrackerTable($, table) {
  const map = new Map();
  $(table)
    .find('tr')
    .slice(1)
    .each((_, tr) => {
      const cells = $(tr)
        .find('th, td')
        .map((__, td) => cleanText($(td).text()))
        .get();
      if (cells.length < 6) return;

      const rawTitle = cells[0];
      const isSme = /\bSME\b/i.test(rawTitle);
      const board = isSme ? 'SME' : 'Mainboard';
      const cleanTitle = rawTitle.replace(/\s+(MB|SME)$/i, '').trim();
      const issuePrice = parseNumber(cells[1]);
      const { gmpAmount, gmpPercent, rawGmp } = parseGmpCell(cells[2], issuePrice);
      const estListing = parseNumber(cells[3]);
      const gainText = cells[4];
      const estGainPerLot = parseNumber(gainText);
      const lotMatch = gainText.match(/(\d[\d,]*)\s*shares?/i);
      const lotSize = lotMatch ? parseNumber(lotMatch[1]) : 0;
      const bidding = cells[5];

      map.set(normalizeName(cleanTitle), {
        name: cleanTitle,
        board,
        issuePrice,
        gmpAmount,
        gmpPercent,
        rawGmp,
        estListing,
        estGainPerLot,
        lotSize,
        bidding,
      });
    });
  return map;
}

function parseRecentListings($, table) {
  const rows = [];
  $(table)
    .find('tr')
    .slice(1)
    .each((_, tr) => {
      const cells = $(tr)
        .find('th, td')
        .map((__, td) => cleanText($(td).text()))
        .get();
      if (cells.length < 6) return;
      const rawTitle = cells[0];
      const isSme = /\bSME\b/i.test(rawTitle);
      rows.push({
        name: rawTitle.replace(/\s+(MB|SME)$/i, '').trim(),
        board: isSme ? 'SME' : 'Mainboard',
        listedDate: cells[1],
        issueToListing: cells[2],
        finalGmp: cells[3].replace(/−/g, '-'),
        listingGain: cells[4].replace(/−/g, '-'),
        listingGainNum: parseNumber(cells[4]),
        vsGmp: cells[5],
      });
    });
  return rows;
}

function parseDrhpPipeline($, table) {
  const rows = [];
  $(table)
    .find('tr')
    .slice(1)
    .each((_, tr) => {
      const cells = $(tr)
        .find('th, td')
        .map((__, td) => cleanText($(td).text()))
        .get();
      if (cells.length < 6) return;
      const { name, exchange } = splitCompanyAndExchange(cells[0], cells[1]);
      rows.push({
        name,
        exchange,
        board: cells[1],
        drhpFiled: cells[2],
        daysSince: parseNumber(cells[3]),
        sizeText: cells[4] || '—',
        sizeCr: parseNumber(cells[4]),
        status: cells[5] || 'DRHP filed',
      });
    });
  return rows;
}

async function fetchGmpOnIpoSupplement() {
  try {
    const res = await fetch('https://gmponipo.com/', {
      headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return new Map();
    const html = await res.text();
    const $ = cheerio.load(html);
    const map = new Map();
    $('table')
      .first()
      .find('tr')
      .slice(1)
      .each((_, tr) => {
        const cells = $(tr)
          .find('th, td')
          .map((__, td) => cleanText($(td).text()))
          .get();
        if (cells.length < 7) return;
        const rawName = cells[0].replace(/Updated.*$/i, '').replace(/^[A-Z]\s+/, '').trim();
        const subText = cells[3];
        const subVal = parseNumber(subText);
        const demand = cells[6];
        const spreadMatch = cells[5].match(/Spread\s*([+-]?\s*₹\s*\d+(?:\.\d+)?)/i);
        const gmpVal = spreadMatch ? parseNumber(spreadMatch[1].replace('₹', '')) : null;
        map.set(normalizeName(rawName), {
          subscription: subVal,
          subscriptionText: subText,
          demand,
          gmpAmount: gmpVal,
        });
      });
    return map;
  } catch {
    return new Map();
  }
}

async function fetchInvestorGainSubscription() {
  try {
    const res = await fetch('https://www.investorgain.com/report/ipo-subscription-live/333/', {
      headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return new Map();
    const html = await res.text();
    const $ = cheerio.load(html);
    const map = new Map();

    $('table')
      .first()
      .find('tr')
      .slice(1)
      .each((_, tr) => {
        const tds = $(tr).find('th, td');
        if (tds.length < 7) return;

        // Replace HTML tags with spaces so adjacent badges/spans don't concatenate
        const cells = tds
          .map((__, td) => cleanText(($(td).html() || $(td).text()).replace(/<[^>]+>/g, ' ')))
          .get();

        const linkName = cleanText(tds.eq(0).find('a').first().text());
        const rawName =
          linkName ||
          cells[0]
            .replace(/\s+(O|C|U|L)$/i, '')
            .replace(/\s+(NSE|BSE)\s+SME$/i, '')
            .replace(/\s+IPO$/i, '')
            .trim();

        const totalCell = cells[1]; // e.g. "0.79 22nd Dec 16:39"
        const totalNum = parseNumber(totalCell);
        const timeMatch = totalCell.match(/(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{1,2}:\d{2})/);
        const updatedAt = timeMatch ? timeMatch[1] : '';

        const qib = parseNumber(cells[2]);
        const shni = parseNumber(cells[3]);
        const bhni = parseNumber(cells[4]);
        const nii = parseNumber(cells[5]);
        const rii = parseNumber(cells[6]);
        const anchor = cells[7] || '';
        const sizeText = cells[8] || '—';
        const priceNum = parseNumber(cells[9]);
        const pe = cells[10] || '';
        const closingDate = cells[11] || '';

        const isSme = /\bSME\b/i.test(cells[0]);
        map.set(normalizeName(rawName), {
          name: rawName,
          board: isSme ? 'SME' : 'Mainboard',
          total: totalNum,
          qib,
          shni,
          bhni,
          nii,
          rii,
          anchor,
          sizeText,
          priceNum,
          pe,
          closingDate,
          updatedAt,
        });
      });

    return map;
  } catch {
    return new Map();
  }
}

async function fetchIpoData() {
  const [primaryRes, supplementMap, igSubMap] = await Promise.all([
    fetch('https://ipomaster.net/', {
      headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(12000),
    }),
    fetchGmpOnIpoSupplement(),
    fetchInvestorGainSubscription(),
  ]);

  if (!primaryRes.ok) {
    throw new Error(`Upstream returned HTTP ${primaryRes.status}`);
  }
  const html = await primaryRes.text();
  const $ = cheerio.load(html);
  const tables = $('table').toArray();

  const mainboard = tables[0] ? parseMainOrSmeTable($, tables[0], 'Mainboard') : [];
  const sme = tables[1] ? parseMainOrSmeTable($, tables[1], 'SME') : [];
  const gmpTrackerMap = tables[2] ? parseGmpTrackerTable($, tables[2]) : new Map();

  const allIpos = [...mainboard, ...sme];
  const seenKeys = new Set(allIpos.map((i) => normalizeName(i.name)));

  // Enrich active IPOs with GMP tracker & live subscription supplement
  for (const ipo of allIpos) {
    const key = normalizeName(ipo.name);
    const extra = gmpTrackerMap.get(key);
    if (extra) {
      if (extra.estListing && !ipo.estListing) ipo.estListing = extra.estListing;
      if (extra.estGainPerLot !== null && (!ipo.estGainPerLot || ipo.estGainPerLot === 0)) {
        ipo.estGainPerLot = extra.estGainPerLot;
      }
      if (extra.gmpAmount && ipo.gmpAmount === 0) {
        ipo.gmpAmount = extra.gmpAmount;
        ipo.gmpPercent = extra.gmpPercent;
      }
    }
    const supp = supplementMap.get(key);
    if (supp) {
      if (supp.subscription !== null && (ipo.subscription === null || supp.subscription > ipo.subscription)) {
        ipo.subscription = supp.subscription;
        ipo.subscriptionText = supp.subscriptionText;
      }
      if (supp.demand) {
        ipo.demand = supp.demand;
      }
    }
    const ig = igSubMap.get(key);
    if (ig) {
      ipo.subBreakdown = {
        total: ig.total,
        qib: ig.qib,
        nii: ig.nii,
        shni: ig.shni,
        bhni: ig.bhni,
        rii: ig.rii,
        anchor: ig.anchor,
        pe: ig.pe,
        updatedAt: ig.updatedAt,
      };
      if (ig.total !== null) {
        ipo.subscription = ig.total;
        ipo.subscriptionText = `${ig.total}x`;
      }
    }
  }

  // Include any IPO from GMP tracker not present in mainboard/sme tables
  for (const [key, item] of gmpTrackerMap.entries()) {
    if (!seenKeys.has(key)) {
      allIpos.push({
        id: key + '-' + item.board.toLowerCase(),
        name: item.name,
        board: item.board,
        exchange: item.board === 'SME' ? 'SME' : 'BSE & NSE',
        dates: '—',
        priceBand: item.issuePrice ? `₹${item.issuePrice}` : '—',
        upperPrice: item.issuePrice,
        lotSize: item.lotSize,
        minInvestment: item.issuePrice && item.lotSize ? item.issuePrice * item.lotSize : 0,
        gmpAmount: item.gmpAmount,
        gmpPercent: item.gmpPercent,
        rawGmp: item.rawGmp,
        estListing: item.estListing,
        estGainPerLot: item.estGainPerLot,
        subscription: null,
        subscriptionText: '—',
        sizeText: '—',
        sizeCr: null,
        status: item.bidding || 'Active',
        statusCategory: classifyStatus(item.bidding),
      });
    }
  }

  // Sort default by GMP % descending, then status (open first)
  allIpos.sort((a, b) => {
    if (b.gmpPercent !== a.gmpPercent) return b.gmpPercent - a.gmpPercent;
    const order = { open: 0, upcoming: 1, closed: 2 };
    return (order[a.statusCategory] ?? 3) - (order[b.statusCategory] ?? 3);
  });

  return {
    fetchedAt: new Date().toISOString(),
    source: 'Live Market Feed (ipomaster.net + investorgain.com + gmponipo.com)',
    ipos: allIpos,
  };
}

async function fetchIpoDetails(detailUrl) {
  if (!detailUrl || !detailUrl.startsWith('https://ipomaster.net/')) {
    throw new Error('Invalid IPO detail URL');
  }

  const res = await fetch(detailUrl, {
    headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Detail page returned HTTP ${res.status}`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);

  const parseTableRows = (table) => {
    const rows = [];
    $(table)
      .find('tr')
      .each((_, tr) => {
        const row = $(tr)
          .find('th, td')
          .map((__, cell) => cleanText($(cell).text()))
          .get();
        if (row.length > 0) rows.push(row);
      });
    return rows;
  };

  let about = [];
  let valuation = [];
  let financials = null;
  let kpis = null;
  let peers = null;
  let objectives = null;
  let lotMatrix = null;
  let gmpRange = [];
  let registrar = '';
  let leadManagers = [];

  $('h2').each((_, h2) => {
    const heading = cleanText($(h2).text()).toLowerCase();
    if (heading.startsWith('about ')) {
      let el = $(h2).next();
      while (el.length && !el.is('h2')) {
        if (el.is('p')) {
          const txt = cleanText(el.text());
          if (txt) about.push(txt);
        }
        el.find('p').each((__, p) => {
          const txt = cleanText($(p).text());
          if (txt && !about.includes(txt)) about.push(txt);
        });
        el = el.next();
      }
    } else if (heading.includes('registrar')) {
      const boxText = cleanText($(h2).parent().text().replace($(h2).text(), ''));
      if (boxText) registrar = boxText;
    } else if (heading.includes('lead manager')) {
      $(h2)
        .parent()
        .find('li, p, a')
        .each((__, item) => {
          const txt = cleanText($(item).text());
          if (txt && !leadManagers.includes(txt) && txt.length < 100) leadManagers.push(txt);
        });
    }
  });

  $('table').each((_, table) => {
    const rows = parseTableRows(table);
    if (rows.length === 0) return;
    const flatHeader = rows[0].join(' ').toLowerCase();
    const firstColText = rows.map((r) => (r[0] || '').toLowerCase()).join(' ');

    if (flatHeader.includes('latest gmp') || firstColText.includes('latest gmp')) {
      gmpRange = rows.filter((r) => r.length >= 2).map((r) => ({ label: r[0], value: r[1] }));
    } else if (firstColText.includes('eps (pre-issue)') || firstColText.includes('p/e (pre-issue)') || firstColText.includes('promoter holding')) {
      valuation = rows.filter((r) => r.length >= 2).map((r) => ({ label: r[0], value: r[1] }));
    } else if (flatHeader.includes('period ended') || firstColText.includes('total income') || firstColText.includes('profit after tax')) {
      financials = { headers: rows[0], rows: rows.slice(1) };
    } else if (flatHeader.includes('kpi') || firstColText.includes('roe %') || firstColText.includes('roce %')) {
      kpis = { headers: rows[0], rows: rows.slice(1) };
    } else if (flatHeader.includes('face value') && flatHeader.includes('p/e')) {
      peers = { headers: rows[0], rows: rows.slice(1) };
    } else if (flatHeader.includes('objective')) {
      objectives = { headers: rows[0], rows: rows.slice(1) };
    } else if (flatHeader.includes('application') && flatHeader.includes('lots')) {
      lotMatrix = { headers: rows[0], rows: rows.slice(1) };
    }
  });

  return {
    detailUrl,
    about: about.slice(0, 4),
    gmpRange,
    valuation,
    financials,
    kpis,
    peers,
    objectives,
    lotMatrix,
    registrar,
    leadManagers: leadManagers.slice(0, 6),
  };
}

module.exports = { fetchIpoData, fetchIpoDetails };
