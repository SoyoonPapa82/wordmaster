// WordMaster 부모 관리 페이지
// PIN은 Apps Script가 확인함 (이 파일에는 PIN이 없음)
// 주소 끝에 ?demo 를 붙이면 샘플 데이터로 화면만 볼 수 있음
(function () {
  'use strict';

  const root = document.getElementById('admin');
  const isDemo = new URLSearchParams(location.search).has('demo') || !window.CONFIG.API_URL;
  const PIN_KEY = 'wm_admin_pin';

  // ───────────── 도구 ─────────────

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function pct(c, n) { return n ? Math.round((c / n) * 100) : 0; }
  function mins(sec) {
    const m = Math.round((sec || 0) / 60);
    return m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60) + '분' : m + '분';
  }
  function shortDate(d) { return d ? Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) : '-'; }
  function answerText(a) { return String(a).split('|').map(s => s.trim()).filter(Boolean).join(' / '); }

  function getPin() {
    try { return sessionStorage.getItem(PIN_KEY) || localStorage.getItem(PIN_KEY) || ''; } catch (e) { return ''; }
  }
  function savePin(pin, remember) {
    try {
      sessionStorage.setItem(PIN_KEY, pin);
      if (remember) localStorage.setItem(PIN_KEY, pin); else localStorage.removeItem(PIN_KEY);
    } catch (e) { /* 저장 불가 */ }
  }
  function forgetPin() {
    try { sessionStorage.removeItem(PIN_KEY); localStorage.removeItem(PIN_KEY); } catch (e) { /* */ }
  }

  // ───────────── 데이터 ─────────────

  async function fetchReport(pin) {
    if (isDemo) return demoReport();
    const res = await fetch(window.CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'report', pin })
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || '불러오지 못했어요');
    if (!json.report) throw new Error('Apps Script에 관리 페이지 기능이 아직 없어요. 새 Code.gs로 바꾸고 "새 버전"으로 다시 배포해 주세요.');
    return json.report;
  }

  function demoReport() {
    const days = [];
    const now = new Date();
    const pattern = [12, 0, 18, 22, 9, 0, 15, 20, 11, 25, 0, 14, 19, 8];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate() - i);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const n = pattern[13 - i];
      const c = Math.round(n * (0.6 + ((13 - i) / 13) * 0.3));
      days.push({ date: key, answers: n, correct: c, seconds: n * 7, points: c * 11 });
    }
    const week = days.slice(7).reduce((w, d) => ({ answers: w.answers + d.answers, correct: w.correct + d.correct, seconds: w.seconds + d.seconds, days: w.days + (d.answers ? 1 : 0) }), { answers: 0, correct: 0, seconds: 0, days: 0 });
    return {
      generated: '체험용 샘플 데이터',
      today: days[13], week, streak: 3, studyDays: 11,
      totals: { answers: 213, correct: 168, points: 1890, seconds: 1491 },
      recentDays: days,
      chapters: [
        { id: 'a', name: '과일', count: 6, answers: 84, correct: 73, last: days[13].date },
        { id: 'b', name: '동물', count: 5, answers: 71, correct: 52, last: days[12].date },
        { id: 'c', name: '색깔', count: 8, answers: 58, correct: 43, last: days[9].date },
        { id: 'd', name: '가족', count: 7, answers: 0, correct: 0, last: '' }
      ],
      mostWrong: [
        { chapterName: '과일', question: '수박', answer: 'watermelon', answers: 14, wrong: 7, lastWrong: days[13].date },
        { chapterName: '동물', question: '토끼', answer: 'rabbit|bunny', answers: 12, wrong: 5, lastWrong: days[12].date },
        { chapterName: '색깔', question: '보라색', answer: 'purple', answers: 9, wrong: 4, lastWrong: days[9].date },
        { chapterName: '동물', question: '사자', answer: 'lion', answers: 12, wrong: 3, lastWrong: days[8].date },
        { chapterName: '과일', question: '딸기', answer: 'strawberry', answers: 14, wrong: 2, lastWrong: days[5].date }
      ],
      note: [
        { chapterName: '과일', question: '수박', answer: 'watermelon', wrong: 7, streak: 1 },
        { chapterName: '동물', question: '토끼', answer: 'rabbit|bunny', wrong: 5, streak: 0 },
        { chapterName: '색깔', question: '보라색', answer: 'purple', wrong: 4, streak: 2 }
      ],
      recent: [
        { time: '오늘 19:42', mode: '정규', chapterName: '과일', question: '수박', input: 'watermelon', answer: 'watermelon', correct: true, seconds: 6 },
        { time: '오늘 19:42', mode: '정규', chapterName: '과일', question: '사과', input: 'apple', answer: 'apple', correct: true, seconds: 3 },
        { time: '오늘 19:41', mode: '정규', chapterName: '과일', question: '딸기', input: 'strawbery', answer: 'strawberry', correct: false, seconds: 11 },
        { time: '오늘 19:40', mode: '오답노트', chapterName: '동물', question: '토끼', input: 'rabit', answer: 'rabbit|bunny', correct: false, seconds: 9 }
      ],
      links: { folder: '#', chapters: '#', results: '#' }
    };
  }

  // ───────────── PIN 화면 ─────────────

  function renderPin(message) {
    root.innerHTML = `
      <div class="pin-wrap">
        <form class="card pin-card" id="pin-form" autocomplete="off">
          <h1>🔒 부모 페이지</h1>
          <p>WordMaster 학습 현황을 보려면<br>관리자 PIN을 입력해 주세요.</p>
          <input id="pin" type="password" inputmode="numeric" autocomplete="off" aria-label="관리자 PIN" ${isDemo ? 'placeholder="체험: 아무 숫자"' : ''}>
          <div class="pin-error">${esc(message || '')}</div>
          <button class="btn note" type="submit">열기</button>
          <label><input id="remember" type="checkbox"> 이 기기에서 기억하기</label>
        </form>
      </div>`;
    const input = document.getElementById('pin');
    setTimeout(() => input.focus(), 50);
    document.getElementById('pin-form').addEventListener('submit', async e => {
      e.preventDefault();
      const pin = input.value.trim();
      if (!pin) return input.focus();
      const btn = e.target.querySelector('button');
      btn.disabled = true; btn.textContent = '확인하는 중…';
      try {
        const report = await fetchReport(pin);
        savePin(pin, document.getElementById('remember').checked);
        renderDashboard(report);
      } catch (err) {
        renderPin(err.message);
      }
    });
  }

  // ───────────── 대시보드 ─────────────

  async function load() {
    const pin = getPin();
    if (!pin && !isDemo) return renderPin();
    root.innerHTML = '<div class="loading">학습 현황을 불러오는 중이에요…</div>';
    try {
      renderDashboard(await fetchReport(pin));
    } catch (err) {
      forgetPin();
      renderPin(err.message);
    }
  }

  function rateBar(c, n) {
    if (!n) return '<span class="muted">-</span>';
    const p = pct(c, n);
    return `<div class="rate"><div class="track"><div class="fill" style="width:${p}%"></div></div><b>${p}%</b></div>`;
  }

  function renderDashboard(r) {
    const t = r.today, w = r.week;
    const max = Math.max(1, ...r.recentDays.map(d => d.answers));
    const todayKey = r.recentDays[r.recentDays.length - 1].date;

    const chart = `
      <div class="chart" role="img" aria-label="최근 14일 하루에 푼 문제 수">
        ${r.recentDays.map(d => {
          const h = (d.answers / max) * 100;
          const okH = d.answers ? (d.correct / d.answers) * 100 : 0;
          return `<div class="bar-col ${d.answers ? '' : 'zero'}" title="${esc(shortDate(d.date))}: ${d.answers}문제, 정답 ${d.correct} (${pct(d.correct, d.answers)}%)">
            ${d.answers ? `<span class="num">${d.answers}</span>` : ''}
            <div class="bar" style="height:${h}%"><div class="ok" style="height:${okH}%"></div><div class="ng" style="height:${100 - okH}%"></div></div>
          </div>`;
        }).join('')}
      </div>
      <div class="chart-x">${r.recentDays.map(d => `<span class="${d.date === todayKey ? 'today' : ''}">${d.date === todayKey ? '오늘' : (d.date.endsWith('-01') ? esc(shortDate(d.date)) : Number(d.date.slice(8, 10)))}</span>`).join('')}</div>
      <div class="legend"><span><i style="background:var(--note)"></i>맞힌 문제</span><span><i style="background:#cfc5ff"></i>틀린 문제</span></div>`;

    const chapterRows = r.chapters.length
      ? r.chapters.map(c => `<tr>
          <td><b>${esc(c.name)}</b></td>
          <td class="num">${c.count}</td>
          <td class="num">${c.answers}</td>
          <td>${rateBar(c.correct, c.answers)}</td>
          <td class="num">${c.last ? esc(shortDate(c.last)) : '<span class="muted">아직 안 함</span>'}</td>
        </tr>`).join('')
      : '<tr><td colspan="5" class="empty-row">챕터가 없어요</td></tr>';

    const mostWrong = r.mostWrong.length
      ? r.mostWrong.map((q, i) => `<div class="word">
          <span class="rank">${i + 1}</span>
          <div class="w"><b>${esc(q.question)} → ${esc(answerText(q.answer))}</b><small>${esc(q.chapterName)} · ${q.answers}번 중 ${q.wrong}번 틀림 · 마지막 ${esc(shortDate(q.lastWrong))}</small></div>
          <span class="badge bad">${q.wrong}회</span>
        </div>`).join('')
      : '<div class="empty-row">아직 틀린 단어가 없어요 👏</div>';

    const note = r.note.length
      ? r.note.map(n => `<div class="word">
          <div class="w"><b>${esc(n.question)} → ${esc(answerText(n.answer))}</b><small>${esc(n.chapterName)} · ${n.wrong}번 틀림</small></div>
          <span class="badge note">졸업까지 ${Math.max(0, 3 - n.streak)}번</span>
        </div>`).join('')
      : '<div class="empty-row">오답노트가 비어 있어요</div>';

    const recent = r.recent.length
      ? r.recent.map(x => `<tr>
          <td>${esc(x.time)}</td>
          <td>${esc(x.chapterName)}${x.mode === '오답노트' ? ' <span class="badge note">오답</span>' : ''}</td>
          <td class="wrap">${esc(x.question)}</td>
          <td class="wrap">${esc(x.input)}${x.correct ? '' : ` <span class="muted">(${esc(answerText(x.answer))})</span>`}</td>
          <td class="ox ${x.correct ? 'o' : 'x'}">${x.correct ? 'O' : 'X'}</td>
          <td class="num">${x.seconds}초</td>
        </tr>`).join('')
      : '<tr><td colspan="6" class="empty-row">아직 학습 기록이 없어요</td></tr>';

    root.innerHTML = `
      <div class="admin-head">
        <h1>Word<span>Master</span> 부모 페이지<small>${isDemo ? '체험 모드 · ' : ''}${esc(r.generated)} 기준</small></h1>
        <button class="small-btn" data-act="refresh">↻ 새로고침</button>
        ${isDemo ? '' : '<button class="small-btn" data-act="lock">🔒 잠그기</button>'}
      </div>

      <div class="kpis">
        <div class="kpi"><div class="label">오늘</div><div class="value">${t.answers}<small>문제</small></div><div class="sub">정답률 ${pct(t.correct, t.answers)}% · ${mins(t.seconds)}</div></div>
        <div class="kpi"><div class="label">최근 7일</div><div class="value">${w.answers}<small>문제</small></div><div class="sub">정답률 ${pct(w.correct, w.answers)}% · ${w.days}/7일 학습</div></div>
        <div class="kpi"><div class="label">연속 학습일</div><div class="value">${r.streak}<small>일 🔥</small></div><div class="sub">총 ${r.studyDays}일 학습</div></div>
        <div class="kpi"><div class="label">누적</div><div class="value">${r.totals.answers}<small>문제</small></div><div class="sub">정답률 ${pct(r.totals.correct, r.totals.answers)}% · ${r.totals.points}점</div></div>
      </div>

      <section class="panel">
        <h2>최근 14일 학습량<small>하루에 푼 문제 수</small></h2>
        ${chart}
      </section>

      <section class="panel">
        <h2>챕터별 현황</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>챕터</th><th class="num">문제 수</th><th class="num">푼 횟수</th><th>정답률</th><th class="num">마지막 학습</th></tr></thead>
          <tbody>${chapterRows}</tbody>
        </table></div>
      </section>

      <div class="grid-2">
        <section class="panel"><h2>자주 틀리는 단어<small>상위 10개</small></h2><div class="word-list">${mostWrong}</div></section>
        <section class="panel"><h2>지금 오답노트<small>${r.note.length}개 · 연속 3번 맞히면 졸업</small></h2><div class="word-list">${note}</div></section>
      </div>

      <section class="panel">
        <h2>최근 학습 기록<small>최근 30개</small></h2>
        <div class="table-wrap"><table>
          <thead><tr><th>시간</th><th>챕터</th><th>문제</th><th>입력한 답</th><th>결과</th><th class="num">시간</th></tr></thead>
          <tbody>${recent}</tbody>
        </table></div>
      </section>

      <section class="panel">
        <h2>바로가기</h2>
        <div class="links">
          <a href="${esc(r.links.chapters)}" target="_blank" rel="noopener">📁 챕터 폴더 (문제 편집)</a>
          <a href="${esc(r.links.results)}" target="_blank" rel="noopener">📊 학습결과 시트</a>
          <a href="${esc(r.links.folder)}" target="_blank" rel="noopener">🗂 WordMaster 폴더</a>
        </div>
      </section>
    `;
  }

  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'refresh') load();
    if (btn.dataset.act === 'lock') { forgetPin(); renderPin(); }
  });

  load();
})();
