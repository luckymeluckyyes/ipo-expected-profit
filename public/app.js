const AUTO_REFRESH_SECONDS = 30;
const TOKEN_KEY = 'ipo_ep_token';

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  user: null,
  authMode: 'signup', // 'signup' | 'login'
  authMethod: 'details', // 'details' | 'otp'
  authConfig: { googleClientId: '', smsConfigured: false },
  data: null,
  activeTab: 'company', // 'company' | 'gmp' | 'subscription'
  boardFilter: 'all', // 'all' | 'Mainboard' | 'SME'
  search: '',
  statusFilter: 'all',
  sortBy: 'gmpPctDesc',
  selectedIpo: null,
  selectedDetails: null,
  activeModalTab: 'overview',
  countdown: AUTO_REFRESH_SECONDS,
};

const els = {
  authGate: document.getElementById('authGate'),
  appShell: document.getElementById('appShell'),
  authError: document.getElementById('authError'),
  authInfo: document.getElementById('authInfo'),
  detailsForm: document.getElementById('detailsForm'),
  tabSignupBtn: document.getElementById('tabSignupBtn'),
  tabLoginBtn: document.getElementById('tabLoginBtn'),
  signupOnlyFields: document.getElementById('signupOnlyFields'),
  authName: document.getElementById('authName'),
  authMobile: document.getElementById('authMobile'),
  authEmail: document.getElementById('authEmail'),
  authPassword: document.getElementById('authPassword'),
  emailOtpGroup: document.getElementById('emailOtpGroup'),
  emailOtpCode: document.getElementById('emailOtpCode'),
  forgotRow: document.getElementById('forgotRow'),
  forgotBtn: document.getElementById('forgotBtn'),
  forgotForm: document.getElementById('forgotForm'),
  forgotEmail: document.getElementById('forgotEmail'),
  forgotVerifyBox: document.getElementById('forgotVerifyBox'),
  forgotOtpCode: document.getElementById('forgotOtpCode'),
  forgotNewPassword: document.getElementById('forgotNewPassword'),
  forgotSubmitBtn: document.getElementById('forgotSubmitBtn'),
  backToLoginBtn: document.getElementById('backToLoginBtn'),
  detailsSubmitBtn: document.getElementById('detailsSubmitBtn'),
  userBadge: document.getElementById('userBadge'),
  authSupportBtn: document.getElementById('authSupportBtn'),
  supportBtn: document.getElementById('supportBtn'),
  supportModal: document.getElementById('supportModal'),
  supportCloseBtn: document.getElementById('supportCloseBtn'),
  supportRoleBadge: document.getElementById('supportRoleBadge'),
  supportCount: document.getElementById('supportCount'),
  supportError: document.getElementById('supportError'),
  supportSuccess: document.getElementById('supportSuccess'),
  feedbackForm: document.getElementById('feedbackForm'),
  guestFeedbackFields: document.getElementById('guestFeedbackFields'),
  guestFbName: document.getElementById('guestFbName'),
  guestFbEmail: document.getElementById('guestFbEmail'),
  feedbackRating: document.getElementById('feedbackRating'),
  feedbackMsg: document.getElementById('feedbackMsg'),
  helpForm: document.getElementById('helpForm'),
  guestHelpFields: document.getElementById('guestHelpFields'),
  guestHelpName: document.getElementById('guestHelpName'),
  guestHelpEmail: document.getElementById('guestHelpEmail'),
  helpSubject: document.getElementById('helpSubject'),
  helpMsg: document.getElementById('helpMsg'),
  supportMessagesBox: document.getElementById('supportMessagesBox'),
  logoutBtn: document.getElementById('logoutBtn'),
  lastUpdatedText: document.getElementById('lastUpdatedText'),
  refreshBtn: document.getElementById('refreshBtn'),
  refreshIcon: document.getElementById('refreshIcon'),
  themeToggle: document.getElementById('themeToggle'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiBreakdown: document.getElementById('kpiBreakdown'),
  kpiTopGmp: document.getElementById('kpiTopGmp'),
  kpiTopName: document.getElementById('kpiTopName'),
  kpiTopSub: document.getElementById('kpiTopSub'),
  kpiTopSubName: document.getElementById('kpiTopSubName'),
  kpiOpenCount: document.getElementById('kpiOpenCount'),
  countCompany: document.getElementById('countCompany'),
  countGmp: document.getElementById('countGmp'),
  countSub: document.getElementById('countSub'),
  boardFilter: document.getElementById('boardFilter'),
  searchInput: document.getElementById('searchInput'),
  statusFilter: document.getElementById('statusFilter'),
  sortSelect: document.getElementById('sortSelect'),
  alertBanner: document.getElementById('alertBanner'),
  tableContainer: document.getElementById('tableContainer'),
  ipoModal: document.getElementById('ipoModal'),
  modalCloseBtn: document.getElementById('modalCloseBtn'),
  modalBoardBadge: document.getElementById('modalBoardBadge'),
  modalTitle: document.getElementById('modalTitle'),
  modalDates: document.getElementById('modalDates'),
  modalPrice: document.getElementById('modalPrice'),
  modalGmp: document.getElementById('modalGmp'),
  modalEstListing: document.getElementById('modalEstListing'),
  modalSub: document.getElementById('modalSub'),
  modalSize: document.getElementById('modalSize'),
  modalLot: document.getElementById('modalLot'),
  modalDynamicContent: document.getElementById('modalDynamicContent'),
  modalCalculatorBox: document.getElementById('modalCalculatorBox'),
  lotCountInput: document.getElementById('lotCountInput'),
  lotMinusBtn: document.getElementById('lotMinusBtn'),
  lotPlusBtn: document.getElementById('lotPlusBtn'),
  calcSharesText: document.getElementById('calcSharesText'),
  calcInvestment: document.getElementById('calcInvestment'),
  calcListingVal: document.getElementById('calcListingVal'),
  calcProfit: document.getElementById('calcProfit'),
};

function formatINR(num) {
  if (num === null || num === undefined || Number.isNaN(num)) return '—';
  const sign = num < 0 ? '-' : '';
  return sign + '₹' + Math.abs(Math.round(num)).toLocaleString('en-IN');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getGmpClass(pct) {
  if (pct >= 30) return 'gmp-hot';
  if (pct > 0) return 'gmp-pos';
  if (pct < 0) return 'gmp-neg';
  return 'gmp-flat';
}

function getStatusPillClass(cat) {
  if (cat === 'open') return 'pill-open';
  if (cat === 'upcoming') return 'pill-upcoming';
  return 'pill-closed';
}

function getSubPillClass(sub) {
  if (sub === null || sub === undefined) return 'gmp-flat';
  if (sub >= 10) return 'gmp-hot';
  if (sub >= 1) return 'gmp-pos';
  return 'gmp-flat';
}

function parseMetricNum(str) {
  if (!str) return null;
  const m = String(str).replace(/,/g, '').match(/[+-]?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

function computeVerdict(ipo, details = null) {
  const gmpPct = ipo.gmpPercent || 0;
  const sub = ipo.subscription;
  const pe = parseMetricNum(ipo.subBreakdown?.pe);
  const reasons = [];

  // Extract fundamentals if details are loaded
  let roe = null;
  let roce = null;
  let debtEq = null;
  let patGrowing = null;

  if (details && !details.error) {
    if (details.kpis?.rows) {
      for (const row of details.kpis.rows) {
        const label = (row[0] || '').toLowerCase();
        const val = parseMetricNum(row[2] || row[1]); // Latest full FY or latest period
        if (label.includes('roe') && val !== null) roe = val;
        if (label.includes('roce') && val !== null) roce = val;
        if (label.includes('debt') && val !== null) debtEq = val;
      }
    }
    if (details.financials?.rows) {
      const patRow = details.financials.rows.find((r) => (r[0] || '').toLowerCase().includes('profit after tax'));
      if (patRow && patRow.length >= 4) {
        const latestFy = parseMetricNum(patRow[2]);
        const prevFy = parseMetricNum(patRow[3]);
        if (latestFy !== null && prevFy !== null) {
          patGrowing = latestFy > prevFy;
        }
      }
    }
  }

  // Apply Decision
  let applyLabel = 'Neutral / Risky';
  let verdictClass = 'verdict-neutral';

  if (gmpPct >= 25 || (gmpPct >= 15 && sub !== null && sub >= 5)) {
    applyLabel = 'Strong Apply';
    verdictClass = 'verdict-apply';
  } else if (gmpPct >= 10 || (gmpPct > 0 && sub !== null && sub >= 3)) {
    applyLabel = 'Apply';
    verdictClass = 'verdict-apply';
  } else if (gmpPct < 0 || (gmpPct === 0 && (sub === null || sub < 1.5))) {
    applyLabel = 'Avoid';
    verdictClass = 'verdict-avoid';
  }

  // Build Reasons
  if (gmpPct >= 25) {
    reasons.push(`Strong Expected Profit of +${gmpPct}% (+₹${ipo.gmpAmount}) signals high listing gain potential.`);
  } else if (gmpPct > 0) {
    reasons.push(`Positive Expected Profit of +${gmpPct}% (+₹${ipo.gmpAmount}) shows moderate demand.`);
  } else if (gmpPct < 0) {
    reasons.push(`Negative Expected Profit (${gmpPct}%) indicates possible listing discount.`);
  } else {
    reasons.push(`Flat Expected Profit (0%) — limited market premium right now.`);
  }

  if (sub !== null) {
    if (sub >= 10) reasons.push(`Heavy subscription (${sub}x) confirms strong institutional & retail demand.`);
    else if (sub >= 1) reasons.push(`Issue is subscribed ${sub}x.`);
    else reasons.push(`Subscription is currently ${sub}x (still building).`);
  }

  if (roe !== null) {
    reasons.push(`ROE is ${roe}%${roe >= 15 ? ' (healthy return on equity)' : ' (moderate return on equity)'}.`);
  }
  if (debtEq !== null) {
    reasons.push(`Debt/Equity is ${debtEq}${debtEq <= 0.5 ? ' (low debt)' : debtEq > 1 ? ' (high leverage)' : ''}.`);
  }
  if (patGrowing === true) {
    reasons.push(`Profit After Tax (PAT) is growing YoY.`);
  } else if (patGrowing === false) {
    reasons.push(`PAT declined in the latest full financial year.`);
  }
  if (pe !== null) {
    reasons.push(`Valuation P/E is ${pe}x${pe > 40 ? ' (expensive)' : pe <= 25 ? ' (attractively priced)' : ' (fairly valued)'}.`);
  }

  // Post-Allotment Hold vs Sell Strategy
  let postAction = 'Skip Issue';
  if (verdictClass === 'verdict-avoid') {
    postAction = 'Skip Issue';
  } else {
    const strongFundamentals =
      (roe !== null && roe >= 15) ||
      (roce !== null && roce >= 15) ||
      patGrowing === true ||
      (pe !== null && pe <= 28);

    if (strongFundamentals && (pe === null || pe <= 35)) {
      postAction = gmpPct >= 30 ? 'Book 50% & Hold' : 'Hold Long Term';
    } else if (gmpPct >= 20) {
      postAction = strongFundamentals ? 'Book 50% & Hold' : 'Sell on Listing';
    } else if (verdictClass === 'verdict-apply') {
      postAction = 'Sell on Listing';
    } else {
      postAction = 'Watch & Exit Early';
    }
  }

  return { applyLabel, postAction, verdictClass, reasons };
}

function getFilteredList() {
  let list = [...(state.data?.ipos || [])];

  if (state.boardFilter !== 'all') {
    list = list.filter((i) => i.board === state.boardFilter);
  }

  if (state.statusFilter !== 'all') {
    list = list.filter((i) => i.statusCategory === state.statusFilter);
  }

  if (state.search.trim()) {
    const q = state.search.trim().toLowerCase();
    list = list.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.exchange && i.exchange.toLowerCase().includes(q)) ||
        (i.status && i.status.toLowerCase().includes(q))
    );
  }

  const effectiveSort =
    state.activeTab === 'subscription' && state.sortBy === 'gmpPctDesc' ? 'subDesc' : state.sortBy;

  list.sort((a, b) => {
    switch (effectiveSort) {
      case 'gmpAmtDesc':
        return b.gmpAmount - a.gmpAmount;
      case 'subDesc':
        return (b.subscription ?? -1) - (a.subscription ?? -1);
      case 'sizeDesc':
        return (b.sizeCr ?? -1) - (a.sizeCr ?? -1);
      case 'nameAsc':
        return a.name.localeCompare(b.name);
      case 'gmpPctDesc':
      default:
        return b.gmpPercent - a.gmpPercent;
    }
  });

  return list;
}

function authHeaders() {
  return state.token ? { Authorization: `Bearer ${state.token}` } : {};
}

function showAuthError(msg) {
  els.authError.textContent = msg;
  els.authError.classList.remove('hidden');
  els.authInfo.classList.add('hidden');
}

function showAuthInfo(msg) {
  els.authInfo.textContent = msg;
  els.authInfo.classList.remove('hidden');
  els.authError.classList.add('hidden');
}

function clearAuthMessages() {
  els.authError.classList.add('hidden');
  els.authInfo.classList.add('hidden');
}

function completeLogin(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem(TOKEN_KEY, token);
  els.userBadge.textContent = `👤 ${user.name || 'User'}`;
  els.authGate.classList.add('hidden');
  els.appShell.classList.remove('hidden');
  loadIpos();
}

function logoutUser() {
  state.token = '';
  state.user = null;
  state.data = null;
  localStorage.removeItem(TOKEN_KEY);
  els.appShell.classList.add('hidden');
  els.authGate.classList.remove('hidden');
  clearAuthMessages();
}

async function loadIpos() {
  if (!state.token) return;
  els.refreshIcon.classList.add('spin');
  els.refreshBtn.disabled = true;

  try {
    const res = await fetch(`/api/ipos?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: authHeaders(),
    });
    if (res.status === 401) {
      logoutUser();
      return;
    }
    const json = await res.json();

    if (!res.ok) {
      throw new Error(json.error || 'Failed to load live IPO data');
    }

    state.data = json;
    state.countdown = AUTO_REFRESH_SECONDS;

    if (json.warning) {
      els.alertBanner.textContent = json.warning;
      els.alertBanner.classList.remove('hidden');
    } else {
      els.alertBanner.classList.add('hidden');
    }

    updateLiveBadge();
    updateSummaryAndCounts();
    renderView();
  } catch (err) {
    els.alertBanner.textContent = 'Live sync error: ' + err.message;
    els.alertBanner.classList.remove('hidden');
    if (!state.data) {
      els.tableContainer.innerHTML = `<div class="empty-state"><p>Could not load live IPO data. Click <strong>Refresh Now</strong> to retry.</p></div>`;
    }
  } finally {
    els.refreshIcon.classList.remove('spin');
    els.refreshBtn.disabled = false;
  }
}

function updateLiveBadge() {
  if (!state.data) return;
  const syncedTime = new Date(state.data.fetchedAt).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  els.lastUpdatedText.textContent = `LIVE · ${syncedTime} (${state.countdown}s)`;
}

function updateSummaryAndCounts() {
  const allIpos = state.data?.ipos || [];
  const filteredByBoard =
    state.boardFilter === 'all' ? allIpos : allIpos.filter((i) => i.board === state.boardFilter);

  const mbCount = allIpos.filter((i) => i.board === 'Mainboard').length;
  const smeCount = allIpos.filter((i) => i.board === 'SME').length;
  const openCount = filteredByBoard.filter((i) => i.statusCategory === 'open').length;

  els.countCompany.textContent = filteredByBoard.length;
  els.countGmp.textContent = filteredByBoard.length;
  els.countSub.textContent = filteredByBoard.length;

  els.kpiTotal.textContent = filteredByBoard.length;
  els.kpiBreakdown.textContent = `${mbCount} Mainboard · ${smeCount} SME`;
  els.kpiOpenCount.textContent = openCount;

  const topGmp = [...filteredByBoard].sort((a, b) => b.gmpPercent - a.gmpPercent)[0];
  if (topGmp) {
    els.kpiTopGmp.textContent = `${topGmp.gmpAmount >= 0 ? '+' : ''}₹${topGmp.gmpAmount} (${topGmp.gmpPercent}%)`;
    els.kpiTopName.textContent = topGmp.name;
  } else {
    els.kpiTopGmp.textContent = '—';
    els.kpiTopName.textContent = 'No IPOs';
  }

  const topSub = [...filteredByBoard]
    .filter((i) => i.subscription !== null)
    .sort((a, b) => b.subscription - a.subscription)[0];
  if (topSub) {
    els.kpiTopSub.textContent = `${topSub.subscription}x`;
    els.kpiTopSubName.textContent = topSub.name;
  } else {
    els.kpiTopSub.textContent = '—';
    els.kpiTopSubName.textContent = 'Awaiting bids';
  }
}

function renderView() {
  if (!state.data) return;
  const list = getFilteredList();
  updateSummaryAndCounts();

  if (list.length === 0) {
    els.tableContainer.innerHTML = `<div class="empty-state"><p>No IPOs match your selected filters.</p></div>`;
    return;
  }

  if (state.activeTab === 'company') {
    renderCompanyDetailsTab(list);
  } else if (state.activeTab === 'gmp') {
    renderGmpTab(list);
  } else {
    renderSubscriptionTab(list);
  }

  els.tableContainer.querySelectorAll('tr[data-ipo-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const ipo = state.data.ipos.find((i) => i.id === row.dataset.ipoId);
      if (ipo) openIpoModal(ipo);
    });
  });
}

function renderCompanyCell(ipo) {
  const fire = ipo.gmpPercent >= 30 ? '🔥 ' : '';
  return `
    <td>
      <span class="ipo-title">${fire}${escapeHtml(ipo.name)}</span>
      <div class="ipo-badges">
        <span class="pill ${ipo.board === 'SME' ? 'pill-sme' : 'pill-mb'}">${escapeHtml(ipo.board)} · ${escapeHtml(ipo.exchange || ipo.board)}</span>
        <span class="pill ${getStatusPillClass(ipo.statusCategory)}">${escapeHtml(ipo.status)}</span>
      </div>
    </td>
  `;
}

function renderVerdictCell(ipo) {
  const v = computeVerdict(ipo);
  return `
    <td>
      <div class="verdict-chip ${v.verdictClass}">
        <span>${escapeHtml(v.applyLabel)}</span>
        <span class="verdict-action">${escapeHtml(v.postAction)}</span>
      </div>
    </td>
  `;
}

function renderCompanyDetailsTab(list) {
  const rowsHtml = list
    .map(
      (ipo) => `
      <tr class="clickable-row" data-ipo-id="${escapeHtml(ipo.id)}">
        ${renderCompanyCell(ipo)}
        <td class="mono">${escapeHtml(ipo.priceBand)}</td>
        <td class="mono">${ipo.lotSize ? ipo.lotSize.toLocaleString('en-IN') + ' shares' : '—'}</td>
        <td class="mono">${ipo.minInvestment ? formatINR(ipo.minInvestment) : '—'}</td>
        <td class="mono">${escapeHtml(ipo.sizeText)}</td>
        <td>${escapeHtml(ipo.dates)}</td>
        ${renderVerdictCell(ipo)}
      </tr>
    `
    )
    .join('');

  els.tableContainer.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Company Name &amp; Status</th>
          <th>Price Band</th>
          <th>Lot Size</th>
          <th>Min. Investment</th>
          <th>Issue Size</th>
          <th>Open → Close Dates</th>
          <th>Verdict (Apply / Action)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function renderGmpTab(list) {
  const rowsHtml = list
    .map((ipo) => {
      const gmpSign = ipo.gmpAmount > 0 ? '+' : '';
      const pctSign = ipo.gmpPercent > 0 ? '+' : '';
      const gmpLabel = `${gmpSign}₹${ipo.gmpAmount}`;
      const pctLabel = `${pctSign}${ipo.gmpPercent}%`;
      const gmpClass = getGmpClass(ipo.gmpPercent);
      const estProfit =
        ipo.estGainPerLot !== null && ipo.estGainPerLot !== undefined
          ? `${ipo.estGainPerLot > 0 ? '+' : ''}${formatINR(ipo.estGainPerLot)}`
          : '—';

      return `
        <tr class="clickable-row" data-ipo-id="${escapeHtml(ipo.id)}">
          ${renderCompanyCell(ipo)}
          <td class="mono">${ipo.upperPrice ? formatINR(ipo.upperPrice) : escapeHtml(ipo.priceBand)}</td>
          <td>
            <div class="gmp-chip ${gmpClass}">
              <span>${gmpLabel}</span>
              <span class="gmp-sub">${pctLabel}</span>
            </div>
          </td>
          <td class="mono">${ipo.estListing ? formatINR(ipo.estListing) : '—'}</td>
          <td class="mono ${ipo.estGainPerLot > 0 ? 'profit-val' : ''}">
            ${estProfit}
            <span class="sub-text">${ipo.lotSize ? ipo.lotSize.toLocaleString('en-IN') + ' shares/lot' : ''}</span>
          </td>
          <td>${escapeHtml(ipo.dates)}</td>
          ${renderVerdictCell(ipo)}
        </tr>
      `;
    })
    .join('');

  els.tableContainer.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Company Name &amp; Status</th>
          <th>Issue Price</th>
          <th>Live Expected Profit (₹ / %)</th>
          <th>Est. Listing Price</th>
          <th>Est. Profit / Lot</th>
          <th>Open → Close</th>
          <th>Verdict (Apply / Action)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function formatSubX(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${val}x`;
}

function renderSubscriptionTab(list) {
  const rowsHtml = list
    .map((ipo) => {
      const sb = ipo.subBreakdown || {};
      const subClass = getSubPillClass(ipo.subscription);
      const totalVal = ipo.subscription !== null ? `${ipo.subscription}x` : ipo.subscriptionText || '—';
      const updatedLabel = sb.updatedAt ? sb.updatedAt : ipo.demand || 'Live';
      const hniSubDetail =
        sb.shni !== null && sb.shni !== undefined && sb.bhni !== null && sb.bhni !== undefined
          ? `sHNI ${sb.shni}x · bHNI ${sb.bhni}x`
          : 'NII / HNI';

      return `
        <tr class="clickable-row" data-ipo-id="${escapeHtml(ipo.id)}">
          ${renderCompanyCell(ipo)}
          <td>
            <div class="gmp-chip ${subClass}">
              <span>${escapeHtml(totalVal)}</span>
              <span class="gmp-sub">${escapeHtml(updatedLabel)}</span>
            </div>
          </td>
          <td class="mono">${formatSubX(sb.qib)}</td>
          <td class="mono">
            ${formatSubX(sb.nii)}
            <span class="sub-text">${escapeHtml(hniSubDetail)}</span>
          </td>
          <td class="mono">${formatSubX(sb.rii)}</td>
          <td class="mono">
            ${escapeHtml(ipo.sizeText)}
            ${sb.anchor ? `<span class="sub-text">Anchor: ${escapeHtml(sb.anchor)}</span>` : ''}
          </td>
          <td>${escapeHtml(ipo.dates)}</td>
          ${renderVerdictCell(ipo)}
        </tr>
      `;
    })
    .join('');

  els.tableContainer.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Company Name &amp; Status</th>
          <th>Total</th>
          <th>QIB</th>
          <th>HNI (NII)</th>
          <th>Retail (RII)</th>
          <th>Issue Size</th>
          <th>Open → Close</th>
          <th>Verdict (Apply / Action)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

async function openIpoModal(ipo) {
  state.selectedIpo = ipo;
  state.selectedDetails = null;
  state.activeModalTab = 'overview';

  document.querySelectorAll('.modal-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.modalTab === 'overview');
  });

  els.modalBoardBadge.textContent = `${ipo.board} · ${ipo.exchange || ipo.board}`;
  els.modalBoardBadge.className = `pill ${ipo.board === 'SME' ? 'pill-sme' : 'pill-mb'}`;
  els.modalTitle.textContent = ipo.name;
  els.modalDates.textContent = `${ipo.dates} · ${ipo.status}`;
  els.modalPrice.textContent = ipo.priceBand || '—';
  els.modalGmp.textContent = `${ipo.gmpAmount > 0 ? '+' : ''}₹${ipo.gmpAmount} (${ipo.gmpPercent > 0 ? '+' : ''}${ipo.gmpPercent}%)`;
  els.modalEstListing.textContent = ipo.estListing ? formatINR(ipo.estListing) : '—';
  const sb = ipo.subBreakdown;
  if (sb && (sb.qib !== null || sb.nii !== null || sb.rii !== null)) {
    els.modalSub.textContent = `${ipo.subscriptionText || '—'} (QIB ${formatSubX(sb.qib)} · HNI ${formatSubX(sb.nii)} · Retail ${formatSubX(sb.rii)})`;
  } else {
    els.modalSub.textContent = ipo.subscriptionText || '—';
  }
  els.modalSize.textContent = ipo.sizeText || '—';
  els.modalLot.textContent = ipo.lotSize ? `${ipo.lotSize.toLocaleString('en-IN')} shares` : '—';

  els.lotCountInput.value = 1;
  updateCalculator();
  els.ipoModal.classList.remove('hidden');

  if (!ipo.detailUrl) {
    renderModalTab();
    return;
  }

  els.modalCalculatorBox.classList.add('hidden');
  els.modalDynamicContent.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading company fundamentals &amp; financials...</p></div>`;

  await loadSelectedIpoDetails(ipo.detailUrl);
}

async function loadSelectedIpoDetails(detailUrl) {
  try {
    const res = await fetch(`/api/ipo-details?url=${encodeURIComponent(detailUrl)}&_t=${Date.now()}`, {
      cache: 'no-store',
      headers: authHeaders(),
      signal: AbortSignal.timeout(30000),
    });
    if (res.status === 401) {
      logoutUser();
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.selectedDetails = await res.json();
  } catch (err) {
    state.selectedDetails = { error: err.message };
  }
  renderModalTab();
}

function renderMiniTable(tableData) {
  if (!tableData || !tableData.headers || !tableData.rows.length) return '';
  const ths = tableData.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const trs = tableData.rows
    .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-responsive"><table class="mini-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

function renderModalTab() {
  const tab = state.activeModalTab;
  if (tab === 'calculator') {
    els.modalDynamicContent.innerHTML = '';
    els.modalCalculatorBox.classList.remove('hidden');
    return;
  }

  els.modalCalculatorBox.classList.add('hidden');
  const d = state.selectedDetails;
  if (!d) {
    els.modalDynamicContent.innerHTML = `<p class="detail-text">Detailed company profile is not available for this issue yet. Use the Lot Calculator tab to estimate gains.</p>`;
    return;
  }
  if (d.error) {
    els.modalDynamicContent.innerHTML = `
      <div class="empty-state">
        <p style="margin-bottom: 12px;">Could not load company fundamentals (${escapeHtml(d.error)}).</p>
        <button class="btn btn-primary" id="retryDetailsBtn" type="button">↻ Retry Now</button>
      </div>
    `;
    document.getElementById('retryDetailsBtn')?.addEventListener('click', () => {
      if (state.selectedIpo?.detailUrl) {
        els.modalDynamicContent.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Retrying company fundamentals...</p></div>`;
        loadSelectedIpoDetails(state.selectedIpo.detailUrl);
      }
    });
    return;
  }

  if (tab === 'overview') {
    const v = computeVerdict(state.selectedIpo, d);
    const verdictHtml = `
      <div class="verdict-banner ${v.verdictClass}">
        <div class="verdict-banner-head">
          <strong>📌 Verdict: ${escapeHtml(v.applyLabel)}</strong>
          <span class="pill ${v.verdictClass}">After Allotment: ${escapeHtml(v.postAction)}</span>
        </div>
        <ul class="verdict-reasons">
          ${v.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
        </ul>
      </div>
    `;
    const aboutHtml = d.about?.length
      ? `<div class="detail-section"><h4>About Company</h4>${d.about.map((p) => `<p class="detail-text">${escapeHtml(p)}</p>`).join('')}</div>`
      : '';
    const valHtml = d.valuation?.length
      ? `<div class="detail-section"><h4>Valuation &amp; Shareholding</h4><div class="kv-grid">${d.valuation
          .map((v) => `<div class="kv-item"><span>${escapeHtml(v.label)}</span><strong>${escapeHtml(v.value)}</strong></div>`)
          .join('')}</div></div>`
      : '';
    const gmpHtml = d.gmpRange?.length
      ? `<div class="detail-section"><h4>Expected Profit Trend Range</h4><div class="kv-grid">${d.gmpRange
          .map((g) => `<div class="kv-item"><span>${escapeHtml(g.label.replace(/GMP/gi, 'Expected Profit'))}</span><strong>${escapeHtml(g.value)}</strong></div>`)
          .join('')}</div></div>`
      : '';
    els.modalDynamicContent.innerHTML = verdictHtml + aboutHtml + valHtml + gmpHtml;
  } else if (tab === 'financials') {
    const finHtml = d.financials
      ? `<div class="detail-section"><h4>Company Financials (₹ Cr)</h4>${renderMiniTable(d.financials)}</div>`
      : '';
    const kpiHtml = d.kpis
      ? `<div class="detail-section"><h4>Key Fundamentals &amp; Ratios (KPIs)</h4>${renderMiniTable(d.kpis)}</div>`
      : '';
    els.modalDynamicContent.innerHTML = finHtml + kpiHtml || `<p class="detail-text">Financials &amp; KPIs not published yet.</p>`;
  } else if (tab === 'peers') {
    const peerHtml = d.peers
      ? `<div class="detail-section"><h4>Peer Comparison</h4>${renderMiniTable(d.peers)}</div>`
      : '';
    const objHtml = d.objectives
      ? `<div class="detail-section"><h4>Objects of the Issue</h4>${renderMiniTable(d.objectives)}</div>`
      : '';
    const lotHtml = d.lotMatrix
      ? `<div class="detail-section"><h4>Lot Size &amp; Application Limits</h4>${renderMiniTable(d.lotMatrix)}</div>`
      : '';
    const metaHtml =
      d.registrar || d.leadManagers?.length
        ? `<div class="detail-section"><h4>Registrar &amp; Lead Managers</h4>${
            d.registrar ? `<p class="detail-text"><strong>Registrar:</strong> ${escapeHtml(d.registrar)}</p>` : ''
          }${
            d.leadManagers?.length
              ? `<p class="detail-text"><strong>Lead Managers:</strong> ${escapeHtml(d.leadManagers.join(', '))}</p>`
              : ''
          }</div>`
        : '';
    els.modalDynamicContent.innerHTML = peerHtml + objHtml + lotHtml + metaHtml || `<p class="detail-text">Peer &amp; objective data not available.</p>`;
  }
}

