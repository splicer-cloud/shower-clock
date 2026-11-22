/* Durable foreground-session log. No network credentials are bundled here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShowerSessions = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const KEY = 'shower-clock.sessions.v1';
  const MIN_SESSION_MS = 60 * 1000;
  const qualifies = session => session && Number.isFinite(session.start) && Number.isFinite(session.end) &&
    Number.isFinite(session.durationMs) && session.durationMs >= MIN_SESSION_MS;
  const uuid = () => globalThis.crypto.randomUUID();
  class SessionLog {
    constructor(storage, now = Date.now, id = uuid) {
      this.storage = storage; this.now = now; this.id = id; this.error = null;
      this.state = { version: 1, active: null, sessions: [] };
      try {
        const raw = storage.getItem(KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved.version !== 1 || !Array.isArray(saved.sessions)) throw new Error('Invalid saved log');
          this.state = saved;
          this.state.sessions = this.state.sessions.filter(qualifies);
        }
      } catch (e) { this.error = 'Saved log could not be read. Export before clearing browser data.'; this.blocked = true; }
    }
    save() {
      if (this.blocked) return false;
      try { const raw = this.storage.getItem(KEY);
        if (raw) {
          const disk = JSON.parse(raw);
          const all = new Map((disk.sessions || []).map(s => [s.id, s]));
          this.state.sessions.forEach(s => all.set(s.id, s));
          this.state.sessions = [...all.values()].filter(qualifies);
        }
        this.storage.setItem(KEY, JSON.stringify(this.state)); this.error = null; return true; }
      catch (e) { this.error = 'Could not save on this device. Keep this page open and export your log.'; return false; }
    }
    recover() {
      if (!this.state.active) return;
      // An OS kill may omit the final visibility event. Never invent an exact end.
      return this.finish('interrupted', this.state.active.lastSeen, true);
    }
    start() {
      if (this.blocked) return null;
      if (this.state.active) return this.state.active;
      const t = this.now();
      this.state.active = { id: this.id(), start: t, lastSeen: t, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
      if (!this.save()) { this.state.active = null; return null; }
      return this.state.active;
    }
    heartbeat() { if (this.state.active) { this.state.active.lastSeen = this.now(); this.save(); } }
    finish(reason = 'hidden', at = this.now(), estimated = false) {
      const a = this.state.active; if (!a) return null;
      const end = Math.max(a.start, at);
      if (end - a.start < MIN_SESSION_MS) {
        this.state.active = null; this.save(); return null;
      }
      const row = { id: a.id, start: a.start, end, durationMs: end - a.start, timezone: a.timezone,
        reason, estimated };
      this.state.sessions.push(row); this.state.active = null; this.save(); return row;
    }
    csv() {
      const quote = s => '"' + String(s).replaceAll('"', '""') + '"';
      const rows = [['Date','Shower start','Shower end','Duration (seconds)','Time zone','End status','Session ID']];
      for (const s of this.state.sessions) rows.push([
        localDay(s),
        new Date(s.start).toISOString(), new Date(s.end).toISOString(), s.durationMs / 1000,
        s.timezone, s.estimated ? 'Estimated: app interrupted' : s.reason, s.id
      ]);
      return rows.map(r => r.map(quote).join(',')).join('\r\n');
    }
  }
  function localDay(session) {
    const date = new Date(session.start);
    const options = {year:'numeric', month:'2-digit', day:'2-digit'};
    let parts;
    try { parts = new Intl.DateTimeFormat('en-US', {...options, timeZone: session.timezone}).formatToParts(date); }
    catch { parts = new Intl.DateTimeFormat('en-US', options).formatToParts(date); }
    const part = type => parts.find(p => p.type === type).value;
    return part('year') + '-' + part('month') + '-' + part('day');
  }
  function dailySessions(sessions) {
    const grouped = new Map();
    for (const session of sessions.filter(qualifies).sort((a,b) => b.start-a.start)) {
      const date = localDay(session);
      if (!grouped.has(date)) grouped.set(date, {date, durationMs:0, sessions:[]});
      const day = grouped.get(date);
      day.durationMs += session.durationMs;
      day.sessions.push(session);
    }
    return [...grouped.values()].sort((a,b) => b.date.localeCompare(a.date));
  }
  return { SessionLog, dailySessions, localDay, KEY, MIN_SESSION_MS };
});
