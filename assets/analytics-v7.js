'use strict';

const hubAnalytics = (() => {
  const shortDate = new Intl.DateTimeFormat(undefined, { month:'short', day:'numeric' });
  const localDay = key => new Date(key + 'T12:00:00');
  const label = key => shortDate.format(localDay(key));
  const ratio = (n, total) => total ? Math.round(n * 100 / total) + '%' : '—';
  const status = { backlog:'Backlog', ready:'Ready', working:'In progress', input:'Needs input', review:'Review', done:'Done' };
  let initialized = false, view = 'open', selected = null, previous = '', model;

  // Walk local calendar dates rather than elapsed hours, including across daylight saving changes.
  function dayList(end, size) {
    const cursor = localDay(end);
    const keys = [];
    for (let i = 0; i < size; i++) {
      keys.unshift(todayKey(cursor));
      cursor.setDate(cursor.getDate() - 1);
    }
    return keys;
  }

  function dayOf(value) {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? '' : todayKey(date);
  }

  function taskSummary(items, days, owner) {
    const today = days.at(-1), start = days[0];
    const before = dayList(today, 2 * days.length)[0];
    const data = { today, days, open:[], late:[], due:[], delivered:[], prior:0, added:0, groups:[] };
    const byDate = new Map();
    const step = days.length > 30 ? 7 : 1;
    for (let i = 0; i < days.length; i += step) {
      const dates = days.slice(i, i + step);
      const group = { start:dates[0], end:dates.at(-1), personal:0, agents:0, items:[] };
      data.groups.push(group);
      for (const day of dates) byDate.set(day, group);
    }
    for (const item of items) {
      const work = item.agent === 'me' ? 'personal' : 'agents';
      if (owner && owner !== work) continue;
      if (['suggested','dismissed','discarded','rejected','canceled','cancelled'].includes(item.task?.status)) continue;
      if (byDate.has(dayOf(item.createdAt))) data.added++;
      const done = item.task?.ownerReview ? item.task.ownerReview==='approved' :
        item.task ? ['done','completed'].includes(item.task.status) : item.stage === 'done';
      if (done) {
        const at = dayOf(item.task?.reviewedAt || item.finishedAt || item.task?.finishedAt);
        const group = byDate.get(at);
        if (group) {
          group[work]++;
          group.items.push(item);
          data.delivered.push(item);
        } else if (at >= before && at < start) data.prior++;
      } else if (item.stage !== 'done') {
        data.open.push(item);
        if (item.due === today) data.due.push(item);
        else if (item.due && item.due < today) data.late.push(item);
      }
    }
    return data;
  }

  function habitSummary(habits, days) {
    const today = days.at(-1);
    const schedule = days.map(key => ({key, weekday:localDay(key).getDay(), total:0, done:0}));
    const rows = [];
    let done = 0, total = 0;
    for (const h of habits) {
      const checks = new Set(h.checks);
      const row = {habit:h, done:0, total:0, pending:false};
      for (const day of schedule) {
        if (day.key < h.start || (h.archived && day.key >= h.archived) || !h.days.includes(day.weekday)) continue;
        day.total++; row.total++; total++;
        if (checks.has(day.key)) {
          day.done++; row.done++; done++;
        } else if (day.key === today) row.pending = true;
      }
      if (row.total) rows.push(row);
    }
    rows.sort((a,b) => Number(b.pending) - Number(a.pending) || a.done / a.total - b.done / b.total ||
      a.habit.title.localeCompare(b.habit.title));
    const scheduled = schedule.filter(d => d.total);
    return { rows, done, total, pending:rows.filter(r => r.pending).length, scheduled:scheduled.length,
      perfect:scheduled.filter(d => d.total === d.done).length };
  }

  function init() {
    if (initialized) return;
    initialized = true;
    $('analytics-page').innerHTML = `
      <header class="page-header">
        <div><h1 id="analytics-heading">Analytics</h1><p id="analytics-period"></p></div>
        <label class="range">Time range<select id="analytics-range">
          <option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option>
          <option value="90">Last 90 days</option></select></label>
      </header>
      <section aria-labelledby="an-tasks-title">
        <header class="an-header">
          <h2 id="an-tasks-title">Task overview</h2>
          <select aria-label="Task owner" id="an-owner"><option value="">Everyone</option>
            <option value="personal">My tasks</option><option value="agents">Agent tasks</option></select>
        </header>
        <div id="an-metrics" role="group" aria-label="Tasks to show"></div>
        <div class="an-grid">
          <section class="panel an-trend" aria-labelledby="an-trend-title">
            <h3 id="an-trend-title">Completed work</h3>
            <div id="an-legend"></div><div id="an-chart"></div>
            <p class="an-note">Personal tasks count when marked done. New agent results count on approval. Older results keep their delivery dates.</p>
          </section>
          <section class="panel an-focus" aria-labelledby="an-list-title">
            <header><h3 id="an-list-title" aria-live="polite"></h3>
              <button type="button" class="quiet" id="an-open">View tasks ↗</button></header>
            <div id="an-list"></div>
          </section>
        </div>
      </section>
      <section aria-labelledby="an-habits-title">
        <header class="an-header"><h2 id="an-habits-title">Habit analytics</h2>
          <button type="button" class="quiet" id="an-habits">Open habits ↗</button></header>
        <div class="an-grid an-habit-grid">
          <section class="panel an-consistency" aria-labelledby="an-rate-title">
            <h3 id="an-rate-title">Consistency</h3>
            <div class="an-rates">
              <div class="an-ring">
                <svg viewBox="0 0 110 110" aria-hidden="true">
                  <circle cx="55" cy="55" r="49"/><circle id="an-done-ring" cx="55" cy="55" r="49" pathLength="100" transform="rotate(-90 55 55)"/>
                </svg>
                <strong id="an-percent"></strong>
              </div>
              <div id="an-breakdown"></div>
            </div>
            <p class="an-note">Adherence includes all scheduled check-ins through today. A full day means you checked off every habit due that day.</p>
          </section>
          <section class="panel an-habit-table" aria-labelledby="an-habit-list-title">
            <h3 id="an-habit-list-title">Adherence by habit</h3><div id="an-by-habit"></div>
          </section>
        </div>
      </section>`;
    $('an-open').onclick = () => { setBoard(true); showPage('tasks'); };
    $('an-habits').onclick = () => showPage('habits');
    $('analytics-range').onchange = $('an-owner').onchange = () => { selected = null; render(); };
    for (const [key, text] of [['open','Open tasks'],['late','Overdue'],['due','Due today'],['delivered','Completed']]) {
      const button = element('button', null, 'panel');
      button.type = 'button';
      button.dataset.slice = key;
      button.append(element('span', text), element('strong'), element('small'));
      button.onclick = () => { view = key; selected = null; renderFocus(); };
      $('an-metrics').append(button);
    }
  }

  function renderFocus() {
    const { open, late, due, delivered, prior, groups } = model;
    const delta = delivered.length - prior;
    const mine = open.filter(item => item.agent === 'me').length;
    const oldest = late.reduce((min, item) => item.due < min ? item.due : min, model.today);
    const notes = {
      open: mine + ' personal · ' + (open.length - mine) + ' agent',
      late: late.length ? 'Oldest due ' + label(oldest) : 'All caught up',
      due: due.length ? due.filter(i => i.priority === 'high').length + ' high priority' : 'Nothing due',
      delivered: (delta > 0 ? '+' : '') + delta + ' vs prior ' + model.days.length + ' days'
    };
    const group = groups.find(g => g.start === selected);
    let heading = '';
    for (const button of $('an-metrics').children) {
      const key = button.dataset.slice;
      button.setAttribute('aria-pressed', String(view === key));
      button.classList.toggle('an-alert', key === 'late' && late.length > 0);
      button.querySelector('strong').textContent = model[key].length;
      button.querySelector('small').textContent = notes[key];
      if (view === key) heading = button.querySelector('span').textContent;
    }
    for (const bar of $('an-chart').querySelectorAll('button')) bar.setAttribute('aria-pressed', String(bar.dataset.day === selected));
    const items = [...(group?.items || model[view])];
    if (group) heading = group.start === group.end ? label(group.start) : label(group.start) + ' – ' + label(group.end);
    $('an-list-title').textContent = heading + ' · ' + items.length;
    if (view === 'delivered') items.sort((a,b) => Date.parse(b.finishedAt || b.task?.finishedAt) - Date.parse(a.finishedAt || a.task?.finishedAt));
    else items.sort((a,b) => (a.due || 'z').localeCompare(b.due || 'z') || Number(b.priority === 'high') - Number(a.priority === 'high'));
    const rows = items.map(item => {
      const button = element('button', null, 'an-row');
      button.type = 'button';
      const title = element('span');
      const who = item.agent === 'me' ? 'Me' : item.agent === 'all' ? 'All agents' : agentName(item.agent);
      title.append(element('strong', item.title), element('small', [who, item.project].filter(Boolean).join(' · ')));
      const at = view === 'delivered' ? dayOf(item.task?.reviewedAt || item.finishedAt || item.task?.finishedAt) : item.due;
      const text = at === model.today ? 'Today' : at ? label(at) : status[item.stage];
      const badge = element('span', text, 'an-date');
      if (at) badge.title = at;
      if (view !== 'delivered' && at && at < model.today) badge.classList.add('an-overdue');
      button.append(title, badge);
      button.onclick = () => {
        const latest = boardItems().find(row => row.id === item.id);
        if (latest) openBoardItem(latest);
        else render();
      };
      return button;
    });
    const empty = {open:'No open tasks.',late:'Nothing overdue.',due:'Nothing left due today.',delivered:'No completions in this period.'};
    $('an-list').replaceChildren(...(rows.length ? rows : [element('p', empty[view], 'empty')]));
    $('an-list').scrollTop = 0;
  }

  function renderChart() {
    const { groups, days } = model;
    const chart = $('an-chart');
    const legend = $('an-legend');
    const ceiling = Math.max(1, ...groups.map(g => g.items.length));
    const count = key => groups.reduce((sum,g) => sum + g[key], 0);
    legend.replaceChildren(element('span', 'Personal · ' + count('personal'), 'an-personal'),
      element('span', 'Agents · ' + count('agents'), 'an-agents'));
    const plot = element('div', null, 'an-plot');
    plot.setAttribute('role', 'group');
    plot.setAttribute('aria-label', 'Completed work by date. Use arrow keys to move between dates.');
    plot.onkeydown = event => {
      const next = {ArrowLeft:'previousElementSibling', ArrowRight:'nextElementSibling'}[event.key];
      if (!next) return;
      event.preventDefault();
      event.target[next]?.focus();
    };
    const hintText = (days.length > 30 ? 'Weekly' : 'Daily') + ' totals · Select a bar to see tasks';
    const hint = element('p', hintText, 'an-hint');
    for (const g of groups) {
      const button = element('button');
      button.type = 'button';
      button.dataset.day = g.start;
      button.tabIndex = g === groups[0] ? 0 : -1;
      const when = g.start === g.end ? label(g.start) : label(g.start) + ' – ' + label(g.end);
      const summary = when + ' · ' + g.personal + ' personal · ' + g.agents + ' agent';
      button.setAttribute('aria-label', summary);
      button.onpointerenter = () => { hint.textContent = summary; };
      button.onfocus = () => {
        for (const bar of plot.children) bar.tabIndex = bar === button ? 0 : -1;
        hint.textContent = summary;
      };
      button.onblur = button.onpointerleave = () => { hint.textContent = hintText; };
      button.onclick = () => { view = 'delivered'; selected = selected === g.start ? null : g.start; renderFocus(); };
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 10 ' + ceiling);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      let top = ceiling;
      for (const kind of ['personal','agents']) {
        top -= g[kind];
        const rect = document.createElementNS(svg.namespaceURI, 'rect');
        rect.setAttribute('width','10');
        rect.setAttribute('y', top);
        rect.setAttribute('height', g[kind]);
        rect.setAttribute('class', 'an-' + kind);
        svg.append(rect);
      }
      button.append(svg);
      plot.append(button);
    }
    const axis = element('div', null, 'an-axis');
    axis.append(element('span', label(days[0])), element('span', label(days.at(-1))));
    const scale = element('div', null, 'an-scale');
    scale.append(element('span', ceiling), element('span', '0'));
    chart.replaceChildren(scale, plot, axis, hint);
    if (!model.delivered.length) chart.replaceChildren(element('p', 'No completed work in this period.', 'an-missing'));
  }

  function renderHabits(data) {
    const { done, total, perfect, scheduled, pending, rows } = data;
    $('an-percent').textContent = ratio(done, total);
    $('an-done-ring').setAttribute('stroke-dasharray', (total ? 100 * done / total : 0) + ' 100');
    const metric = (name, value) => {
      const row = element('div');
      row.append(element('span', name), element('strong', value));
      return row;
    };
    $('an-breakdown').replaceChildren(metric('Check-ins', done + ' / ' + total), metric('Full days', perfect + ' / ' + scheduled),
      metric('Left today', pending));
    const habits = rows.map(row => {
      const group = element('div', null, 'an-habit');
      const title = element('strong', row.habit.title);
      if (row.pending || row.habit.archived) title.append(element('small', row.pending ? 'Due today' : 'Archived'));
      const progress = element('progress');
      progress.max = row.total;
      progress.value = row.done;
      progress.setAttribute('aria-label', row.habit.title);
      group.append(title, element('span', row.done + ' / ' + row.total), progress, element('strong', ratio(row.done, row.total)));
      return group;
    });
    $('an-by-habit').replaceChildren(...(habits.length ? habits : [element('p', 'No habits scheduled in this period.', 'empty')]));
  }

  function render() {
    init();
    const today = todayKey();
    const owner = $('an-owner').value;
    const size = Number($('analytics-range').value);
    const items = boardItems(), habits = workspaceHabits();
    const key = JSON.stringify([today, size, owner, habits, items.map(i =>
      [i.id, i.title, i.agent, i.project, i.priority, i.stage, i.due, i.createdAt, i.finishedAt, i.task?.status, i.task?.finishedAt])]);
    if (key === previous) return;
    const days = dayList(today, size);
    model = taskSummary(items, days, owner);
    if (!model.groups.some(g => g.start === selected)) selected = null;
    $('analytics-period').textContent = label(days[0]) + ' – ' + label(today) + ' · ' + model.added +
      (model.added === 1 ? ' task added' : ' tasks added') + ' · Open and due counts are current.';
    renderChart();
    renderFocus();
    renderHabits(habitSummary(habits, days));
    previous = key;
  }
  return { init, render };
})();