document.querySelectorAll('.modal-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.modal-tab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.activeModalTab = btn.dataset.modalTab;
    renderModalTab();
  });
});

function updateCalculator() {
  const ipo = state.selectedIpo;
  if (!ipo) return;
  const lots = Math.max(1, Math.min(50, parseInt(els.lotCountInput.value, 10) || 1));
  els.lotCountInput.value = lots;

  const shares = (ipo.lotSize || 0) * lots;
  const price = ipo.upperPrice || 0;
  const investment = shares * price;
  const profit = shares * (ipo.gmpAmount || 0);
  const listingVal = investment + profit;

  els.calcSharesText.textContent = `${shares.toLocaleString('en-IN')} shares`;
  els.calcInvestment.textContent = investment ? formatINR(investment) : '—';
  els.calcListingVal.textContent = listingVal ? formatINR(listingVal) : '—';
  els.calcProfit.textContent = `${profit > 0 ? '+' : ''}${formatINR(profit)}`;
  els.calcProfit.style.color = profit > 0 ? 'var(--green)' : profit < 0 ? 'var(--red)' : 'var(--text)';
}

// Event Listeners
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    state.activeTab = btn.dataset.tab;
    renderView();
  });
});

els.boardFilter.addEventListener('change', (e) => {
  state.boardFilter = e.target.value;
  renderView();
});

