'use strict';

const hubHabits = (() => {
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const schedules = { 'Every day': [1, 2, 3, 4, 5, 6, 0], Weekdays: [1, 2, 3, 4, 5], Weekends: [6, 0] };
  const ordered = schedules['Every day'];
  const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  const dateOf = key => new Date(key + 'T12:00:00');
  const byId = id => workspaceHabits().find(item => item.id === id);
  let ready = false, archived = false, weeksBack = 0, editing = '', renderedDay = '';
  function shift(key, days) {
    const date = dateOf(key);
    date.setDate(date.getDate() + days);
    return todayKey(date);
  }
  function scheduleLabel(days) {
    const preset = Object.keys(schedules).find(name => schedules[name].length === days.length &&
      schedules[name].every(day => days.includes(day)));
    return preset || ordered.filter(day => days.includes(day)).map(day => weekdays[day]).join(', ');
  }
  const scheduled = (habit, key) => key >= habit.start && habit.days.includes(dateOf(key).getDay());
  function streak(habit, today = todayKey(), checks = new Set(habit.checks)) {
    // An unfinished check-in today can still be made, so it doesn't end yesterday's streak.
    if (!checks.size || !habit.days.length) return 0;
    let count = 0;
    for (let key = today; key >= habit.start && count < checks.size; key = shift(key, -1)) {
      if (!scheduled(habit, key)) continue;
      if (checks.has(key)) count++;
      else if (key !== today) break;
    }
    return count;
  }

  function init() {
    if (ready) return;
    ready = true;
    $('habits-page').innerHTML = `
      <header class="page-header">
        <div><h1 id="habits-heading">Habits</h1><p id="habit-date"></p></div>
        <button type="button" class="primary" id="habit-new"><span aria-hidden="true">＋</span> New habit</button>
      </header>
      <div id="habit-summary" class="panel">
        <svg viewBox="0 0 70 70" aria-hidden="true">
          <circle cx="35" cy="35" r="30"/><circle id="habit-ring" transform="rotate(-90 35 35)" cx="35" cy="35" r="30" pathLength="100"/>
          <text id="habit-percent" x="35" y="40" text-anchor="middle"></text>
        </svg>
        <div role="status"><h2 id="habit-count"></h2><p id="habit-hint"></p></div>
      </div>
      <div class="habit-tools">
        <div class="habit-tabs" role="group" aria-label="Show habits">
          <button type="button" id="habit-active">Active</button>
          <button type="button" id="habit-archived">Archived</button>
        </div>
        <div id="habit-range">
          <button type="button" id="habit-prev" class="icon-button" aria-label="Previous week"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
          <span id="habit-dates" aria-live="polite"></span>
          <button type="button" id="habit-next" class="icon-button" aria-label="Next week"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
          <button type="button" id="habit-today" class="secondary">Today</button>
        </div>
      </div>
      <div id="habit-tracker" class="panel"></div>
      <p id="habit-footnote"></p>
      <dialog id="habit-dialog" aria-labelledby="habit-dialog-heading">
        <form id="habit-form">
          <div class="dialog-header"><h2 id="habit-dialog-heading"></h2><button class="icon-button" type="button" id="habit-close" aria-label="Close">×</button></div>
          <label for="habit-title">Habit name</label>
          <input id="habit-title" type="text" maxlength="100" placeholder="Read for 15 minutes" autocomplete="off" required autofocus>
          <fieldset><legend>Repeat on</legend><div id="habit-presets"></div><div id="habit-days"></div></fieldset>
          <label for="habit-start">Start date</label><input type="date" id="habit-start" min="1900-01-01" required>
          <small id="habit-start-help"></small>
          <p class="form-error" id="habit-error" role="alert" hidden></p>
          <div class="dialog-actions">
            <button type="button" id="habit-archive" class="quiet">Archive</button>
            <button type="button" id="habit-cancel" class="secondary">Cancel</button>
            <button type="submit" id="habit-save" class="primary">Save habit</button>
          </div>
        </form>
      </dialog>`;
    for (const [label, days] of Object.entries(schedules)) {
      const button = element('button', label);
      button.type = 'button';
      button.onclick = () => chooseDays(days);
      $('habit-presets').append(button);
    }
    for (const day of ordered) {
      const button = element('button', weekdays[day]);
      button.type = 'button';
      button.onclick = () => {
        const days = getDays();
        chooseDays(days.includes(day) ? days.filter(value => value !== day) : [...days, day]);
      };
      $('habit-days').append(button);
    }
    $('habit-new').onclick = () => edit();
    $('habit-cancel').onclick = $('habit-close').onclick = () => $('habit-dialog').close();
    $('habit-archive').onclick = () => archive(editing, true);
    $('habit-form').onsubmit = save;
    $('habit-active').onclick = () => { archived = false; render(); };
    $('habit-archived').onclick = () => { archived = true; render(); };
    $('habit-prev').onclick = () => { weeksBack++; render(); };
    $('habit-next').onclick = () => { weeksBack = Math.max(0, weeksBack - 1); render(); };
    $('habit-today').onclick = () => { weeksBack = 0; render(); };
    const rollover = () => {
      if (!document.hidden && !$('habits-page').hidden && todayKey() !== renderedDay) render();
    };
    document.addEventListener('visibilitychange', rollover);
    setInterval(rollover, 60000);
  }
  const dayButtons = () => [...$('habit-days').children];
  const getDays = () => ordered.filter((_, index) => dayButtons()[index].getAttribute('aria-pressed') === 'true');
  function chooseDays(days) {
    dayButtons().forEach((button, index) => button.setAttribute('aria-pressed', String(days.includes(ordered[index]))));
    for (const button of $('habit-presets').children) button.setAttribute('aria-pressed', String(button.textContent === scheduleLabel(days)));
    $('habit-error').hidden = true;
  }
  function edit(habit) {
    editing = habit?.id || '';
    $('habit-title').value = habit?.title || '';
    $('habit-start').value = habit?.start || todayKey();
    $('habit-start').max = [todayKey(), ...(habit?.checks || [])].sort()[0];
    $('habit-start-help').textContent = habit ?
      'Changing the schedule recalculates streaks. Past check-ins stay on record.' :
      'Choose an earlier date to record past check-ins.';
    $('habit-dialog-heading').textContent = habit ? 'Edit habit' : 'New habit';
    $('habit-archive').hidden = !habit;
    chooseDays(habit?.days || ordered);
    $('habit-dialog').showModal();
  }
  function fail(error) {
    if (!$('habit-dialog').open) return notice(error.message, true);
    $('habit-error').textContent = error.message;
    $('habit-error').hidden = false;
  }
  function save(event) {
    event.preventDefault();
    try {
      const title = $('habit-title').value.trim(), days = getDays(), start = $('habit-start').value;
      if (!title) throw new Error('Enter a habit name.');
      if (!days.length) throw new Error('Choose at least one day.');
      const habit = editing ? byId(editing) : { checks: [], archived: '' };
      if (!habit || habit.archived) throw new Error('This habit is no longer active.');
      if (!start || start > todayKey() || habit.checks.some(key => key < start)) throw new Error('Choose a start date no later than the first check-in or today.');
      saveWorkspaceHabit({ ...habit, title, days, start });
      $('habit-dialog').close();
      archived = false;
      if (!editing) weeksBack = 0;
      render();
    } catch (error) { fail(error); }
  }
  function archive(id, hide) {
    try {
      const habit = byId(id);
      if (!habit || Boolean(habit.archived) === hide) return render();
      saveWorkspaceHabit({ ...habit, archived: hide ? todayKey() : '' });
      if (hide) $('habit-dialog').close();
      render();
      notice(hide ? 'Habit archived. Restore it from Archived at any time.' : 'Habit restored to Active.');
    } catch (error) { fail(error); }
  }
  function toggle(id, key) {
    try {
      const habit = byId(id);
      if (!habit || habit.archived || key > todayKey() || !scheduled(habit, key)) return render();
      const checks = new Set(habit.checks);
      if (checks.has(key)) checks.delete(key);
      else checks.add(key);
      saveWorkspaceHabit({ ...habit, checks: [...checks].sort() });
      render();
      const row = [...$('habit-tracker').children].find(node => node.dataset.habit === id);
      row?.querySelector('[data-date="' + key + '"]')?.focus({ preventScroll: true });
    } catch (error) { fail(error); }
  }

  function summary(active, today) {
    const due = active.filter(habit => scheduled(habit, today));
    const count = due.filter(habit => habit.checks.includes(today)).length;
    const pct = due.length ? Math.round(100 * count / due.length) : 0;
    $('habit-percent').textContent = due.length ? pct + '%' : '—';
    $('habit-ring').setAttribute('stroke-dasharray', pct + ' 100');
    $('habit-ring').setAttribute('visibility', count ? 'visible' : 'hidden');
    $('habit-count').textContent = due.length ? count + ' of ' + due.length + ' done today' : 'Nothing scheduled today';
    $('habit-hint').textContent = !due.length ? 'You can still update past check-ins.' :
      count === due.length ? 'All scheduled habits are complete.' : 'Check off each habit as you finish it.';
    $('habit-summary').hidden = !active.length || archived;
  }
  function dayLabel(key) {
    const date = dateOf(key), label = element('span', weekdays[date.getDay()], 'habit-day-label');
    label.append(element('strong', date.getDate()));
    return label;
  }
  function habitRow(habit, dates, today) {
    const row = element('article', null, 'habit-row');
    row.dataset.habit = habit.id;
    const checks = new Set(habit.checks);
    const info = element('div', null, 'habit-info');
    info.append(element('h3', habit.title), element('small', scheduleLabel(habit.days)));
    row.append(info);
    const action = element('button', null, 'icon-button habit-edit');
    action.type = 'button';
    if (habit.archived) {
      row.classList.add('habit-archive-row');
      info.append(element('small', 'Archived ' + shortDate.format(dateOf(habit.archived)) + ' · ' + checks.size + ' check-ins'));
      action.className = 'secondary';
      action.textContent = 'Restore';
      action.setAttribute('aria-label', 'Restore ' + habit.title);
      action.onclick = () => archive(habit.id, false);
      row.append(action);
      return row;
    }
    for (const key of dates) {
      const due = scheduled(habit, key), checked = checks.has(key);
      const cell = element('div', null, 'habit-cell' + (key === today ? ' is-today' : ''));
      const control = element(due ? 'button' : 'span', null, 'habit-check');
      const label = habit.title + ' · ' + fullDate.format(dateOf(key));
      if (due) {
        control.type = 'button';
        control.setAttribute('aria-label', label);
        control.setAttribute('aria-pressed', String(checked));
        control.title = (checked ? 'Undo check-in' : 'Check in') + ' · ' + label;
        control.dataset.date = key;
        control.onclick = () => toggle(habit.id, key);
      } else {
        control.title = checked ? 'Recorded before the schedule changed' : 'Not scheduled';
        control.setAttribute('aria-label', control.title);
        control.textContent = '–';
      }
      if (checked) {
        control.classList.add('is-checked');
        control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
      }
      cell.append(dayLabel(key), control);
      row.append(cell);
    }
    const length = streak(habit, today, checks);
    const score = element('span', length + (length === 1 ? ' day' : ' days'), 'habit-streak');
    score.title = 'Consecutive scheduled days completed';
    if (length) score.classList.add('on-track');
    action.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z"/></svg>';
    action.setAttribute('aria-label', 'Edit ' + habit.title);
    action.title = 'Edit habit';
    action.onclick = () => edit(habit);
    row.append(score, action);
    return row;
  }

  function render() {
    if (!ready) init();
    const habits = workspaceHabits(), today = todayKey();
    const active = habits.filter(habit => !habit.archived);
    const items = archived ? habits.filter(habit => habit.archived) : active;
    renderedDay = today;
    $('habit-date').textContent = fullDate.format(dateOf(today));
    summary(active, today);
    for (const key of ['active', 'archived']) $('habit-' + key).setAttribute('aria-pressed', String(archived === (key === 'archived')));
    $('habit-range').hidden = archived || !items.length;
    const first = active.reduce((key, habit) => habit.start < key ? habit.start : key, today);
    while (weeksBack && shift(today, -7 * weeksBack) < first) weeksBack--;
    const dates = Array.from({ length: 7 }, (_, index) => shift(today, index - 6 - 7 * weeksBack));
    $('habit-prev').disabled = first >= dates[0];
    $('habit-next').disabled = !weeksBack;
    $('habit-today').hidden = !weeksBack;
    $('habit-dates').textContent = shortDate.format(dateOf(dates[0])) + ' – ' + shortDate.format(dateOf(dates[6]));
    const tracker = $('habit-tracker');
    const rows = [];
    if (!items.length) {
      const empty = element('div', null, 'habit-empty');
      empty.append(element('h2', archived ? 'No archived habits' : 'Start with one habit'),
        element('p', archived ? 'Habits you archive will appear here with their check-ins.' : 'Pick a small action and the days you want to repeat it.'));
      if (!archived) {
        const add = element('button', 'Add a habit', 'secondary');
        add.type = 'button';
        add.onclick = () => edit();
        empty.append(add);
      }
      rows.push(empty);
    } else if (!archived) {
      const heading = element('div', null, 'habit-row habit-column-titles');
      heading.append(element('span', 'Habit'));
      for (const key of dates) {
        const label = dayLabel(key);
        if (key === today) label.classList.add('is-today');
        heading.append(label);
      }
      heading.append(element('span', 'Streak'));
      rows.push(heading);
    }
    for (const habit of items) rows.push(habitRow(habit, dates, today));
    tracker.replaceChildren(...rows);
    $('habit-footnote').textContent = (!archived && items.length ? 'Streaks count consecutive scheduled days. A dash means a day off. ' : '') +
      'Habits and check-ins stay in this browser.';
  }
  return { init, render, streak, scheduled, toggle };
})();
