(function () {
  'use strict';

  // Quick Routine Maker for the RDS4 "Offered Courses" page.
  // The page sits behind a Cloudflare check, so this script waits until the
  // real course table shows up (and DataTables has set it up) before it adds
  // anything. It can also run on a different address the student picks in the
  // toolbar popup, so nothing here assumes a fixed host.
  if (window.__gpapQrmLoaded) return;
  window.__gpapQrmLoaded = true;

  function track(name, params) {
    try {
      chrome.runtime.sendMessage({ type: 'gpap_analytics_event', name, params: params || {} });
    } catch (e) { /* analytics must never break the extension */ }
  }

  const STORE_KEY = 'gpap_qrm_v1';
  const TOTAL_PLANS = 5;
  const PLAN_COLORS = ['#e11d48', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6'];
  const WAIT_LIMIT_MS = 3 * 60 * 1000;
  const DATATABLES_GRACE_MS = 4000;
  const MAX_RESULTS = 40;
  const MAX_IMPORT = 40;
  const REVIEW_URL = 'https://chromewebstore.google.com/detail/koekeocjmjcbinjpfpijockklageaknd/reviews';
  const NSUMATE_URL = 'https://nsumate.com/';
  const COMMUNITY_LINKS = [
    { id: 'telegram', label: 'Telegram', title: 'Join the NSUers community on Telegram', href: 'https://t.me/nsu_advising_helper_bot_channel' },
    { id: 'messenger', label: 'Messenger', title: 'Join the NSUers community on Messenger', href: 'https://m.me/cm/9G3yBPWO-98_lW6V/?send_source=cm:copy_invite_link' },
    { id: 'facebook', label: 'Facebook', title: 'Follow NSUmate on Facebook', href: 'https://www.facebook.com/profile.php?id=61597076346593' }
  ];

  const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const DAY_LETTER = { A: 'Sat', S: 'Sun', M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri' };

  // NSU final exams follow the class slot: courses in the same day pair
  // (ST, MW, RA) whose slots share an exam date sit their finals on the same
  // day. Same rules as NSUmate's Quick Planner, so both give the same warning.
  const DAY_TO_EXAM_GROUP = { Sun: 'ST', Tue: 'ST', Mon: 'MW', Wed: 'MW', Thu: 'RA', Sat: 'RA' };
  const EXAM_SLOTS = new Map([
    [slotKey('08:00 AM', '09:30 AM'), 1],
    [slotKey('11:20 AM', '12:50 PM'), 1],
    [slotKey('02:40 PM', '04:10 PM'), 1],
    [slotKey('09:40 AM', '11:10 AM'), 2],
    [slotKey('01:00 PM', '02:30 PM'), 2],
    [slotKey('04:20 PM', '05:50 PM'), 2]
  ]);

  // ---------- small helpers ----------

  function h(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach((key) => {
        const value = props[key];
        if (value === undefined || value === null || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value; // only used with our own static SVG
        else if (key === 'style') node.style.cssText = value;
        else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? '' : value);
      });
    }
    (children || []).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
    import: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    star: '<path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4L12 17.4l-5.7 3 1.1-6.4-4.6-4.5 6.4-.9Z"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8Z"/>',
    telegram: '<path d="M21 4 3 11l6 2 2 6 3.5-4 4.5 3.5Z"/><path d="M9 13 21 4"/>',
    messenger: '<path d="M12 3c-5 0-9 3.7-9 8.3 0 2.6 1.3 4.9 3.3 6.4V21l3-1.7c.9.3 1.8.4 2.7.4 5 0 9-3.7 9-8.4S17 3 12 3Z"/><path d="m7.5 13.5 3-3 2.5 2 3.5-3"/>',
    facebook: '<path d="M15 3h-2.5A3.5 3.5 0 0 0 9 6.5V9H6.5v3.5H9V21h3.5v-8.5H15l.5-3.5h-3V7a1 1 0 0 1 1-1H15Z"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
  };

  function icon(name, cls) {
    return h('span', {
      class: 'qrm-icon' + (cls ? ' ' + cls : ''),
      'aria-hidden': 'true',
      html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`
    });
  }

  function timeToMinutes(t) {
    const m = String(t).trim().match(/^(\d{1,2}):(\d{2})\s*([AP]M)$/i);
    if (!m) return NaN;
    let hour = Number(m[1]);
    const ampm = m[3].toUpperCase();
    if (ampm === 'PM' && hour !== 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    return hour * 60 + Number(m[2]);
  }

  function minutesToTime(mins) {
    let hour = Math.floor(mins / 60);
    const min = mins % 60;
    const ampm = hour >= 12 ? 'PM' : 'AM';
    if (hour === 0) hour = 12;
    else if (hour > 12) hour -= 12;
    return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')} ${ampm}`;
  }

  function slotKey(start, end) {
    return `${timeToMinutes(start)}-${timeToMinutes(end)}`;
  }

  // "MW 01:00 PM - 02:30 PM" (RDS4) or "01:00 PM - 02:30 PM MW" (older RDS)
  function parseTime(text) {
    const s = String(text || '').trim().replace(/\s+/g, ' ');
    let m = s.match(/^([A-Z]+) (\d{1,2}:\d{2} [AP]M) ?- ?(\d{1,2}:\d{2} [AP]M)$/i);
    let days, start, end;
    if (m) { [, days, start, end] = m; }
    else {
      m = s.match(/^(\d{1,2}:\d{2} [AP]M) ?- ?(\d{1,2}:\d{2} [AP]M) ([A-Z]+)$/i);
      if (!m) return null;
      [, start, end, days] = m;
    }
    const dayList = days.toUpperCase().split('').map((d) => DAY_LETTER[d]);
    if (!dayList.length || dayList.some((d) => !d)) return null;
    const startMin = timeToMinutes(start);
    const endMin = timeToMinutes(end);
    if (!(endMin > startMin)) return null;
    return { start: start.toUpperCase(), end: end.toUpperCase(), startMin, endMin, days: [...new Set(dayList)] };
  }

  function dayLetters(days) {
    const byDay = {};
    Object.keys(DAY_LETTER).forEach((letter) => { byDay[DAY_LETTER[letter]] = letter; });
    return days.map((d) => byDay[d] || '').join('');
  }

  function courseTimeLabel(c) {
    return `${dayLetters(c.days)} ${c.start} - ${c.end}`;
  }

  function courseKey(code, section) {
    return `${String(code).trim().toUpperCase()}|${String(section).trim()}`;
  }

  function compareSections(a, b) {
    return a.code.localeCompare(b.code) || String(a.section).localeCompare(String(b.section), undefined, { numeric: true });
  }

  // ---------- state ----------

  let state = { current: 0, plans: [[], [], [], [], []], open: true, creditMin: false };
  const sections = new Map(); // "CODE|SEC" -> { code, section, faculty, time, room, seats, parsed }
  let sectionList = [];
  let table = null;
  let colIndex = null;
  let ui = null;

  function plan(index) {
    return state.plans[index === undefined ? state.current : index];
  }

  function isInPlan(key, index) {
    return plan(index).some((c) => courseKey(c.code, c.section) === key);
  }

  function normalizeState(raw) {
    const next = { current: 0, plans: [], open: true, creditMin: false };
    const src = raw && typeof raw === 'object' ? raw : {};
    for (let i = 0; i < TOTAL_PLANS; i++) {
      const list = Array.isArray(src.plans) && Array.isArray(src.plans[i]) ? src.plans[i] : [];
      next.plans.push(list.map(cleanCourse).filter(Boolean));
    }
    const cur = Number(src.current);
    next.current = Number.isInteger(cur) && cur >= 0 && cur < TOTAL_PLANS ? cur : 0;
    next.open = src.open !== false;
    next.creditMin = src.creditMin === true;
    return next;
  }

  function cleanCourse(c) {
    if (!c || typeof c !== 'object') return null;
    const start = String(c.start || '');
    const end = String(c.end || '');
    const startMin = timeToMinutes(start);
    const endMin = timeToMinutes(end);
    const days = Array.isArray(c.days) ? c.days.filter((d) => DAYS.includes(d)) : [];
    if (!c.code || !(endMin > startMin) || !days.length) return null;
    return {
      code: String(c.code).slice(0, 20),
      section: String(c.section || '').slice(0, 10),
      faculty: String(c.faculty || '').slice(0, 20),
      room: String(c.room || '').slice(0, 20),
      start, end, startMin, endMin, days
    };
  }

  function saveState() {
    chrome.storage.local.set({ [STORE_KEY]: state });
  }

  // ---------- clash logic ----------

  function overlaps(a, b) {
    return a.days.some((d) => b.days.includes(d)) && a.startMin < b.endMin && b.startMin < a.endMin;
  }

  function examInfo(c) {
    const dateGroup = EXAM_SLOTS.get(`${c.startMin}-${c.endMin}`);
    if (!dateGroup) return null;
    const groups = new Set(c.days.map((d) => DAY_TO_EXAM_GROUP[d]).filter(Boolean));
    return groups.size ? { dateGroup, groups } : null;
  }

  function sameExamDay(a, b) {
    const ea = examInfo(a);
    const eb = examInfo(b);
    if (!ea || !eb || ea.dateGroup !== eb.dateGroup) return false;
    return [...ea.groups].some((g) => eb.groups.has(g));
  }

  // Clashes a section would cause if it joined a plan (ignores itself).
  function clashesWithPlan(sec, index) {
    const parsed = sec.parsed || sec;
    const key = courseKey(sec.code, sec.section);
    const others = plan(index).filter((c) => courseKey(c.code, c.section) !== key);
    return {
      time: others.filter((c) => overlaps(parsed, c)),
      exam: others.filter((c) => sameExamDay(parsed, c))
    };
  }

  function planTimeClashes(list) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const days = a.days.filter((d) => b.days.includes(d));
        if (days.length && a.startMin < b.endMin && b.startMin < a.endMin) {
          out.push({ a, b, i, j, days, from: Math.max(a.startMin, b.startMin), to: Math.min(a.endMin, b.endMin) });
        }
      }
    }
    return out;
  }

  function planExamClashes(list) {
    const groups = new Map();
    list.forEach((c) => {
      const info = examInfo(c);
      if (!info) return;
      info.groups.forEach((g) => {
        const key = `${g}|${info.dateGroup}`;
        if (!groups.has(key)) groups.set(key, { dayGroup: g, dateGroup: info.dateGroup, courses: [] });
        groups.get(key).courses.push(c);
      });
    });
    return [...groups.values()].filter((g) => g.courses.length > 1);
  }

  // ---------- add / remove ----------

  function toPlanCourse(sec) {
    const p = sec.parsed;
    return {
      code: sec.code, section: sec.section, faculty: sec.faculty, room: sec.room,
      start: p.start, end: p.end, startMin: p.startMin, endMin: p.endMin, days: p.days.slice()
    };
  }

  function addToPlan(sec, index) {
    if (!sec.parsed) return;
    const key = courseKey(sec.code, sec.section);
    if (isInPlan(key, index)) return;
    plan(index).push(toPlanCourse(sec));
    saveState();
    renderAll();
    track('qrm_add_course', { plan: index + 1 });
  }

  function removeFromPlan(key, index) {
    const list = plan(index);
    const at = list.findIndex((c) => courseKey(c.code, c.section) === key);
    if (at < 0) return;
    list.splice(at, 1);
    saveState();
    renderAll();
    track('qrm_remove_course', { plan: index + 1 });
  }

  function togglePlan(sec, index) {
    const key = courseKey(sec.code, sec.section);
    if (isInPlan(key, index)) removeFromPlan(key, index);
    else addToPlan(sec, index);
  }

  function switchPlan(index) {
    if (index < 0 || index >= TOTAL_PLANS || index === state.current) return;
    state.current = index;
    saveState();
    renderAll();
    track('qrm_switch_plan', { plan: index + 1 });
  }

  // ---------- share codes (same format as NSUmate, so codes work in both) ----------

  function encodePlan(list) {
    if (!list.length) return '';
    const compact = list.map((c) => [c.code, c.section, c.faculty, c.start, c.end, c.days.join('')]);
    return 'RDS2_' + btoa(unescape(encodeURIComponent(JSON.stringify(compact))));
  }

  function decodePlan(code) {
    const text = String(code || '').trim();
    if (!text.startsWith('RDS2_')) throw new Error('That doesn\'t look like a routine code. Codes start with RDS2_.');
    let data;
    try {
      data = JSON.parse(decodeURIComponent(escape(atob(text.slice(5)))));
    } catch (e) {
      throw new Error('This code is incomplete or damaged. Copy the whole code and try again.');
    }
    if (!Array.isArray(data) || !data.length) throw new Error('This code has no courses in it.');
    if (data.length > MAX_IMPORT) throw new Error(`This code has too many courses (more than ${MAX_IMPORT}).`);
    const out = data.map((item) => {
      if (!Array.isArray(item) || item.length < 6) return null;
      const [code, section, faculty, start, end, dayStr] = item.map((v) => String(v));
      const days = [];
      for (let i = 0; i < dayStr.length; i += 3) days.push(dayStr.slice(i, i + 3));
      const live = sections.get(courseKey(code, section));
      return cleanCourse({ code, section, faculty, start, end, days, room: live ? live.room : '' });
    });
    if (out.some((c) => !c)) throw new Error('Some courses in this code couldn\'t be read.');
    return out;
  }

  // ---------- reading the course table ----------

  function headerIndexes(tbl) {
    const heads = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase());
    const find = (test) => heads.findIndex(test);
    const idx = {
      course: find((t) => t === 'course' || t.startsWith('course')),
      section: find((t) => t.startsWith('section') || t === 'sec'),
      faculty: find((t) => t.startsWith('faculty')),
      time: find((t) => t === 'time' || t.startsWith('time')),
      room: find((t) => t.startsWith('room')),
      seats: find((t) => t.includes('seat'))
    };
    return idx.course >= 0 && idx.section >= 0 && idx.time >= 0 ? idx : null;
  }

  function findCourseTable(root) {
    const byId = root.querySelector('#offeredCourseTbl');
    if (byId && headerIndexes(byId)) return byId;
    return [...root.querySelectorAll('table')].find((t) => headerIndexes(t)) || null;
  }

  function readRow(cells, idx) {
    const cell = (i) => (i >= 0 && cells[i] ? cells[i].textContent.trim() : '');
    const code = cell(idx.course).toUpperCase();
    const section = cell(idx.section);
    if (!code || !section) return null;
    const time = cell(idx.time);
    return {
      code, section,
      faculty: cell(idx.faculty),
      time,
      room: cell(idx.room),
      seats: cell(idx.seats),
      parsed: parseTime(time)
    };
  }

  function rememberSection(sec) {
    if (!sec) return;
    sections.set(courseKey(sec.code, sec.section), sec);
  }

  function rebuildSectionList() {
    sectionList = [...sections.values()].sort(compareSections);
  }

  // DataTables only keeps one page of rows in the page, but RDS4 sends every
  // row in the HTML. Fetch the same page (same origin, same cookies) and read
  // the full table from it. If that fails, fall back to the rows on screen.
  async function loadAllSections() {
    try {
      const res = await fetch(location.href, { credentials: 'include', cache: 'no-store' });
      if (res.ok) {
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const full = findCourseTable(doc);
        const idx = full && headerIndexes(full);
        if (idx) {
          full.querySelectorAll('tbody tr').forEach((tr) => rememberSection(readRow(tr.children, idx)));
        }
      }
    } catch (e) {
      track('qrm_fetch_error', { message: String(e).slice(0, 100) });
    }
    rebuildSectionList();
    if (ui) {
      ui.status.textContent = sectionList.length
        ? `${sectionList.length.toLocaleString()} sections loaded`
        : 'Use the + buttons in the table below to add courses';
      renderSearch();
      renderPlanList();
    }
  }

  // ---------- table row buttons ----------

  function decorateRows() {
    if (!table || !colIndex) return;
    let learned = false;
    table.querySelectorAll('tbody tr').forEach((tr) => {
      const cells = tr.children;
      if (!tr.dataset.qrmKey) {
        const sec = readRow(cells, colIndex);
        if (!sec) return;
        tr.dataset.qrmKey = courseKey(sec.code, sec.section);
        if (!sections.has(tr.dataset.qrmKey)) { rememberSection(sec); learned = true; }
        const tools = h('span', { class: 'qrm-row-tools' });
        cells[colIndex.course].appendChild(tools);
      }
      updateRow(tr);
    });
    if (learned) rebuildSectionList();
  }

  function updateRow(tr) {
    const key = tr.dataset.qrmKey;
    const sec = sections.get(key);
    const tools = tr.querySelector('.qrm-row-tools');
    if (!sec || !tools) return;
    const added = isInPlan(key);
    tr.classList.toggle('qrm-row-added', added);
    tr.style.setProperty('--qrm-plan', PLAN_COLORS[state.current]);
    tools.textContent = '';
    if (!sec.parsed) {
      tools.appendChild(h('span', { class: 'qrm-row-tba', title: 'No class time yet, so it can\'t go in a routine', text: 'TBA' }));
      return;
    }
    if (!added) {
      const clash = clashesWithPlan(sec);
      if (clash.time.length) tools.appendChild(clashIcon('time', clash.time));
      if (clash.exam.length) tools.appendChild(clashIcon('exam', clash.exam));
    }
    const btn = h('button', {
      type: 'button',
      class: 'qrm-row-btn' + (added ? ' is-added' : ''),
      title: added ? `In Plan ${state.current + 1}. Click to choose plans` : 'Add to a routine plan',
      'aria-label': added ? `${sec.code} section ${sec.section} is in Plan ${state.current + 1}, choose plans` : `Add ${sec.code} section ${sec.section} to a plan`,
      onclick: (ev) => { ev.stopPropagation(); openPlanPicker(sec, btn); }
    }, [icon(added ? 'check' : 'plus')]);
    tools.appendChild(btn);
  }

  function clashIcon(kind, list) {
    const names = list.map((c) => `${c.code}.${c.section}`).join(', ');
    const title = kind === 'time' ? `Time clash with ${names}` : `Same-day final exam with ${names}`;
    return h('span', { class: `qrm-clash qrm-clash-${kind}`, title, 'aria-label': title }, [icon(kind === 'time' ? 'clock' : 'alert')]);
  }

  // ---------- plan picker popover ----------

  let picker = null;

  function closePlanPicker() {
    if (!picker) return;
    picker.remove();
    picker = null;
    document.removeEventListener('mousedown', onPickerOutside, true);
    document.removeEventListener('keydown', onPickerKey, true);
  }

  function onPickerOutside(ev) {
    if (picker && !picker.contains(ev.target) && !ev.target.closest('.qrm-row-btn, .qrm-result-btn')) closePlanPicker();
  }

  function onPickerKey(ev) {
    if (ev.key === 'Escape') closePlanPicker();
  }

  function openPlanPicker(sec, anchor) {
    const same = picker && picker.dataset.key === courseKey(sec.code, sec.section);
    closePlanPicker();
    if (same) return;
    picker = h('div', { class: 'qrm-picker', role: 'dialog', 'aria-label': `Plans for ${sec.code} section ${sec.section}` });
    picker.dataset.key = courseKey(sec.code, sec.section);
    fillPlanPicker(sec);
    document.body.appendChild(picker);
    const rect = anchor.getBoundingClientRect();
    const width = picker.offsetWidth;
    let left = rect.left + window.scrollX + rect.width / 2 - width / 2;
    left = Math.max(8 + window.scrollX, Math.min(left, window.scrollX + document.documentElement.clientWidth - width - 8));
    let top = rect.bottom + window.scrollY + 6;
    if (rect.bottom + picker.offsetHeight + 12 > window.innerHeight && rect.top > picker.offsetHeight + 12) {
      top = rect.top + window.scrollY - picker.offsetHeight - 6;
    }
    picker.style.left = `${left}px`;
    picker.style.top = `${top}px`;
    document.addEventListener('mousedown', onPickerOutside, true);
    document.addEventListener('keydown', onPickerKey, true);
    const first = picker.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function fillPlanPicker(sec) {
    if (!picker) return;
    picker.textContent = '';
    const key = courseKey(sec.code, sec.section);
    picker.appendChild(h('div', { class: 'qrm-picker-head' }, [
      h('b', { text: `${sec.code} · Sec ${sec.section}` }),
      h('span', { text: [sec.faculty, sec.time].filter(Boolean).join(' · ') })
    ]));
    for (let i = 0; i < TOTAL_PLANS; i++) {
      const added = isInPlan(key, i);
      const clash = added ? { time: [], exam: [] } : clashesWithPlan(sec, i);
      const warn = clash.time.length || clash.exam.length;
      const row = h('div', { class: 'qrm-picker-row' + (warn ? ' has-clash' : '') + (i === state.current ? ' is-current' : '') }, [
        h('span', { class: 'qrm-dot', style: `background:${PLAN_COLORS[i]}` }),
        h('span', { class: 'qrm-picker-name', text: `Plan ${i + 1}` }),
        clash.time.length ? clashIcon('time', clash.time) : null,
        clash.exam.length ? clashIcon('exam', clash.exam) : null,
        h('button', {
          type: 'button',
          class: 'qrm-btn qrm-btn-sm' + (added ? ' qrm-btn-danger' : ' qrm-btn-primary'),
          onclick: () => { togglePlan(sec, i); fillPlanPicker(sec); }
        }, [icon(added ? 'x' : 'plus'), added ? 'Remove' : 'Add'])
      ]);
      picker.appendChild(row);
    }
    picker.appendChild(h('div', { class: 'qrm-picker-legend' }, [
      icon('clock'), ' time clash ', icon('alert'), ' same-day exam'
    ]));
  }

  // ---------- panel UI ----------

  function buildPanel() {
    const planTabs = h('div', { class: 'qrm-plans', role: 'tablist', 'aria-label': 'Routine plans' });
    const status = h('span', { class: 'qrm-status', text: 'Loading sections…' });
    const toggleBtn = h('button', { type: 'button', class: 'qrm-head-btn qrm-toggle', 'aria-expanded': 'true', onclick: () => setOpen(!state.open) }, [
      h('span', { class: 'qrm-toggle-label', text: 'Hide' }), icon('chevron')
    ]);

    const head = h('div', { class: 'qrm-head' }, [
      h('div', { class: 'qrm-title' }, [
        icon('calendar', 'qrm-title-icon'),
        h('div', {}, [
          h('h2', { text: 'Quick Routine Maker' }),
          status
        ])
      ]),
      planTabs,
      h('div', { class: 'qrm-head-actions' }, [
        h('button', { type: 'button', class: 'qrm-head-btn', title: 'Share this plan as a code', onclick: openShare }, [icon('share'), 'Share']),
        h('button', { type: 'button', class: 'qrm-head-btn', title: 'Import a plan from a code', onclick: openImport }, [icon('import'), 'Import']),
        toggleBtn
      ])
    ]);

    const searchInput = h('input', {
      type: 'search', class: 'qrm-search-input', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'Add a course: try CSE115, CSE115.3, a faculty initial, MW or 01:00 PM',
      'aria-label': 'Search sections to add'
    });
    const results = h('div', { class: 'qrm-results', role: 'listbox', 'aria-label': 'Matching sections' });
    const search = h('div', { class: 'qrm-search' }, [
      h('label', { class: 'qrm-search-box' }, [icon('search'), searchInput]),
      results
    ]);

    const warnings = h('div', { class: 'qrm-warnings', 'aria-live': 'polite' });
    const grid = h('div', { class: 'qrm-grid-wrap' });
    const listWrap = h('div', { class: 'qrm-list-wrap' });
    const foot = h('div', { class: 'qrm-foot' }, [
      h('span', { class: 'qrm-legend' }, [icon('clock'), ' Time clash']),
      h('span', { class: 'qrm-legend qrm-legend-exam' }, [icon('alert'), ' Same-day final exam']),
      h('span', { class: 'qrm-foot-note', text: 'Plans are saved in your browser. Alt+1 to Alt+5 switches plans. Share codes also work on NSUmate.' })
    ]);

    const body = h('div', { class: 'qrm-body' }, [search, warnings, grid, listWrap, foot]);
    const card = h('section', { class: 'qrm-card', 'aria-label': 'Quick Routine Maker' }, [head, body]);
    const wrap = h('div', { class: 'qrm-wrap', id: 'gpap-qrm' }, [card]);

    let searchTimer = 0;
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderSearch, 120);
    });
    searchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { searchInput.value = ''; renderSearch(); }
      if (ev.key === 'Enter') {
        const first = results.querySelector('.qrm-result-btn');
        if (first) { ev.preventDefault(); first.click(); }
      }
    });

    ui = { wrap, card, body, planTabs, status, toggleBtn, searchInput, results, warnings, grid, listWrap };
    return wrap;
  }

  function setOpen(open) {
    state.open = open;
    saveState();
    renderOpen();
    track(open ? 'qrm_show' : 'qrm_hide');
  }

  function renderOpen() {
    ui.card.classList.toggle('is-collapsed', !state.open);
    ui.body.hidden = !state.open;
    ui.toggleBtn.setAttribute('aria-expanded', String(state.open));
    ui.toggleBtn.querySelector('.qrm-toggle-label').textContent = state.open ? 'Hide' : 'Show';
  }

  function renderPlanTabs() {
    ui.planTabs.textContent = '';
    for (let i = 0; i < TOTAL_PLANS; i++) {
      const count = plan(i).length;
      const hasClash = planTimeClashes(plan(i)).length || planExamClashes(plan(i)).length;
      ui.planTabs.appendChild(h('button', {
        type: 'button',
        role: 'tab',
        class: 'qrm-plan-tab' + (i === state.current ? ' is-active' : ''),
        'aria-selected': String(i === state.current),
        title: `Plan ${i + 1} (Alt+${i + 1})`,
        onclick: () => switchPlan(i)
      }, [
        h('span', { class: 'qrm-dot', style: `background:${PLAN_COLORS[i]}` }),
        `Plan ${i + 1}`,
        count ? h('span', { class: 'qrm-count' + (hasClash ? ' has-clash' : ''), text: String(count) }) : null
      ]));
    }
  }

  function searchMatches(query) {
    const tokens = query.toUpperCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return sectionList.filter((sec) => {
      if (!sec.hay) sec.hay = `${sec.code} ${sec.code}.${sec.section} SEC${sec.section} ${sec.faculty} ${sec.time} ${sec.room}`.toUpperCase();
      return tokens.every((t) => sec.hay.includes(t));
    });
  }

  function renderSearch() {
    if (!ui) return;
    const query = ui.searchInput.value.trim();
    ui.results.textContent = '';
    ui.results.hidden = !query;
    if (!query) return;
    const matches = searchMatches(query);
    if (!matches.length) {
      ui.results.appendChild(h('div', { class: 'qrm-results-empty', text: sectionList.length ? 'No sections match that search.' : 'Sections are still loading…' }));
      return;
    }
    const table = h('table', { class: 'qrm-table qrm-results-table' }, [
      h('thead', {}, [h('tr', {}, ['Course', 'Sec', 'Faculty', 'Time', 'Room', 'Seats', ''].map((t) => h('th', { text: t })))]),
      h('tbody', {}, matches.slice(0, MAX_RESULTS).map(resultRow))
    ]);
    ui.results.appendChild(table);
    if (matches.length > MAX_RESULTS) {
      ui.results.appendChild(h('div', { class: 'qrm-results-more', text: `Showing ${MAX_RESULTS} of ${matches.length}. Type more to narrow it down.` }));
    }
  }

  function resultRow(sec) {
    const key = courseKey(sec.code, sec.section);
    const added = isInPlan(key);
    const clash = added || !sec.parsed ? { time: [], exam: [] } : clashesWithPlan(sec);
    const seats = Number(sec.seats);
    return h('tr', { class: added ? 'is-added' : '' }, [
      h('td', { class: 'qrm-cell-course' }, [
        h('b', { text: sec.code }),
        clash.time.length ? clashIcon('time', clash.time) : null,
        clash.exam.length ? clashIcon('exam', clash.exam) : null
      ]),
      h('td', { text: sec.section }),
      h('td', { text: sec.faculty }),
      h('td', { text: sec.time }),
      h('td', { text: sec.room }),
      h('td', { class: Number.isFinite(seats) && seats <= 0 ? 'qrm-seats-none' : '', text: sec.seats }),
      h('td', { class: 'qrm-cell-action' }, [
        sec.parsed
          ? h('button', {
            type: 'button',
            class: 'qrm-btn qrm-btn-sm qrm-result-btn' + (added ? ' qrm-btn-added' : ' qrm-btn-primary'),
            title: added ? `Remove from Plan ${state.current + 1}` : `Add to Plan ${state.current + 1}`,
            onclick: () => togglePlan(sec, state.current)
          }, [icon(added ? 'check' : 'plus'), added ? 'Added' : 'Add'])
          : h('span', { class: 'qrm-row-tba', text: 'TBA' })
      ])
    ]);
  }

  function renderWarnings() {
    const list = plan();
    const timeClashes = planTimeClashes(list);
    const examClashes = planExamClashes(list);
    ui.warnings.textContent = '';
    if (!timeClashes.length && !examClashes.length) return;
    if (timeClashes.length) {
      ui.warnings.appendChild(h('div', { class: 'qrm-warn qrm-warn-time' }, [
        h('div', { class: 'qrm-warn-title' }, [icon('clock'), 'Time clash']),
        h('ul', {}, timeClashes.map((c) => h('li', {
          text: `${c.a.code}.${c.a.section} and ${c.b.code}.${c.b.section} overlap on ${c.days.join(', ')}, ${minutesToTime(c.from)} - ${minutesToTime(c.to)}`
        })))
      ]));
    }
    if (examClashes.length) {
      ui.warnings.appendChild(h('div', { class: 'qrm-warn qrm-warn-exam' }, [
        h('div', { class: 'qrm-warn-title' }, [icon('alert'), 'Same-day final exam']),
        h('ul', {}, examClashes.map((g) => h('li', {
          text: `${g.courses.map((c) => `${c.code}.${c.section}`).join(', ')} (${g.dayGroup} classes, exam date ${g.dateGroup})`
        })))
      ]));
    }
  }

  function renderGrid() {
    const list = plan();
    ui.grid.textContent = '';
    if (!list.length) {
      ui.grid.appendChild(h('div', { class: 'qrm-empty' }, [
        h('b', { text: `Plan ${state.current + 1} is empty.` }),
        ' Search above, or press ', icon('plus', 'qrm-inline-icon'), ' next to any course in the table below.'
      ]));
      return;
    }

    const clashes = planTimeClashes(list);
    const clashing = new Set();
    clashes.forEach((c) => { clashing.add(c.i); clashing.add(c.j); });
    const examClashing = new Set();
    planExamClashes(list).forEach((g) => g.courses.forEach((c) => examClashing.add(list.indexOf(c))));

    let points = [];
    list.forEach((c) => points.push(c.startMin, c.endMin));
    points = [...new Set(points)].sort((a, b) => a - b);
    const slots = [];
    for (let i = 0; i < points.length - 1; i++) {
      const from = points[i];
      const to = points[i + 1];
      const used = list.some((c) => c.startMin < to && c.endMin > from);
      if (!used) continue; // skip the gaps between classes
      slots.push([from, to]);
    }

    const showFri = list.some((c) => c.days.includes('Fri'));
    const days = showFri ? DAYS : DAYS.slice(0, 6);
    const tbl = h('table', { class: 'qrm-table qrm-grid' }, [
      h('thead', {}, [h('tr', {}, [h('th', { text: 'Time' })].concat(days.map((d) => h('th', { text: d }))))])
    ]);
    const tbody = h('tbody');
    slots.forEach(([from, to]) => {
      const tr = h('tr', {}, [h('td', { class: 'qrm-grid-time', text: `${minutesToTime(from)} - ${minutesToTime(to)}` })]);
      days.forEach((day) => {
        const td = h('td');
        list.forEach((c, idx) => {
          if (!c.days.includes(day) || !(c.startMin <= from && c.endMin > from)) return;
          const key = courseKey(c.code, c.section);
          td.appendChild(h('div', {
            class: 'qrm-block' + (clashing.has(idx) ? ' is-clash' : '') + (examClashing.has(idx) ? ' is-exam' : ''),
            title: `${c.code} Sec ${c.section} · ${c.faculty} · ${courseTimeLabel(c)}${c.room ? ' · ' + c.room : ''}`
          }, [
            h('span', { class: 'qrm-block-code', text: `${c.code}.${c.section}` }),
            h('span', { class: 'qrm-block-meta', text: [c.faculty, c.room].filter(Boolean).join(' · ') }),
            h('button', {
              type: 'button', class: 'qrm-block-x', title: 'Remove from this plan',
              'aria-label': `Remove ${c.code} section ${c.section}`,
              onclick: () => removeFromPlan(key, state.current)
            }, [icon('x')])
          ]));
        });
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    ui.grid.appendChild(tbl);
  }

  function renderPlanList() {
    const list = plan();
    ui.listWrap.textContent = '';
    if (!list.length) return;
    const sorted = list.slice().sort(compareSections);
    const tbl = h('table', { class: 'qrm-table qrm-list' }, [
      h('thead', {}, [h('tr', {}, ['Course', 'Section', 'Faculty', 'Time', 'Room', 'Seats', ''].map((t) => h('th', { text: t })))]),
      h('tbody', {}, sorted.map((c) => {
        const key = courseKey(c.code, c.section);
        const live = sections.get(key);
        const seats = live ? live.seats : '';
        const seatsNum = Number(seats);
        return h('tr', {}, [
          h('td', {}, [h('b', { text: c.code })]),
          h('td', { text: c.section }),
          h('td', { text: c.faculty }),
          h('td', { text: courseTimeLabel(c) }),
          h('td', { text: (live && live.room) || c.room || '' }),
          h('td', { class: seats !== '' && Number.isFinite(seatsNum) && seatsNum <= 0 ? 'qrm-seats-none' : '', text: seats || '-' }),
          h('td', { class: 'qrm-cell-action' }, [
            h('button', {
              type: 'button', class: 'qrm-btn qrm-btn-sm qrm-btn-ghost', title: 'Remove from this plan',
              onclick: () => removeFromPlan(key, state.current)
            }, [icon('x'), 'Remove'])
          ])
        ]);
      }))
    ]);
    const codes = new Set(list.map((c) => c.code)).size;
    ui.listWrap.appendChild(h('div', { class: 'qrm-list-head' }, [
      h('b', { text: `Courses in Plan ${state.current + 1}` }),
      h('span', { text: `${codes} course${codes === 1 ? '' : 's'}, ${list.length} section${list.length === 1 ? '' : 's'}` }),
      h('button', {
        type: 'button', class: 'qrm-btn qrm-btn-sm qrm-btn-ghost qrm-clear',
        onclick: () => {
          if (!window.confirm(`Remove all ${list.length} sections from Plan ${state.current + 1}?`)) return;
          state.plans[state.current] = [];
          saveState();
          renderAll();
          track('qrm_clear_plan');
        }
      }, [icon('trash'), 'Clear plan'])
    ]));
    ui.listWrap.appendChild(tbl);
  }

  // ---------- credit card (bottom right) ----------
  // Always on the page: thanks NSUmate, whose Quick Planner this follows, and
  // asks for a store review. It can shrink to a small pill but never closes.
  let credit = null;

  function buildCredit() {
    const reviewLink = h('a', {
      class: 'qrm-btn qrm-btn-primary qrm-credit-review', href: REVIEW_URL, target: '_blank', rel: 'noopener noreferrer',
      onclick: () => track('qrm_click_review')
    }, [icon('star'), 'Leave a review']);
    const nsumateLink = h('a', {
      class: 'qrm-credit-link', href: NSUMATE_URL, target: '_blank', rel: 'noopener noreferrer',
      onclick: () => track('qrm_click_nsumate')
    }, ['NSUmate', icon('external')]);
    const minBtn = h('button', {
      type: 'button', class: 'qrm-credit-min', title: 'Make smaller', 'aria-label': 'Make smaller',
      onclick: () => setCreditMin(true)
    }, [icon('chevron')]);
    const full = h('div', { class: 'qrm-credit-full' }, [
      h('div', { class: 'qrm-credit-top' }, [
        h('span', { class: 'qrm-credit-badge' }, [icon('heart')]),
        h('div', { class: 'qrm-credit-text' }, [
          h('b', { text: 'Quick Routine Maker' }),
          h('span', {}, ['Inspired by ', nsumateLink, '\'s Quick Planner'])
        ]),
        minBtn
      ]),
      h('div', { class: 'qrm-credit-label', text: 'Join the NSUers community, follow NSUmate' }),
      h('div', { class: 'qrm-credit-social' }, COMMUNITY_LINKS.map((link) => h('a', {
        class: `qrm-credit-chip qrm-credit-${link.id}`, href: link.href, target: '_blank', rel: 'noopener noreferrer',
        title: link.title, onclick: () => track('qrm_click_community', { link_name: link.id })
      }, [icon(link.id), link.label]))),
      h('p', { class: 'qrm-credit-ask', text: 'Helped you plan? A review on the Chrome Web Store helps other NSUers find it.' }),
      reviewLink
    ]);
    const pill = h('button', {
      type: 'button', class: 'qrm-credit-pill', title: 'Credits and review',
      onclick: () => setCreditMin(false)
    }, [icon('heart'), 'NSUmate', h('span', { class: 'qrm-credit-sep', text: '·' }), icon('star'), 'Review']);
    credit = h('aside', { class: 'qrm-credit', 'aria-label': 'Quick Routine Maker credits' }, [full, pill]);
    document.body.appendChild(credit);
    document.body.classList.add('qrm-has-credit');
  }

  function setCreditMin(min) {
    state.creditMin = min;
    saveState();
    renderCredit();
    track(min ? 'qrm_credit_minimize' : 'qrm_credit_expand');
  }

  function renderCredit() {
    if (!credit) return;
    credit.classList.toggle('is-min', state.creditMin);
  }

  function renderAll() {
    if (!ui) return;
    renderOpen();
    renderCredit();
    renderPlanTabs();
    renderSearch();
    renderWarnings();
    renderGrid();
    renderPlanList();
    decorateRows();
    if (picker) {
      const sec = sections.get(picker.dataset.key);
      if (sec) fillPlanPicker(sec);
    }
  }

  // ---------- share / import dialogs ----------

  function openDialog(title, iconName, content, actions) {
    const overlay = h('div', { class: 'qrm-overlay' });
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    const dialog = h('div', { class: 'qrm-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
      h('div', { class: 'qrm-dialog-head' }, [
        icon(iconName), h('h3', { text: title }),
        h('button', { type: 'button', class: 'qrm-dialog-x', 'aria-label': 'Close', onclick: close }, [icon('x')])
      ]),
      h('div', { class: 'qrm-dialog-body' }, content),
      actions ? h('div', { class: 'qrm-dialog-actions' }, actions(close)) : null
    ]);
    overlay.appendChild(dialog);
    overlay.addEventListener('mousedown', (ev) => { if (ev.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    return { overlay, dialog, close };
  }

  function openShare() {
    closePlanPicker();
    const list = plan();
    if (!list.length) {
      openDialog('Share Plan ' + (state.current + 1), 'share', [
        h('p', { text: 'This plan is empty. Add some courses first, then share it.' })
      ], (close) => [h('button', { type: 'button', class: 'qrm-btn qrm-btn-primary', onclick: close, text: 'OK' })]);
      return;
    }
    const code = encodePlan(list);
    const area = h('textarea', { class: 'qrm-code', readonly: true, rows: '4', 'aria-label': 'Share code' });
    area.value = code;
    const note = h('div', { class: 'qrm-dialog-note', text: `${list.length} section${list.length === 1 ? '' : 's'} in this code.` });
    const { dialog } = openDialog(`Share Plan ${state.current + 1}`, 'share', [
      h('p', { text: 'Send this code to a friend. They can paste it with Import here, or on NSUmate\'s Quick Planner.' }),
      area, note
    ], (close) => [
      h('button', { type: 'button', class: 'qrm-btn', onclick: close, text: 'Close' }),
      h('button', {
        type: 'button', class: 'qrm-btn qrm-btn-primary',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(code);
          } catch (e) {
            area.select();
            document.execCommand('copy');
          }
          note.textContent = 'Copied. Paste it anywhere to share.';
          note.classList.add('is-ok');
          track('qrm_share_copy');
        }
      }, [icon('copy'), 'Copy code'])
    ]);
    area.addEventListener('focus', () => area.select());
    setTimeout(() => { area.focus(); area.select(); }, 0);
    void dialog;
    track('qrm_share_open');
  }

  function openImport() {
    closePlanPicker();
    const area = h('textarea', { class: 'qrm-code', rows: '4', placeholder: 'Paste a code that starts with RDS2_', 'aria-label': 'Routine code' });
    const note = h('div', { class: 'qrm-dialog-note' });
    const preview = h('div', { class: 'qrm-preview' });
    const targetSelect = h('select', { class: 'qrm-select', 'aria-label': 'Import into plan' },
      Array.from({ length: TOTAL_PLANS }, (_, i) => h('option', { value: String(i), text: `Plan ${i + 1}${plan(i).length ? ` (has ${plan(i).length})` : ' (empty)'}` })));
    targetSelect.value = String(state.current);
    let decoded = null;

    const check = () => {
      decoded = null;
      preview.textContent = '';
      note.className = 'qrm-dialog-note';
      note.textContent = '';
      if (!area.value.trim()) return;
      try {
        decoded = decodePlan(area.value);
      } catch (e) {
        note.textContent = e.message;
        note.classList.add('is-error');
        return;
      }
      preview.appendChild(h('div', { class: 'qrm-preview-title', text: `${decoded.length} section${decoded.length === 1 ? '' : 's'} found:` }));
      preview.appendChild(h('ul', {}, decoded.map((c) => h('li', { text: `${c.code}.${c.section} · ${c.faculty} · ${courseTimeLabel(c)}` }))));
      const target = Number(targetSelect.value);
      if (plan(target).length) {
        note.textContent = `This replaces the ${plan(target).length} section${plan(target).length === 1 ? '' : 's'} now in Plan ${target + 1}.`;
        note.classList.add('is-warn');
      }
    };
    area.addEventListener('input', check);
    targetSelect.addEventListener('change', check);

    openDialog('Import a routine', 'import', [
      h('p', { text: 'Paste a share code from a friend, from here or from NSUmate.' }),
      area,
      h('label', { class: 'qrm-import-target' }, ['Import into ', targetSelect]),
      preview, note
    ], (close) => [
      h('button', { type: 'button', class: 'qrm-btn', onclick: close, text: 'Cancel' }),
      h('button', {
        type: 'button', class: 'qrm-btn qrm-btn-primary',
        onclick: () => {
          check();
          if (!decoded) {
            if (!note.textContent) { note.textContent = 'Paste a code first.'; note.classList.add('is-error'); }
            return;
          }
          const target = Number(targetSelect.value);
          state.plans[target] = decoded;
          state.current = target;
          saveState();
          renderAll();
          close();
          track('qrm_import', { count: decoded.length });
        }
      }, [icon('import'), 'Import'])
    ]);
    setTimeout(() => area.focus(), 0);
  }

  // ---------- start-up ----------

  function waitForTable() {
    return new Promise((resolve) => {
      const started = Date.now();
      let foundAt = 0;
      let timer = 0;
      const check = () => {
        timer = 0;
        const tbl = findCourseTable(document);
        if (tbl) {
          if (!foundAt) foundAt = Date.now();
          // Let DataTables finish setting up first, so it never caches our buttons as course text.
          const ready = tbl.closest('.dataTables_wrapper') || Date.now() - foundAt > DATATABLES_GRACE_MS;
          if (ready && tbl.querySelector('tbody tr')) { done(tbl); return; }
        }
        if (Date.now() - started > WAIT_LIMIT_MS) done(null);
      };
      const observer = new MutationObserver(() => { if (!timer) timer = setTimeout(check, 150); });
      const poll = setInterval(check, 1000);
      function done(result) {
        observer.disconnect();
        clearInterval(poll);
        clearTimeout(timer);
        resolve(result);
      }
      observer.observe(document.documentElement, { childList: true, subtree: true });
      check();
    });
  }

  async function start() {
    table = await waitForTable();
    if (!table) return;
    colIndex = headerIndexes(table);
    if (!colIndex) return;

    const stored = await chrome.storage.local.get(STORE_KEY);
    state = normalizeState(stored[STORE_KEY]);

    const panel = buildPanel();
    const anchor = table.closest('.table-wrap') || table.closest('.dataTables_wrapper') || table;
    anchor.parentNode.insertBefore(panel, anchor);

    buildCredit();
    renderAll();
    loadAllSections();

    // DataTables swaps the visible rows on every page, sort and search.
    const tbody = table.tBodies[0];
    if (tbody) new MutationObserver(() => decorateRows()).observe(tbody, { childList: true });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STORE_KEY]) return;
      const next = normalizeState(changes[STORE_KEY].newValue);
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      state = next;
      renderAll(); // keeps several open tabs in step
    });

    document.addEventListener('keydown', (ev) => {
      if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.key < '1' || ev.key > String(TOTAL_PLANS)) return;
      ev.preventDefault();
      switchPlan(Number(ev.key) - 1);
    });

    track('qrm_loaded', { host: location.hostname });
  }

  start().catch((e) => track('extension_error', { message: String(e).slice(0, 100), source: 'rds4_routine' }));
})();