els.searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderView();
});

els.statusFilter.addEventListener('change', (e) => {
  state.statusFilter = e.target.value;
  renderView();
});

els.sortSelect.addEventListener('change', (e) => {
  state.sortBy = e.target.value;
  renderView();
});

els.refreshBtn.addEventListener('click', () => loadIpos());

els.themeToggle.addEventListener('click', () => {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  els.themeToggle.textContent = next === 'dark' ? '☀️' : '🌙';
});

els.modalCloseBtn.addEventListener('click', () => els.ipoModal.classList.add('hidden'));
els.ipoModal.addEventListener('click', (e) => {
  if (e.target === els.ipoModal) els.ipoModal.classList.add('hidden');
});

els.lotMinusBtn.addEventListener('click', () => {
  els.lotCountInput.value = Math.max(1, (parseInt(els.lotCountInput.value, 10) || 1) - 1);
  updateCalculator();
});

els.lotPlusBtn.addEventListener('click', () => {
  els.lotCountInput.value = Math.min(50, (parseInt(els.lotCountInput.value, 10) || 1) + 1);
  updateCalculator();
});

els.lotCountInput.addEventListener('input', updateCalculator);

// Auth Gate Listeners (Claude-style Split Layout + Verified Sign Up / Login + Forgot Password)
let emailOtpSent = false;
let forgotOtpSent = false;

