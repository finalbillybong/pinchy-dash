/* ===================================================================
   capabilities.js — Capabilities Portal View
   Shows what the agent can do: capabilities, scheduled jobs,
   integrations, and work in progress.
   =================================================================== */

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const _caps = {
  data: null,
  activeTab: 'overview',
  search: '',
  favourites: _loadFavourites(),
  expandedCategories: {},
};

function _loadFavourites() {
  try {
    const raw = localStorage.getItem('pinchy-cap-favourites');
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function _saveFavourites() {
  localStorage.setItem('pinchy-cap-favourites', JSON.stringify(_caps.favourites));
}

function _toggleFav(name) {
  const idx = _caps.favourites.indexOf(name);
  if (idx >= 0) _caps.favourites.splice(idx, 1);
  else _caps.favourites.push(name);
  _saveFavourites();
  _rerenderCapabilities();
}

function _isFav(name) {
  return _caps.favourites.includes(name);
}

// ---------------------------------------------------------------------------
// Cron schedule helpers
// ---------------------------------------------------------------------------
const _DAYS = ['sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];
const _DAYS_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function _getNextRun(schedule) {
  if (!schedule) return null;
  const s = schedule.toLowerCase().trim();
  const timeMatch = s.match(/^(\d{1,2}):(\d{2})/);
  if (!timeMatch) return null;
  const hour = parseInt(timeMatch[1], 10);
  const minute = parseInt(timeMatch[2], 10);
  const rest = s.slice(timeMatch[0].length).trim();
  const now = new Date();

  if (rest === 'daily' || rest === 'every day') {
    const today = new Date(now);
    today.setHours(hour, minute, 0, 0);
    if (today > now) return today;
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow;
  }

  const dayIndex = _DAYS.findIndex(d => rest.startsWith(d)) !== -1
    ? _DAYS.findIndex(d => rest.startsWith(d))
    : _DAYS_SHORT.findIndex(d => rest.startsWith(d));

  if (dayIndex >= 0) {
    const today = now.getDay();
    let daysUntil = dayIndex - today;
    if (daysUntil < 0) daysUntil += 7;
    if (daysUntil === 0) {
      const candidate = new Date(now);
      candidate.setHours(hour, minute, 0, 0);
      if (candidate > now) return candidate;
      daysUntil = 7;
    }
    const next = new Date(now);
    next.setDate(next.getDate() + daysUntil);
    next.setHours(hour, minute, 0, 0);
    return next;
  }

  return null;
}

function _formatNextRun(date) {
  if (!date) return '';
  const now = new Date();
  const diffMs = date.getTime() - now.getTime();
  const diffMins = Math.round(diffMs / 60000);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const isToday = date.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = date.toDateString() === tomorrow.toDateString();
  if (isToday) {
    if (diffMins < 60) return `in ${diffMins}m`;
    return `today ${timeStr}`;
  }
  if (isTomorrow) return `tomorrow ${timeStr}`;
  const dayName = date.toLocaleDateString([], { weekday: 'short' });
  return `${dayName} ${timeStr}`;
}

// ---------------------------------------------------------------------------
// Copy to clipboard helper
// ---------------------------------------------------------------------------
function _copyToClipboard(text, btnEl) {
  navigator.clipboard.writeText(text).then(() => {
    const toast = btnEl.querySelector('.cap-copy-toast');
    if (toast) {
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 1500);
    }
  });
}

// ---------------------------------------------------------------------------
// Tab rendering
// ---------------------------------------------------------------------------

function _renderCapTabs() {
  const tabs = [
    { id: 'overview',      icon: '\u{1f3e0}', label: 'Overview' },
    { id: 'capabilities',  icon: '\u{1f4cb}', label: 'Capabilities' },
    { id: 'jobs',          icon: '\u23f0',     label: 'Jobs' },
    { id: 'integrations',  icon: '\u{1f50c}', label: 'Integrations' },
    { id: 'wip',           icon: '\u{1f6a7}', label: 'WIP' },
  ];
  return `
    <div class="cap-tabs">
      ${tabs.map(t => `
        <button class="cap-tab ${_caps.activeTab === t.id ? 'active' : ''}"
                onclick="_switchCapTab('${t.id}')">
          <span class="cap-tab-icon">${t.icon}</span>
          <span class="cap-tab-label">${t.label}</span>
        </button>
      `).join('')}
    </div>
  `;
}

function _switchCapTab(tabId) {
  _caps.activeTab = tabId;
  _caps.search = '';
  _rerenderCapabilities();
}

// ---------------------------------------------------------------------------
// Overview tab
// ---------------------------------------------------------------------------

function _renderOverview() {
  const data = _caps.data;
  if (!data) return '<div class="empty-state"><p>No capabilities data loaded.</p></div>';

  const totalCaps = (data.categories || []).reduce((sum, cat) => sum + cat.capabilities.length, 0);
  const connectedCount = (data.integrations || []).filter(i => i.status === 'connected').length;
  const totalIntegrations = (data.integrations || []).length;
  const activeJobs = (data.cronJobs || []).filter(j => j.status === 'active').length;
  const wipActive = (data.wip || []).filter(w => w.status === 'in_progress').length;

  // Next upcoming job
  const jobsWithNext = (data.cronJobs || [])
    .filter(j => j.status === 'active')
    .map(j => ({ ...j, nextRun: _getNextRun(j.schedule) }))
    .filter(j => j.nextRun)
    .sort((a, b) => a.nextRun - b.nextRun);
  const nextJob = jobsWithNext[0];

  // Favourite capabilities
  const favCaps = [];
  for (const cat of data.categories || []) {
    for (const cap of cat.capabilities) {
      if (_isFav(cap.name)) {
        favCaps.push({ ...cap, categoryIcon: cat.icon });
      }
    }
  }

  // Active WIP
  const activeWip = (data.wip || []).filter(w => w.status === 'in_progress');

  return `
    <div class="stats-grid" style="margin-bottom:20px;">
      <div class="card fade-in">
        <div class="card-title">Capabilities</div>
        <div class="stat-value color-primary">${totalCaps}</div>
        <div class="stat-trend">${(data.categories || []).length} categories</div>
      </div>
      <div class="card fade-in">
        <div class="card-title">Connected</div>
        <div class="stat-value color-success">${connectedCount}/${totalIntegrations}</div>
        <div class="stat-trend">integrations</div>
      </div>
      <div class="card fade-in">
        <div class="card-title">Active Jobs</div>
        <div class="stat-value color-warning">${activeJobs}</div>
        <div class="stat-trend">scheduled tasks</div>
      </div>
      <div class="card fade-in">
        <div class="card-title">In Progress</div>
        <div class="stat-value color-purple">${wipActive}</div>
        <div class="stat-trend">work items</div>
      </div>
    </div>

    ${nextJob ? `
      <div class="card fade-in" style="margin-bottom:16px;cursor:pointer;" onclick="_switchCapTab('jobs')">
        <div class="card-title">Next Scheduled</div>
        <div class="data-row" style="border-bottom:none;padding:8px 0 0;">
          <div class="data-row-left">
            <div class="data-row-title">
              <span class="status-dot online" style="display:inline-block;margin-right:8px;"></span>
              ${escapeAttr(nextJob.name)}
            </div>
            <div class="data-row-sub">${escapeAttr(nextJob.description)}</div>
          </div>
          <div class="data-row-right">
            <div class="data-row-value">${_formatNextRun(nextJob.nextRun)}</div>
          </div>
        </div>
      </div>
    ` : ''}

    ${favCaps.length > 0 ? `
      <div class="card fade-in" style="margin-bottom:16px;">
        <div class="card-title">Favourites</div>
        <div class="data-list">
          ${favCaps.map(cap => `
            <div class="data-row">
              <div class="data-row-left">
                <div class="data-row-title">${cap.categoryIcon} ${escapeAttr(cap.name)}</div>
                <div class="data-row-sub">${escapeAttr(cap.description)}</div>
              </div>
              <div class="data-row-right">
                <button class="cap-fav-btn active" onclick="_toggleFav('${escapeAttr(cap.name)}')" title="Remove from favourites">&#9733;</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    ${activeWip.length > 0 ? `
      <div class="card fade-in">
        <div class="card-title">Active Development</div>
        <div class="data-list">
          ${activeWip.map(w => `
            <div class="data-row" style="cursor:pointer;" onclick="_switchCapTab('wip')">
              <div class="data-row-left">
                <div class="data-row-title">\u{1f6a7} ${escapeAttr(w.name)}</div>
                <div class="data-row-sub">${escapeAttr(w.note || w.description)}</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

// ---------------------------------------------------------------------------
// Capabilities tab (searchable, expandable categories)
// ---------------------------------------------------------------------------

function _renderCapabilitiesList() {
  const data = _caps.data;
  if (!data || !data.categories) return '<div class="empty-state"><p>No capabilities data.</p></div>';

  const q = _caps.search.toLowerCase().trim();
  let categories = data.categories;

  if (q) {
    categories = categories.map(cat => {
      const catMatch = cat.name.toLowerCase().includes(q);
      const filtered = cat.capabilities.filter(cap =>
        catMatch ||
        cap.name.toLowerCase().includes(q) ||
        cap.description.toLowerCase().includes(q) ||
        (cap.triggers || []).some(t => t.toLowerCase().includes(q)) ||
        (cap.examples || []).some(e => e.toLowerCase().includes(q))
      );
      if (filtered.length === 0) return null;
      return { ...cat, capabilities: filtered };
    }).filter(Boolean);
  }

  if (categories.length === 0) {
    return `<div class="empty-state"><p>No capabilities match "${escapeAttr(_caps.search)}"</p></div>`;
  }

  return `
    <div class="toolbar" style="margin-bottom:16px;">
      ${searchBoxHTML('Search capabilities...', 'capSearchInput')}
    </div>
    <div class="cap-categories">
      ${categories.map(cat => _renderCategoryCard(cat)).join('')}
    </div>
  `;
}

function _renderCategoryCard(cat) {
  const isExpanded = _caps.expandedCategories[cat.name];
  return `
    <div class="card cap-category-card fade-in" style="margin-bottom:10px;">
      <button class="cap-category-header" onclick="_toggleCategory('${escapeAttr(cat.name)}')">
        <span class="cap-category-icon">${cat.icon}</span>
        <span class="cap-category-name">${escapeAttr(cat.name)}</span>
        <span class="tag tag-primary" style="font-size:0.7rem;">${cat.capabilities.length}</span>
        <span class="cap-chevron ${isExpanded ? 'open' : ''}">\u203a</span>
      </button>
      ${isExpanded ? `
        <div class="cap-category-body">
          ${cat.capabilities.map(cap => _renderCapabilityItem(cap)).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function _renderCapabilityItem(cap) {
  const fav = _isFav(cap.name);
  return `
    <div class="cap-item">
      <div class="cap-item-header">
        <span class="cap-item-name">${escapeAttr(cap.name)}</span>
        <button class="cap-fav-btn ${fav ? 'active' : ''}" onclick="_toggleFav('${escapeAttr(cap.name)}')"
                title="${fav ? 'Remove from favourites' : 'Add to favourites'}">
          ${fav ? '&#9733;' : '&#9734;'}
        </button>
      </div>
      ${cap.description ? `<p class="cap-item-desc">${escapeAttr(cap.description)}</p>` : ''}
      ${(cap.triggers || []).length > 0 ? `
        <div class="cap-triggers">
          ${cap.triggers.map(t => `
            <button class="cap-trigger-chip" onclick="_copyToClipboard('${escapeAttr(t)}', this)" title='Copy "${escapeAttr(t)}"'>
              ${escapeAttr(t)}
              <span class="cap-copy-toast">Copied!</span>
            </button>
          `).join('')}
        </div>
      ` : ''}
      ${(cap.examples || []).length > 0 ? `
        <div class="cap-examples">
          ${cap.examples.map(ex => `
            <button class="cap-example-text" onclick="_copyToClipboard('${escapeAttr(ex)}', this)" title='Copy "${escapeAttr(ex)}"'>
              "${escapeAttr(ex)}"
              <span class="cap-copy-toast">Copied!</span>
            </button>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function _toggleCategory(name) {
  _caps.expandedCategories[name] = !_caps.expandedCategories[name];
  _rerenderCapabilities();
}

// ---------------------------------------------------------------------------
// Jobs tab
// ---------------------------------------------------------------------------

function _renderJobs() {
  const jobs = (_caps.data || {}).cronJobs || [];
  if (jobs.length === 0) return '<div class="empty-state"><p>No scheduled jobs configured.</p></div>';

  return `
    <div class="cap-cards-list">
      ${jobs.map(job => {
        const nextRun = job.status === 'active' ? _getNextRun(job.schedule) : null;
        const nextStr = _formatNextRun(nextRun);
        const statusClass = job.status === 'active' ? 'online' : 'warning';
        return `
          <div class="card fade-in" style="margin-bottom:10px;">
            <div class="data-row" style="border-bottom:none;padding:0;">
              <div class="data-row-left">
                <div class="data-row-title">
                  <span class="status-dot ${statusClass}" style="display:inline-block;margin-right:8px;"></span>
                  ${escapeAttr(job.name)}
                </div>
                <div class="data-row-sub" style="margin-top:4px;">
                  <span class="tag tag-primary" style="font-size:0.7rem;margin-right:6px;">${escapeAttr(job.schedule)}</span>
                  ${nextStr ? `<span style="color:var(--text-muted);font-size:0.78rem;">Next: ${nextStr}</span>` : ''}
                </div>
                ${job.description ? `<div class="data-row-sub" style="margin-top:4px;">${escapeAttr(job.description)}</div>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Integrations tab
// ---------------------------------------------------------------------------

function _renderIntegrations() {
  const integrations = (_caps.data || {}).integrations || [];
  if (integrations.length === 0) return '<div class="empty-state"><p>No integrations configured.</p></div>';

  return `
    <div class="cap-cards-list">
      ${integrations.map(item => {
        const statusClass = item.status === 'connected' ? 'online' : 'offline';
        const statusIcon = item.status === 'connected' ? '\u25cf' : '\u25cb';
        return `
          <div class="card fade-in" style="margin-bottom:10px;">
            <div class="data-row" style="border-bottom:none;padding:0;">
              <div class="data-row-left" style="flex-direction:row;align-items:center;gap:14px;">
                <span style="font-size:1.4rem;flex-shrink:0;">${item.icon}</span>
                <div style="flex:1;min-width:0;">
                  <div class="data-row-title">${escapeAttr(item.name)}</div>
                  ${item.description ? `<div class="data-row-sub">${escapeAttr(item.description)}</div>` : ''}
                </div>
              </div>
              <div class="data-row-right">
                <span class="status-dot ${statusClass}"></span>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// WIP tab
// ---------------------------------------------------------------------------

function _renderWip() {
  const items = (_caps.data || {}).wip || [];
  if (items.length === 0) return '<div class="empty-state"><p>No work in progress.</p></div>';

  return `
    <div class="cap-cards-list">
      ${items.map(item => {
        const isActive = item.status === 'in_progress';
        const badgeClass = isActive ? 'tag-warning' : 'tag-primary';
        const badgeText = isActive ? 'In Progress' : 'Planned';
        return `
          <div class="card fade-in" style="margin-bottom:10px;${isActive ? 'border-left:3px solid var(--warning);' : ''}">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <span class="tag ${badgeClass}">${badgeText}</span>
              <span style="font-weight:600;font-size:0.93rem;">${escapeAttr(item.name)}</span>
            </div>
            ${item.description ? `<p style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:4px;">${escapeAttr(item.description)}</p>` : ''}
            ${item.note ? `<p style="font-size:0.82rem;color:var(--warning);font-style:italic;">${escapeAttr(item.note)}</p>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Main render
// ---------------------------------------------------------------------------

function _rerenderCapabilities() {
  const container = document.getElementById('viewContainer');
  if (!container || App.currentView !== 'capabilities') return;

  let tabContent = '';
  switch (_caps.activeTab) {
    case 'overview':      tabContent = _renderOverview(); break;
    case 'capabilities':  tabContent = _renderCapabilitiesList(); break;
    case 'jobs':          tabContent = _renderJobs(); break;
    case 'integrations':  tabContent = _renderIntegrations(); break;
    case 'wip':           tabContent = _renderWip(); break;
    default:              tabContent = _renderOverview();
  }

  const meta = (_caps.data || {}).meta || {};
  const footer = meta.lastUpdated
    ? `<div style="text-align:center;padding:16px 0 0;font-size:0.78rem;color:var(--text-muted);">Updated: ${timeAgo(meta.lastUpdated)} &middot; v${meta.version || '?'}</div>`
    : '';

  container.innerHTML = `
    ${_renderCapTabs()}
    ${_caps.activeTab === 'capabilities' ? '' : `<div style="margin-bottom:8px;"></div>`}
    ${tabContent}
    ${footer}
  `;

  // Bind search input if present
  const searchInput = document.getElementById('capSearchInput');
  if (searchInput) {
    searchInput.value = _caps.search;
    searchInput.addEventListener('input', (e) => {
      _caps.search = e.target.value;
      _rerenderCapabilities();
      // Re-focus and restore cursor position
      const newInput = document.getElementById('capSearchInput');
      if (newInput) {
        newInput.focus();
        newInput.setSelectionRange(newInput.value.length, newInput.value.length);
      }
    });
  }
}

registerView('capabilities', async function renderCapabilities() {
  // Fetch capabilities data
  const data = await apiFetch('/api/capabilities');
  _caps.data = data || {};
  _caps.activeTab = 'overview';
  _caps.search = '';
  _caps.expandedCategories = {};

  let tabContent = '';
  switch (_caps.activeTab) {
    case 'overview':      tabContent = _renderOverview(); break;
    case 'capabilities':  tabContent = _renderCapabilitiesList(); break;
    case 'jobs':          tabContent = _renderJobs(); break;
    case 'integrations':  tabContent = _renderIntegrations(); break;
    case 'wip':           tabContent = _renderWip(); break;
    default:              tabContent = _renderOverview();
  }

  const meta = (_caps.data || {}).meta || {};
  const footer = meta.lastUpdated
    ? `<div style="text-align:center;padding:16px 0 0;font-size:0.78rem;color:var(--text-muted);">Updated: ${timeAgo(meta.lastUpdated)} &middot; v${meta.version || '?'}</div>`
    : '';

  return `
    ${_renderCapTabs()}
    <div style="margin-bottom:8px;"></div>
    ${tabContent}
    ${footer}
  `;
});
