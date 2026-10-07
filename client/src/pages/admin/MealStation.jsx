import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../../api';
import Icon from '../../components/Icon';
import './MealStation.css';

const MEALS = [
  { key: 'breakfast', label: 'Breakfast', icon: 'coffee' },
  { key: 'lunch', label: 'Lunch', icon: 'utensils' },
  { key: 'dinner', label: 'Dinner', icon: 'utensils' }
];

const MEAL_LABEL = Object.fromEntries(MEALS.map((m) => [m.key, m.label]));

const DAYS = [
  { n: 1, label: 'Monday', short: 'Mon' }, { n: 2, label: 'Tuesday', short: 'Tue' },
  { n: 3, label: 'Wednesday', short: 'Wed' }, { n: 4, label: 'Thursday', short: 'Thu' },
  { n: 5, label: 'Friday', short: 'Fri' }, { n: 6, label: 'Saturday', short: 'Sat' },
  { n: 7, label: 'Sunday', short: 'Sun' }
];

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Browser-native QR reading. Not available in every browser, so the station
// always offers typed entry as well rather than dead-ending on a blank screen.
function useBarcodeScanner(videoRef, onDetect) {
  const [supported] = useState(() => typeof window !== 'undefined' && 'BarcodeDetector' in window);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const onDetectRef = useRef(onDetect);
  useEffect(() => { onDetectRef.current = onDetect; });

  const stop = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setActive(false);
  }, []);

  const start = useCallback(async () => {
    setError('');
    if (!supported) { setError('This browser cannot use the camera. Type the code instead.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      timerRef.current = setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes && codes.length) {
            const value = codes[0].rawValue;
            stop();
            onDetectRef.current(String(value || '').trim().toUpperCase());
          }
        } catch {
          // A frame that cannot be decoded is normal; keep scanning.
        }
      }, 400);
      setActive(true);
    } catch (err) {
      setError(err && err.name === 'NotAllowedError'
        ? 'Camera permission denied. Type the code instead.'
        : 'Could not start the camera. Type the code instead.');
    }
  }, [supported, stop, videoRef]);

  useEffect(() => stop, [stop]);

  return { supported, active, error, start, stop };
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const DIET_LABEL = {
  vegetarian: 'Vegetarian', vegan: 'Vegan', halal: 'Halal',
  'no-beef': 'No beef', 'no-pork': 'No pork',
  'gluten-free': 'Gluten free', diabetic: 'Diabetic', other: 'Other'
};

// Roster -> CSV. Built in the browser from the roster already on screen so the
// export always matches the filter the user is looking at.
function rosterToCsv(rows, mealType) {
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const head = ['Student ID', 'Name', 'Grade', 'Section', 'Meal', 'Status', 'Served at', 'Recorded by', 'Overrides', 'Diet', 'Allergies', 'Diet note'];
  const lines = [head.map(esc).join(',')];
  for (const r of rows) {
    lines.push([
      r.studentId, r.name, r.grade, r.section,
      MEAL_LABEL[mealType] || '',
      r.served ? 'Served' : 'Not served',
      r.served ? formatTime(r.servedAt) : '',
      r.recordedBy || '',
      r.overrideCount || 0,
      DIET_LABEL[r.diet] || r.diet || '',
      (r.allergies || []).join('; '),
      r.dietNote || ''
    ].map(esc).join(','));
  }
  return lines.join('\n');
}