function syncAuthUi() {
  const isSignup = state.authMode === 'signup';
  emailOtpSent = false;
  forgotOtpSent = false;
  els.tabSignupBtn.classList.toggle('active', isSignup);
  els.tabLoginBtn.classList.toggle('active', !isSignup);

  els.detailsForm.classList.remove('hidden');
  els.forgotForm.classList.add('hidden');
  els.forgotVerifyBox.classList.add('hidden');
  els.forgotOtpCode.value = '';
  els.forgotNewPassword.value = '';
  els.forgotSubmitBtn.textContent = 'Send Verification Code';

  els.signupOnlyFields.classList.toggle('hidden', !isSignup);
  els.forgotRow.classList.toggle('hidden', isSignup);
  els.emailOtpGroup.classList.add('hidden');
  els.emailOtpCode.value = '';
  els.authEmail.placeholder = isSignup ? 'Enter your email' : 'Enter your email or mobile';
  els.detailsSubmitBtn.textContent = isSignup ? 'Send Verification Code' : 'Login with email';
  clearAuthMessages();
}

els.forgotBtn.addEventListener('click', () => {
  clearAuthMessages();
  forgotOtpSent = false;
  els.detailsForm.classList.add('hidden');
  els.forgotForm.classList.remove('hidden');
  els.forgotVerifyBox.classList.add('hidden');
  els.forgotEmail.value = els.authEmail.value.includes('@') ? els.authEmail.value.trim() : '';
  els.forgotSubmitBtn.textContent = 'Send Verification Code';
});

