(function () {
  'use strict';
  const { SessionLog, dailySessions, KEY } = ShowerSessions;
  const byId = id => document.getElementById(id);
  const getStorage = () => {
    try { return window.localStorage; }
    catch { return {getItem(){throw Error('Unavailable')},setItem(){throw Error('Unavailable')}}; }
  };
  const storage = getStorage();
  const status = byId('log-status');
  const dialog = byId('session-dialog');
  const days = byId('log-days');
  let log = new SessionLog(storage);
  const unsaved = new Map();
  let request = null, release = null, pagePaused = false;
  let trackingError = '';
  const visible = () => !pagePaused && !document.hidden;

  function duration(ms) {
    const sec = Math.floor(ms / 1000);
    const min = Math.floor(sec / 60);
    return min + ':' + String(sec % 60).padStart(2, '0');
  }
  function time(at, timezone) {
    const opts = {hour:'numeric', minute:'2-digit'};
    try { return new Intl.DateTimeFormat(undefined,{...opts,timeZone:timezone}).format(at); }
    catch { return new Intl.DateTimeFormat(undefined,opts).format(at); }
  }
  function showStatus() {
    const value = trackingError || log.error || (release && log.state.active
      ? 'Recording now'
      : request ? 'Waiting for the other clock tab' : 'Saved on this device');
    if (status.textContent !== value) status.textContent = value;
  }
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function completed() {
    const saved = new SessionLog(storage);
    // A failed write does not make an unsaved row disappear from this open tab.
    const records = new Map(saved.state.sessions.map(row => [row.id,row]));
    unsaved.forEach(row => { if (!records.has(row.id)) records.set(row.id,row); });
    log.state.sessions.forEach(row => { if (!records.has(row.id)) records.set(row.id,row); });
    saved.state.sessions = [...records.values()];
    return saved;
  }
  function render() {
    showStatus();
    const entries = completed().state.sessions;
    byId('session-count').textContent = entries.length + ' completed';
    const groups = dailySessions(entries);
    if (!groups.length) {
      days.replaceChildren(make('p','log-empty','No completed sessions yet.'));
      return;
    }
    const max = groups.reduce((a, d) => Math.max(a, d.durationMs), 0);
    const nodes = groups.map(day => {
      const section = make('section','log-day');
      const header = make('div','log-day-header');
      const date = new Date(day.date + 'T12:00:00Z');
      const heading = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(date);
      header.append(make('h3','',heading),make('strong','log-duration',duration(day.durationMs)));
      const list = make('ul','log-sessions');
      for (const row of day.sessions) {
        const item = make('li','log-row');
        const label = time(row.start,row.timezone) + ' – ' + time(row.end,row.timezone);
        const interval = make('span','log-time',label);
        if (row.estimated) interval.append(make('small','log-estimate','Estimated end'));
        item.append(interval, make('span','log-duration',duration(row.durationMs)));
        list.append(item);
      }
      const meter = make('div','log-meter');
      meter.setAttribute('aria-hidden','true');
      const fill = make('div','log-meter-fill');
      fill.style.width = 100 * day.durationMs / max + '%';
      meter.append(fill);
      section.append(header,meter,list);
      return section;
    });
    days.replaceChildren(...nodes);
  }
  function update() { if (dialog.open) render(); else showStatus(); }
  function begin() {
    if (!visible() || request) return;
    if (!navigator.locks) { trackingError = 'This browser cannot record sessions. Open the clock in an updated browser.'; update(); return; }
    const controller = new AbortController();
    request = controller;
    trackingError = '';
    navigator.locks.request('shower-clock-tracking', {signal:controller.signal}, async () => {
      if (!visible()) return;
      log = new SessionLog(storage);
      const ids = new Set(log.state.sessions.map(row => row.id));
      unsaved.forEach(row => { if (!ids.has(row.id)) log.state.sessions.push(row); });
      const previous = log.recover();
      if (previous && log.error) unsaved.set(previous.id,previous);
      const active = log.start();
      if (active) unsaved.clear();
      if (!active) { trackingError = log.error || 'Could not start recording on this device.'; return; }
      await new Promise(resolve => {
        release = resolve;
        window.resetSessionTimer(active.start);
        update();
      });
    }).catch(error => {
      if (error.name !== 'AbortError') trackingError = 'Could not start recording on this device.';
    }).finally(() => {
      release = null;
      request = null;
      // Visibility may have changed while the old owner was releasing its lock.
      if (visible() && !trackingError) begin(); else update();
    });
    update();
  }
  function end(reason) {
    if (release) {
      const row = log.finish(reason);
      if (row && log.error) unsaved.set(row.id,row);
      else if (!log.error) unsaved.clear();
      const unlock = release;
      release = null;
      unlock();
    } else if (request) {
      // Do not keep a hidden tab queued ahead of an eligible clock instance.
      request.abort();
    }
    update();
  }
  document.addEventListener('visibilitychange', () => visible() ? begin() : end('hidden'));
  window.addEventListener('pagehide', () => { pagePaused = true; end('pagehide'); });
  window.addEventListener('pageshow', () => { pagePaused = false; if (visible()) begin(); });
  window.addEventListener('storage', e => { if (e.key === KEY && dialog.open) render(); });
  setInterval(() => { if (visible() && release) { log.heartbeat(); if (!log.error) unsaved.clear(); showStatus(); } }, 15000);
  byId('session-log-btn').addEventListener('click', e => {
    e.stopPropagation();
    render();
    dialog.showModal();
  });
  dialog.addEventListener('click', e => e.stopPropagation());
  byId('log-close').addEventListener('click', () => dialog.close());
  byId('log-export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([completed().csv()], {type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'shower-clock-log.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  begin();
  showStatus();
})();