export default function MealStation() {
  const [view, setView] = useState('serve');
  const [mealType, setMealType] = useState('breakfast');
  const [manual, setManual] = useState('');
  const [status, setStatus] = useState(null);   // { tone, title, student, mealType }
  const [served, setServed] = useState(null);   // the just-served record
  const [duplicate, setDuplicate] = useState(null);
  const [busy, setBusy] = useState(false);
  const [totals, setTotals] = useState({ breakfast: 0, lunch: 0, dinner: 0, students: 0 });
  const [recent, setRecent] = useState([]);
  const [nowServing, setNowServing] = useState(null);   // { currentMeal, currentDay, menu }
  const [flash, setFlash] = useState('');
  const inputRef = useRef(null);
  const videoRef = useRef(null);

  // Weekly menu
  const [menu, setMenu] = useState(null);
  const [menuEdits, setMenuEdits] = useState({});   // key -> draft while editing
  const [menuBusy, setMenuBusy] = useState('');

  // Roster
  const [rosterDate, setRosterDate] = useState(todayStr());
  const [rosterMeal, setRosterMeal] = useState('breakfast');
  const [rosterGrade, setRosterGrade] = useState('');
  const [rosterStatus, setRosterStatus] = useState('all');
  const [roster, setRoster] = useState(null);
  const [rosterBusy, setRosterBusy] = useState(false);
  const [detail, setDetail] = useState(null);   // row behind the "View detail" button

  const scanner = useBarcodeScanner(videoRef, (code) => serve(code));

  const flashTimer = useRef(null);
  const notify = useCallback((text) => {
    setFlash(text);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(''), 3500);
  }, []);

  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  const loadTotals = useCallback(async () => {
    try {
      const res = await api.get('/meals/today');
      setTotals({
        breakfast: res.data.totals.breakfast || 0,
        lunch: res.data.totals.lunch || 0,
        dinner: res.data.totals.dinner || 0,
        students: res.data.students || 0
      });
      setRecent(res.data.recent || []);
      setNowServing({
        currentMeal: res.data.currentMeal || null,
        currentDay: res.data.dayOfWeek || 1,
        menu: res.data.menu || null
      });
    } catch {
      // A failed count must never block serving.
    }
  }, []);

  const loadMenu = useCallback(async () => {
    try {
      const res = await api.get('/meals/menu');
      setMenu(res.data);
    } catch (e) {
      notify(e.response?.data?.error || 'Could not load the menu.');
    }
  }, []);

  const loadRoster = useCallback(async () => {
    setRosterBusy(true);
    try {
      const q = new URLSearchParams({ date: rosterDate, mealType: rosterMeal });
      if (rosterGrade) q.set('grade', rosterGrade);
      const res = await api.get(`/meals/roster?${q.toString()}`);
      setRoster(res.data);
    } catch (e) {
      setRoster(null);
      notify(e.response?.data?.error || 'Could not load the roster.');
    } finally {
      setRosterBusy(false);
    }
  }, [rosterDate, rosterMeal, rosterGrade]);

  useEffect(() => { loadTotals(); }, [loadTotals]);
  useEffect(() => { if (view === 'menu') loadMenu(); }, [view, loadMenu]);
  useEffect(() => { if (view === 'roster') loadRoster(); }, [view, loadRoster]);

  const serve = useCallback(async (rawCode, override = false) => {
    const code = String(rawCode || '').trim();
    if (!code || busy) return;

    setBusy(true);
    setDuplicate(null);
    try {
      const res = await api.post('/meals/scan', { code, mealType, override });
      setServed(res.data);
      setStatus({ tone: 'ok', title: override ? 'Served again (override)' : 'Served' });
      loadTotals();
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.alreadyServed) {
        setDuplicate(data);
        setStatus({ tone: 'warn', title: 'Already served' });
        setServed(null);
      } else {
        setStatus({ tone: 'bad', title: data?.error || 'Could not record that meal.' });
        setServed(null);
        if (navigator.vibrate) navigator.vibrate(120);
      }
    } finally {
      setBusy(false);
      setManual('');
      // Keep focus on the input so the next card can be typed straight away.
      if (inputRef.current) inputRef.current.focus();
    }
  }, [busy, mealType, loadTotals]);

  const active = status ? (served?.student || duplicate?.student) : null;

  // ---- Weekly menu ----

  const slotKey = (day, meal) => `${day}:${meal}`;

  const editFor = (day, meal) => {
    const k = slotKey(day, meal);
    if (menuEdits[k]) return menuEdits[k];
    const s = (menu?.slots || []).find((x) => x.dayOfWeek === day && x.mealType === meal);
    return {
      text: (s?.items || []).join(', '),
      servingsTarget: s?.servingsTarget || 0,
      servedFrom: s?.servedFrom || '',
      servedUntil: s?.servedUntil || '',
      note: s?.note || ''
    };
  };

  const patchEdit = (day, meal, patch) => {
    const k = slotKey(day, meal);
    setMenuEdits(prev => ({ ...prev, [k]: { ...editFor(day, meal), ...(prev[k] || {}), ...patch } }));
  };

  const saveSlot = async (day, meal) => {
    const k = slotKey(day, meal);
    const e = editFor(day, meal);
    setMenuBusy(k);
    try {
      await api.put('/meals/menu', {
        dayOfWeek: day,
        mealType: meal,
        items: e.text.split(',').map((s) => s.trim()).filter(Boolean),
        servingsTarget: Number(e.servingsTarget) || 0,
        servedFrom: e.servedFrom.trim(),
        servedUntil: e.servedUntil.trim(),
        note: e.note.trim()
      });
      setMenuEdits(prev => { const n = { ...prev }; delete n[k]; return n; });
      notify(`${DAYS[day - 1].label} ${MEAL_LABEL[meal]} saved.`);
      await Promise.all([loadMenu(), loadTotals()]);
    } catch (err) {
      notify(err.response?.data?.error || 'Could not save that meal.');
    } finally {
      setMenuBusy('');
    }
  };

  // Same menu across every weekday, for a school that eats the same thing
  // Monday to Friday. Leaves the weekend alone.
  const copyToWeekdays = (fromDay, meal) => {
    const src = editFor(fromDay, meal);
    const next = {};
    for (const d of DAYS) {
      if (d.n > 5 || d.n === fromDay) continue;
      next[slotKey(d.n, meal)] = { ...src };
    }
    setMenuEdits(prev => ({ ...prev, ...next }));
    notify(`Copied ${MEAL_LABEL[meal]} to Mon-Fri. Save each day to keep it.`);
  };

  // ---- Roster ----

  const visibleRows = useMemo(() => {
    if (!roster?.rows) return [];
    if (rosterStatus === 'served') return roster.rows.filter((r) => r.served);
    if (rosterStatus === 'missed') return roster.rows.filter((r) => !r.served);
    return roster.rows;
  }, [roster, rosterStatus]);

  const exportCsv = () => {
    const csv = rosterToCsv(visibleRows, rosterMeal);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meal-roster-${rosterDate}-${rosterMeal}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Meal Station</h1>
          <p className="text-muted">Scan a card to serve a meal, plan the week, and check who ate.</p>
        </div>
        <a className="btn btn-outline btn-sm" href="/registrar/id-cards">
          <Icon name="idCard" /> ID Cards
        </a>
      </div>

      <div className="ms-tabs">
        {[
          { key: 'serve', label: 'Serve', icon: 'utensils' },
          { key: 'menu', label: 'Weekly Menu', icon: 'calendar' },
          { key: 'roster', label: 'Roster', icon: 'users' }
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            className={`ms-tab ${view === t.key ? 'active' : ''}`}
            onClick={() => setView(t.key)}
          >
            <Icon name={t.icon} size={16} /> {t.label}
          </button>
        ))}
      </div>

      {view === 'serve' && (
        <>
      <div className="ms-meals">
        {MEALS.map((m) => (
          <button
            key={m.key}
            type="button"
            className={`ms-meal ${mealType === m.key ? 'active' : ''}`}
            onClick={() => setMealType(m.key)}
          >
            <Icon name={m.icon} size={18} />
            <span>{m.label}</span>
            <strong>{totals[m.key]}</strong>
          </button>
        ))}
        <div className="ms-total">
          <span>Served today</span>
          <strong>{totals.breakfast + totals.lunch + totals.dinner}</strong>
          <small>of {totals.students} students</small>
        </div>
      </div>

      {flash && <div className="alert alert-info">{flash}</div>}

      {/* What the kitchen planned for the meal happening right now. */}
      {nowServing?.currentMeal && (
        <div className={`ms-now ${mealType === nowServing.currentMeal ? 'is-current' : ''}`}>
          <div className="ms-now-head">
            <strong>
              Now serving: {MEAL_LABEL[nowServing.currentMeal]}
              {nowServing.currentDay && ` · ${DAYS[nowServing.currentDay - 1].label}`}
            </strong>
            {mealType !== nowServing.currentMeal && (
              <button className="btn btn-outline btn-sm" onClick={() => setMealType(nowServing.currentMeal)}>
                Switch to {MEAL_LABEL[nowServing.currentMeal]}
              </button>
            )}
          </div>
          {nowServing.menu?.items?.length ? (
            <p className="ms-now-items">{nowServing.menu.items.join(' · ')}</p>
          ) : (
            <p className="ms-now-empty">
              No menu planned for this meal today.{' '}
              <button className="btn btn-outline btn-sm" onClick={() => setView('menu')}>Plan it</button>
            </p>
          )}
          {nowServing.menu?.servedFrom && (
            <small className="ms-now-time">
              {nowServing.menu.servedFrom}{nowServing.menu.servedUntil ? `–${nowServing.menu.servedUntil}` : ''}
            </small>
          )}
        </div>
      )}

      <div className="ms-grid">
        <div className="panel ms-scan">
          <div className="ms-camera">
            <video ref={videoRef} playsInline muted className={scanner.active ? 'on' : ''} />
            {!scanner.active && (
              <div className="ms-camera-off">
                <Icon name="camera" size={26} />
                <button className="btn btn-primary btn-sm" onClick={scanner.start} disabled={!scanner.supported && !!scanner.error}>
                  <Icon name="camera" /> Start camera
                </button>
              </div>
            )}
            {scanner.active && (
              <button className="btn btn-outline btn-sm ms-camera-stop" onClick={scanner.stop}>Stop camera</button>
            )}
          </div>

          {scanner.error && <p className="ms-hint">{scanner.error}</p>}

          <form
            className="ms-manual"
            onSubmit={(e) => { e.preventDefault(); serve(manual); }}
          >
            <label htmlFor="ms-code">
              Or type the code / student ID
            </label>
            <div className="ms-manual-row">
              <input
                id="ms-code"
                ref={inputRef}
                value={manual}
                onChange={(e) => setManual(e.target.value.toUpperCase())}
                placeholder="e.g. ABCD2345EF"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
              />
              <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !manual.trim()}>
                {busy ? '…' : `Serve ${MEAL_LABEL[mealType]}`}
              </button>
            </div>
          </form>
        </div>

        <div className="panel ms-result">
          {!status && (
            <div className="ms-idle">
              <Icon name="utensils" size={30} />
              <p>Waiting for a card…</p>
            </div>
          )}

          {status && (
            <div className={`ms-banner ${status.tone}`}>
              <Icon name={status.tone === 'ok' ? 'checkCircle' : 'alert'} />
              <strong>{status.title}</strong>
            </div>
          )}

          {active && (
            <div className="ms-student">
              {active.photo ? (
                <img src={active.photo} alt="" className="ms-photo" />
              ) : (
                <div className="ms-photo ms-photo-empty">
                  {(active.firstName?.[0] || '?')}{(active.lastName?.[0] || '')}
                </div>
              )}
              <div>
                <h3>{active.name}</h3>
                <p className="text-muted">
                  Grade {active.grade}{active.section ? ` · ${active.section}` : ''} · {active.studentId}
                </p>
                <div className="ms-ticks">
                  {MEALS.map((m) => {
                    const had = duplicate?.meals?.[m.key] || served?.meals?.[m.key];
                    const justNow = (served?.mealType === m.key || duplicate?.mealType === m.key);
                    return (
                      <span key={m.key} className={`ms-tick ${had ? 'on' : ''} ${justNow ? 'now' : ''}`}>
                        {m.label}
                      </span>
                    );
                  })}
                </div>
                {duplicate && (
                  <p className="ms-dup">
                    Served at {formatTime(duplicate.servedAt)}.
                  </p>
                )}
                {active.isSuspended && (
                  <p className="ms-flag">
                    <Icon name="alert" size={13} /> This student is suspended ({active.suspensionReason || 'no reason given'}).
                  </p>
                )}
                {/* Kitchen flags. A tray must not be handed over without reading this. */}
                {(active.allergies?.length > 0 || (active.diet && active.diet !== 'regular') || active.dietNote) && (
                  <p className="ms-diet">
                    <Icon name="alert" size={13} />
                    <span>
                      {active.allergies?.length > 0 && <strong>Allergy: {active.allergies.join(', ')}</strong>}
                      {active.diet && active.diet !== 'regular' && <em>{DIET_LABEL[active.diet] || active.diet}</em>}
                      {active.dietNote && <span className="ms-diet-note">{active.dietNote}</span>}
                    </span>
                  </p>
                )}
              </div>
            </div>
          )}

          {duplicate && (
            <div className="ms-override">
              <button
                className="btn btn-danger btn-sm"
                onClick={() => serve(duplicate.student.cardCode || duplicate.student.studentId, true)}
                disabled={busy}
              >
                Serve anyway
              </button>
              <span className="text-muted">Only if they did not actually get a meal.</span>
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-title">Recent servings</div>
        {recent.length === 0 ? (
          <p className="text-muted" style={{ fontSize: 13 }}>Nothing served yet today.</p>
        ) : (
          <div className="ms-recent">
            {recent.map((r, i) => (
              <span key={`${r.studentId}-${r.mealType}-${i}`} className="ms-recent-item">
                <strong>{r.studentId}</strong>
                <small>{MEAL_LABEL[r.mealType]} · {formatTime(r.servedAt)}</small>
                {r.overridden && <em>override</em>}
              </span>
            ))}
          </div>
        )}
      </div>
        </>
      )}

      {view === 'menu' && (
        <div className="panel">
          <div className="panel-title">
            Weekly menu
            <span className="ms-panel-hint text-muted"> Breakfast, lunch and dinner for all seven days. Planned portions default to the number of students on roll.</span>
          </div>

          {!menu ? (
            <p className="text-muted" style={{ fontSize: 13 }}>Loading the menu…</p>
          ) : (
            <div className="ms-menu">
              {DAYS.map((d) => (
                <div className="ms-menu-day" key={d.n}>
                  <div className={`ms-menu-dayhead ${menu.currentDay === d.n ? 'today' : ''}`}>
                    {d.label}
                    {menu.currentDay === d.n && <em>today</em>}
                  </div>

                  {MEALS.map((m) => {
                    const e = editFor(d.n, m.key);
                    const k = slotKey(d.n, m.key);
                    const set = (menu.slots || []).find((x) => x.dayOfWeek === d.n && x.mealType === m.key)?.set;
                    const isNow = menu.currentDay === d.n && menu.currentMeal === m.key;
                    return (
                      <div className={`ms-menu-slot ${isNow ? 'now' : ''}`} key={k}>
                        <div className="ms-menu-slothead">
                          <strong><Icon name={m.icon} size={14} /> {m.label}</strong>
                          {isNow && <span className="ms-pill">now</span>}
                          {set && !isNow && <span className="ms-pill set">planned</span>}
                        </div>

                        <input
                          className="ms-menu-items"
                          placeholder="e.g. Porridge, egg, tea  (comma separated)"
                          value={e.text}
                          onChange={(ev) => patchEdit(d.n, m.key, { text: ev.target.value })}
                        />

                        <div className="ms-menu-row">
                          <label>
                            Portions
                            <input
                              type="number" min="0" placeholder={String(menu.defaultTarget)}
                              value={e.servingsTarget === 0 ? '' : e.servingsTarget}
                              onChange={(ev) => patchEdit(d.n, m.key, { servingsTarget: ev.target.value })}
                            />
                          </label>
                          <label>
                            From
                            <input
                              type="time"
                              value={e.servedFrom}
                              onChange={(ev) => patchEdit(d.n, m.key, { servedFrom: ev.target.value })}
                            />
                          </label>
                          <label>
                            Until
                            <input
                              type="time"
                              value={e.servedUntil}
                              onChange={(ev) => patchEdit(d.n, m.key, { servedUntil: ev.target.value })}
                            />
                          </label>
                        </div>

                        <input
                          className="ms-menu-note"
                          placeholder="Note for the kitchen (optional)"
                          value={e.note}
                          onChange={(ev) => patchEdit(d.n, m.key, { note: ev.target.value })}
                        />

                        <div className="ms-menu-actions">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => saveSlot(d.n, m.key)}
                            disabled={menuBusy === k}
                          >
                            {menuBusy === k ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => copyToWeekdays(d.n, m.key)}
                            disabled={d.n > 5}
                            title="Copy this meal to the other weekdays"
                          >
                            Copy to Mon-Fri
                          </button>
                          {set && (
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                patchEdit(d.n, m.key, { text: '', servingsTarget: 0, servedFrom: '', servedUntil: '', note: '' });
                                notify('Cleared locally — press Save to remove it from the kitchen plan.');
                              }}
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'roster' && (
        <div className="panel">
          <div className="panel-title">
            Who ate
            <span className="ms-panel-hint text-muted"> Everyone on roll for the chosen meal, with who was served and who was not.</span>
          </div>

          <div className="ms-filters">
            <label>
              Date
              <input type="date" value={rosterDate} onChange={(e) => setRosterDate(e.target.value)} />
            </label>
            <label>
              Meal
              <select value={rosterMeal} onChange={(e) => setRosterMeal(e.target.value)}>
                {MEALS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select>
            </label>
            <label>
              Grade
              <select value={rosterGrade} onChange={(e) => setRosterGrade(e.target.value)}>
                <option value="">All grades</option>
                {[...new Set((roster?.rows || []).map((r) => r.grade))].sort((a, b) => a - b).map((g) => (
                  <option key={g} value={g}>Grade {g}</option>
                ))}
              </select>
            </label>
            <label>
              Show
              <select value={rosterStatus} onChange={(e) => setRosterStatus(e.target.value)}>
                <option value="all">Everyone</option>
                <option value="served">Served only</option>
                <option value="missed">Not served only</option>
              </select>
            </label>
            <button className="btn btn-outline btn-sm" onClick={exportCsv} disabled={!visibleRows.length}>
              <Icon name="download" size={14} /> Export CSV
            </button>
          </div>

          {rosterBusy && <p className="text-muted" style={{ fontSize: 13 }}>Loading…</p>}

          {roster && !rosterBusy && (
            <>
              <div className="ms-stats">
                <div className="ms-stat"><span>On roll</span><strong>{roster.totals.students}</strong></div>
                <div className="ms-stat ok"><span>Served</span><strong>{roster.totals.served}</strong></div>
                <div className="ms-stat bad"><span>Not served</span><strong>{roster.totals.missed}</strong></div>
                <div className="ms-stat"><span>Planned</span><strong>{roster.totals.expected}</strong></div>
                <div className="ms-stat"><span>Dietary</span><strong>{roster.totals.dietFlags}</strong></div>
                <div className="ms-stat"><span>Overrides</span><strong>{roster.totals.overrides}</strong></div>
              </div>

              {roster.menu?.items?.length > 0 && (
                <p className="ms-roster-menu">
                  Planned: <strong>{roster.menu.items.join(' · ')}</strong>
                </p>
              )}

              <div className="ms-roster">
                <div className="ms-roster-head">
                  <span>Student</span><span>Meal</span><span>Status</span><span></span>
                </div>
                {visibleRows.length === 0 ? (
                  <p className="text-muted" style={{ fontSize: 13, padding: '12px 0' }}>Nobody matches this filter.</p>
                ) : (
                  visibleRows.map((r) => (
                    <div className={`ms-roster-row ${r.served ? 'served' : 'missed'}`} key={r.studentId}>
                      <div className="ms-roster-who">
                        {r.photo
                          ? <img src={r.photo} alt="" className="ms-photo" />
                          : <div className="ms-photo ms-photo-empty">{(r.firstName?.[0] || '?')}{(r.lastName?.[0] || '')}</div>}
                        <div>
                          <strong>{r.name}</strong>
                          <small className="text-muted">
                            {r.studentId} · Grade {r.grade}{r.section ? ` ${r.section}` : ''}
                            {r.dietFlag && <em className="ms-dietflag">dietary</em>}
                          </small>
                        </div>
                      </div>
                      <span className="ms-roster-meal">{MEAL_LABEL[rosterMeal]}</span>
                      <span className={`ms-badge ${r.served ? 'ok' : 'bad'}`}>
                        {r.served ? `Served ${formatTime(r.servedAt)}` : 'Not served'}
                        {r.served && r.overrideCount > 0 && ' (override)'}
                      </span>
                      <button className="btn btn-outline btn-sm" onClick={() => setDetail(r)}>
                        View detail
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Detail behind each "View detail" button. */}
      {detail && (
        <div className="modal-overlay ms-modal" onClick={() => setDetail(null)}>
          <div className="panel ms-modal-body" onClick={(e) => e.stopPropagation()}>
            <div className="ms-modal-head">
              <h3>{detail.name}</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setDetail(null)}>Close</button>
            </div>

            <dl className="ms-detail">
              <div><dt>Student ID</dt><dd>{detail.studentId}</dd></div>
              <div><dt>Class</dt><dd>Grade {detail.grade}{detail.section ? ` · ${detail.section}` : ''}</dd></div>
              <div><dt>Date</dt><dd>{rosterDate} ({DAYS[(roster?.dayOfWeek || 1) - 1]?.label})</dd></div>
              <div><dt>Meal</dt><dd>{MEAL_LABEL[rosterMeal]}</dd></div>
              <div>
                <dt>Status</dt>
                <dd>{detail.served ? `Served at ${formatTime(detail.servedAt)}` : 'Not served'}</dd>
              </div>
              <div><dt>Recorded by</dt><dd>{detail.served ? (detail.recordedBy || 'unknown') : '—'}</dd></div>
              <div><dt>Overrides</dt><dd>{detail.served ? detail.overrideCount : '—'}</dd></div>
              <div><dt>Standing</dt><dd>{detail.isSuspended ? 'Suspended' : 'Active'}</dd></div>
              <div><dt>Diet</dt><dd>{DIET_LABEL[detail.diet] || detail.diet || 'Regular'}</dd></div>
              <div>
                <dt>Allergies</dt>
                <dd>{detail.allergies?.length ? detail.allergies.join(', ') : 'None recorded'}</dd>
              </div>
              {detail.dietNote && (
                <div><dt>Diet note</dt><dd>{detail.dietNote}</dd></div>
              )}
              {roster?.menu?.items?.length > 0 && (
                <div><dt>Planned menu</dt><dd>{roster.menu.items.join(' · ')}</dd></div>
              )}
            </dl>

            {!detail.served && (
              <div className="ms-override">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    try {
                      await api.post('/meals/scan', {
                        code: detail.studentId,
                        mealType: rosterMeal
                      });
                      notify(`Served ${MEAL_LABEL[rosterMeal]} to ${detail.name}.`);
                      setDetail(null);
                      loadRoster();
                      loadTotals();
                    } catch (e) {
                      notify(e.response?.data?.error || 'Could not record that meal.');
                    }
                  }}
                >
                  Serve {MEAL_LABEL[rosterMeal]} now
                </button>
                <span className="text-muted">Records it against the roster and refreshes the count.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}