els.backToLoginBtn.addEventListener('click', () => {
  state.authMode = 'login';
  syncAuthUi();
});

els.forgotForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAuthMessages();
  const email = els.forgotEmail.value.trim();

  if (!forgotOtpSent) {
    try {
      const res = await fetch('/api/auth/forgot-password/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send verification code');
      forgotOtpSent = true;
      els.forgotVerifyBox.classList.remove('hidden');
      els.forgotSubmitBtn.textContent = 'Verify Code & Login';
      showAuthInfo(data.message);
    } catch (err) {
      showAuthError(err.message);
    }
    return;
  }

  try {
    const res = await fetch('/api/auth/forgot-password/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        otp: els.forgotOtpCode.value.trim(),
        newPassword: els.forgotNewPassword.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Verification failed');
    completeLogin(data.token, data.user);
  } catch (err) {
    showAuthError(err.message);
  }
});

els.tabSignupBtn.addEventListener('click', () => {
  state.authMode = 'signup';
  syncAuthUi();
});

els.tabLoginBtn.addEventListener('click', () => {
  state.authMode = 'login';
  syncAuthUi();
});

els.detailsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAuthMessages();
  const isSignup = state.authMode === 'signup';

  if (isSignup && !emailOtpSent) {
    // Step 1: Send verification code to email
    try {
      const res = await fetch('/api/auth/email-otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: els.authEmail.value.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send verification code');
      emailOtpSent = true;
      els.emailOtpGroup.classList.remove('hidden');
      els.detailsSubmitBtn.textContent = 'Verify Code & Sign Up';
      showAuthInfo(data.message);
    } catch (err) {
      showAuthError(err.message);
    }
    return;
  }

  const endpoint = isSignup ? '/api/auth/signup' : '/api/auth/login';
  const body = isSignup
    ? {
        name: els.authName.value,
        email: els.authEmail.value,
        mobile: els.authMobile.value,
        password: els.authPassword.value,
        emailOtp: els.emailOtpCode.value.trim(),
      }
    : {
        identifier: els.authEmail.value,
        password: els.authPassword.value,
      };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Authentication failed');
    completeLogin(data.token, data.user);
  } catch (err) {
    showAuthError(err.message);
  }
});

els.logoutBtn.addEventListener('click', logoutUser);

// Feedback & Help Center
let activeSupportTab = 'feedback';

function clearSupportNotices() {
  els.supportError.classList.add('hidden');
  els.supportSuccess.classList.add('hidden');
}

function switchSupportTab(tab) {
  activeSupportTab = tab;
  clearSupportNotices();
  document.querySelectorAll('[data-support-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.supportTab === tab);
  });
  els.feedbackForm.classList.toggle('hidden', tab !== 'feedback');
  els.helpForm.classList.toggle('hidden', tab !== 'help');
  els.supportMessagesBox.classList.toggle('hidden', tab !== 'messages');
  if (tab === 'messages') loadSupportItems();
}

async function loadSupportItems() {
  els.supportMessagesBox.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading messages...</p></div>`;
  try {
    const guestEmail = localStorage.getItem('ipo_ep_guest_email') || '';
    const url = state.token
      ? '/api/support'
      : `/api/support?email=${encodeURIComponent(guestEmail)}`;
    const res = await fetch(url, { headers: authHeaders(), cache: 'no-store' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load messages');

    els.supportCount.textContent = data.items.length;
    els.supportRoleBadge.textContent = data.isAdmin ? 'Admin Mode (Can Reply to All)' : 'Support Center';

    if (data.items.length === 0) {
      els.supportMessagesBox.innerHTML = `<div class="empty-state"><p>No feedback or help requests yet.</p></div>`;
      return;
    }

    els.supportMessagesBox.innerHTML = `<div class="support-list">${data.items
      .map((item) => {
        const typeBadge =
          item.type === 'help'
            ? `<span class="pill pill-upcoming">🛠️ Help Issue</span>`
            : `<span class="pill pill-mb">⭐ Feedback (${item.rating || 5}/5)</span>`;
        const statusBadge =
          item.status === 'Replied'
            ? `<span class="pill pill-open">Replied</span>`
            : `<span class="pill pill-closed">Open</span>`;
        const timeStr = new Date(item.createdAt).toLocaleString('en-IN');
        const replyBlock = item.adminReply
          ? `<div class="support-reply-box"><strong>Admin Reply:</strong> ${escapeHtml(item.adminReply)}</div>`
          : '';
        const adminReplyBox = data.isAdmin
          ? `<form class="admin-reply-form" data-reply-id="${escapeHtml(item.id)}">
               <input type="text" placeholder="Write reply to ${escapeHtml(item.userName)}..." value="${escapeHtml(item.adminReply || '')}" required />
               <button type="submit" class="btn btn-primary">${item.adminReply ? 'Update Reply' : 'Send Reply'}</button>
             </form>`
          : '';

        return `
          <div class="support-item">
            <div class="support-item-head">
              <div>${typeBadge} ${statusBadge}</div>
              <span class="support-item-meta">${escapeHtml(item.userName)} (${escapeHtml(item.userEmail)}) · ${escapeHtml(timeStr)}</span>
            </div>
            <strong style="display:block; margin-bottom:4px;">${escapeHtml(item.subject)}</strong>
            <p class="detail-text" style="margin-bottom:0;">${escapeHtml(item.message)}</p>
            ${replyBlock}
            ${adminReplyBox}
          </div>
        `;
      })
      .join('')}</div>`;

    els.supportMessagesBox.querySelectorAll('.admin-reply-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = form.dataset.replyId;
        const input = form.querySelector('input');
        const reply = input.value.trim();
        try {
          const r = await fetch(`/api/support/${encodeURIComponent(id)}/reply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify({ reply }),
          });
          const resp = await r.json();
          if (!r.ok) throw new Error(resp.error || 'Failed to reply');
          loadSupportItems();
        } catch (err) {
          els.supportError.textContent = err.message;
          els.supportError.classList.remove('hidden');
        }
      });
    });
  } catch (err) {
    els.supportMessagesBox.innerHTML = `<div class="empty-state"><p>${escapeHtml(err.message)}</p></div>`;
  }
}

function openSupportModal() {
  const isGuest = !state.token;
  els.guestFeedbackFields.classList.toggle('hidden', !isGuest);
  els.guestHelpFields.classList.toggle('hidden', !isGuest);
  switchSupportTab('feedback');
  els.supportModal.classList.remove('hidden');
  loadSupportItems();
}

els.supportBtn.addEventListener('click', openSupportModal);
els.authSupportBtn?.addEventListener('click', openSupportModal);

els.supportCloseBtn.addEventListener('click', () => els.supportModal.classList.add('hidden'));
els.supportModal.addEventListener('click', (e) => {
  if (e.target === els.supportModal) els.supportModal.classList.add('hidden');
});

document.querySelectorAll('[data-support-tab]').forEach((btn) => {
  btn.addEventListener('click', () => switchSupportTab(btn.dataset.supportTab));
});

els.feedbackForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearSupportNotices();
  try {
    const guestEmail = els.guestFbEmail.value.trim();
    const res = await fetch('/api/support', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        type: 'feedback',
        rating: els.feedbackRating.value,
        message: els.feedbackMsg.value.trim(),
        guestName: els.guestFbName.value.trim(),
        guestEmail,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to submit feedback');
    if (guestEmail) localStorage.setItem('ipo_ep_guest_email', guestEmail.toLowerCase());
    els.feedbackMsg.value = '';
    els.supportSuccess.textContent = 'Thank you! Your feedback has been submitted.';
    els.supportSuccess.classList.remove('hidden');
    loadSupportItems();
  } catch (err) {
    els.supportError.textContent = err.message;
    els.supportError.classList.remove('hidden');
  }
});

els.helpForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearSupportNotices();
  try {
    const guestEmail = els.guestHelpEmail.value.trim();
    const res = await fetch('/api/support', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        type: 'help',
        subject: els.helpSubject.value.trim(),
        message: els.helpMsg.value.trim(),
        guestName: els.guestHelpName.value.trim(),
        guestEmail,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to submit issue');
    if (guestEmail) localStorage.setItem('ipo_ep_guest_email', guestEmail.toLowerCase());
    els.helpSubject.value = '';
    els.helpMsg.value = '';
    els.supportSuccess.textContent = 'Your issue has been submitted! We will reply shortly.';
    els.supportSuccess.classList.remove('hidden');
    loadSupportItems();
  } catch (err) {
    els.supportError.textContent = err.message;
    els.supportError.classList.remove('hidden');
  }
});

// Auto-refresh every 30s for always-live Expected Profit & Subscription (only when logged in)
setInterval(() => {
  if (!state.token) return;
  state.countdown -= 1;
  if (state.countdown <= 0) {
    loadIpos();
  } else {
    updateLiveBadge();
  }
}, 1000);

// Check existing session on startup
(async function initSession() {
  if (!state.token) return;
  try {
    const res = await fetch('/api/auth/me', { headers: authHeaders() });
    if (!res.ok) throw new Error('Session expired');
    const data = await res.json();
    completeLogin(state.token, data.user);
  } catch {
    logoutUser();
  }
})();
