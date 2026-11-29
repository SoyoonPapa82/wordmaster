// WordMaster 화면과 학습 로직
(function () {
  'use strict';

  const { Api } = window;
  const { Store } = Api;
  const app = document.getElementById('app');

  // ───────────── 도구 ─────────────

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function today() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // 주관식 채점: 앞뒤 공백 제거, 연속 공백 하나로, 대소문자 무시, | 로 복수 정답
  function normalize(s) {
    return String(s || '').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase();
  }
  function answers(q) { return String(q.answer).split('|').map(s => s.trim()).filter(Boolean); }
  function mainAnswer(q) { return answers(q)[0] || q.answer; }
  function isCorrect(q, input) {
    const n = normalize(input);
    return n !== '' && answers(q).some(a => normalize(a) === n);
  }

  function hasLatin(s) { return /[A-Za-z]/.test(s || ''); }
  function speakText(q) { return q.speak || (hasLatin(mainAnswer(q)) ? mainAnswer(q) : (hasLatin(q.question) ? q.question : '')); }

  function stars(rate) { return rate >= 0.9 ? 3 : rate >= 0.7 ? 2 : 1; }
  function starText(n) { return '⭐'.repeat(n) + '☆'.repeat(3 - n); }

  let toastTimer;
  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2500);
  }

  // 아이용 큰 버튼 대화상자. 고른 버튼의 value를 돌려줌
  function ask(title, message, buttons) {
    return new Promise(resolve => {
      const wrap = document.createElement('div');
      wrap.className = 'modal-backdrop';
      wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
        <h2>${esc(title)}</h2>${message ? `<p>${esc(message)}</p>` : ''}
        <div class="modal-actions">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>
      </div>`;
      wrap.addEventListener('click', e => {
        const b = e.target.closest('button[data-i]');
        if (!b) return;
        wrap.remove();
        resolve(buttons[Number(b.dataset.i)].value);
      });
      document.body.appendChild(wrap);
    });
  }

  // ───────────── 풀던 문제 저장 (멈춤, 이어서 풀기) ─────────────
  // 답할 때마다 저장해서, 앱을 그냥 닫아도 이어서 풀 수 있음

  function saveSession() { if (state.session) Store.set('session', state.session); }
  function loadSession() { return Store.get('session', null); }
  function clearSession() { Store.set('session', null); }
  function doneCount(s) { return s.index + (s.answered ? 1 : 0); }

  async function confirmOverwrite() {
    const saved = loadSession();
    if (!saved) return true;
    return ask('풀던 문제가 있어요', `${saved.title}에서 ${saved.items.length}문제 중 ${doneCount(saved)}문제까지 풀었어요. 새로 시작하면 이어서 풀 수 없어요.`, [
      { label: '새로 시작하기', value: true },
      { label: '취소', value: false, cls: 'secondary' }
    ]);
  }

  // ───────────── 발음과 효과음 ─────────────

  let voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const vs = speechSynthesis.getVoices();
    voice = vs.find(v => v.lang === 'en-US') || vs.find(v => /^en/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }

  function speak(text) {
    if (!text || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    if (voice) u.voice = voice;
    u.rate = 0.85;
    speechSynthesis.speak(u);
  }

  let audioCtx = null;
  function beep(notes) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      let t = audioCtx.currentTime;
      notes.forEach(([freq, dur]) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'triangle';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.18, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(audioCtx.destination);
        o.start(t); o.stop(t + dur);
        t += dur * 0.8;
      });
    } catch (e) { /* 소리 없이 진행 */ }
  }
  const sound = {
    good: () => beep([[660, 0.12], [880, 0.2]]),
    bad: () => beep([[300, 0.18], [220, 0.25]]),
    finish: () => beep([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]])
  };

  // ───────────── 기록 (휴대폰 저장) ─────────────

  function loadStats() {
    return Store.get('stats', { total: 0, daily: {}, days: [], best: {} });
  }
  function saveStats(s) { Store.set('stats', s); }

  function addPoints(points) {
    const s = loadStats();
    const d = today();
    s.total += points;
    s.daily[d] = (s.daily[d] || 0) + points;
    if (!s.days.includes(d)) s.days.push(d);
    saveStats(s);
  }

  function streakDays(s) {
    const set = new Set(s.days);
    const d = new Date();
    const key = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    if (!set.has(key(d))) d.setDate(d.getDate() - 1); // 오늘 아직 안 했으면 어제부터 셈
    let n = 0;
    while (set.has(key(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ───────────── 상태 ─────────────

  const state = {
    chapters: Api.cachedChapters() || [],
    note: Api.cachedNote() || [],
    loading: true,
    error: '',
    session: null
  };

  // ───────────── 홈 ─────────────

  async function refreshHome() {
    state.loading = true;
    state.error = '';
    renderHome();
    try {
      await Api.flush();
      const [chapters, note] = await Promise.all([Api.chapters(), Api.note().catch(() => state.note)]);
      state.chapters = chapters;
      state.note = note;
    } catch (e) {
      state.error = state.chapters.length ? '' : '챕터를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.';
      if (state.chapters.length) toast('인터넷 연결이 없어 저장된 내용으로 보여줘요');
    }
    state.loading = false;
    if (!state.session) renderHome();
  }

  function renderHome() {
    state.session = null;
    const s = loadStats();
    const best = s.best || {};

    // 오답노트 챕터별 개수
    const noteByChapter = {};
    state.note.forEach(n => {
      noteByChapter[n.chapterId] = noteByChapter[n.chapterId] || { name: n.chapterName, count: 0 };
      noteByChapter[n.chapterId].count++;
    });

    let chaptersHtml;
    if (state.chapters.length) {
      chaptersHtml = state.chapters.map((c, i) => {
        const b = best[c.id];
        const meta = c.count + '문제' + (b ? ' · ' + b.date.slice(5).replace('-', '/') + ' 학습' : '');
        return `<button class="chapter" data-chapter="${esc(c.id)}">
          <span class="num">${i + 1}</span>
          <span class="info"><span class="name">${esc(c.name)}</span><br><span class="meta">${esc(meta)}</span></span>
          <span class="stars">${b ? starText(b.stars) : '<span class="meta">새 챕터</span>'}</span>
        </button>`;
      }).join('');
    } else if (state.loading) {
      chaptersHtml = '<div class="loading">챕터를 불러오는 중이에요…</div>';
    } else if (state.error) {
      chaptersHtml = `<div class="error">${esc(state.error)}</div><button class="btn secondary" data-action="retry">다시 시도</button>`;
    } else {
      chaptersHtml = '<div class="empty">아직 챕터가 없어요.<br>드라이브의 챕터 폴더에 문제 파일을 추가해 주세요.</div>';
    }

    const saved = loadSession();
    const resumeHtml = saved ? `
      <div class="card resume-card">
        <h2>⏸ 풀던 문제가 있어요</h2>
        <p>${esc(saved.title)} · ${saved.items.length}문제 중 ${doneCount(saved)}문제 풀었어요 · ${saved.score}점</p>
        <div class="resume-actions">
          <button class="btn" data-action="resume">▶ 이어서 풀기</button>
          <button class="btn secondary" data-action="discard">지우기</button>
        </div>
      </div>` : '';

    const noteCount = state.note.length;
    const noteChips = Object.keys(noteByChapter).length > 1
      ? Object.entries(noteByChapter).map(([id, v]) => `<button class="chip" data-note="${esc(id)}">${esc(v.name)}<b>${v.count}</b></button>`).join('')
      : '';

    app.innerHTML = `
      <div class="hello"><h1>Word<span>Master</span> 🐣</h1></div>
      ${Api.isDemo ? '<div class="demo-banner">체험 모드예요. 샘플 문제로 동작해요.</div>' : ''}
      <div class="stats">
        <div class="stat"><b>${s.daily[today()] || 0}</b><small>오늘 점수</small></div>
        <div class="stat"><b>${s.total}</b><small>누적 점수</small></div>
        <div class="stat"><b>${streakDays(s)}🔥</b><small>연속 학습일</small></div>
      </div>
      ${resumeHtml}
      <div class="card note-card">
        <h2>📝 오답노트</h2>
        <p>${noteCount ? `자주 틀린 문제가 ${noteCount}개 있어요. ${window.CONFIG.NOTE_SIZE}문제씩 다시 풀어봐요!` : '자주 틀린 문제가 없어요. 아주 잘하고 있어요! 👏'}</p>
        ${noteCount ? `<div class="chips"><button class="chip" data-note="">전체<b>${noteCount}</b></button>${noteChips}</div>` : ''}
      </div>
      <h2 class="section-title">📚 챕터</h2>
      <div class="chapter-list">${chaptersHtml}</div>
    `;
  }

  app.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn.dataset.chapter) return startRegular(btn.dataset.chapter);
    if (btn.dataset.note !== undefined) return startNote(btn.dataset.note || null);
    if (btn.dataset.choice !== undefined) return answerChoice(Number(btn.dataset.choice));
    if (btn.dataset.speak !== undefined) return speak(btn.dataset.speak);
    switch (btn.dataset.action) {
      case 'retry': return refreshHome();
      case 'home': return goHome();
      case 'pause': return pause();
      case 'resume': return resumeSession();
      case 'discard': return discardSession();
      case 'next': return nextQuestion();
      case 'again': return again();
    }
  });

  async function again() {
    const s = state.session;
    if (!s) return;
    if (s.mode === 'regular') return startRegular(s.chapterId);
    // 오답노트는 방금 푼 결과를 반영한 뒤 다시 구성
    app.innerHTML = '<div class="loading">오답노트를 정리하고 있어요…</div>';
    try { await Api.flush(); state.note = await Api.note(); } catch (e) { /* 저장된 목록 사용 */ }
    startNote(s.noteChapter);
  }

  app.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.matches('.short-form')) answerShort();
  });

  function goHome() {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    renderHome();
    refreshHome();
  }

  // ───────────── 풀이 시작 ─────────────

  async function pause() {
    const s = state.session;
    if (!s) return;
    const pausedAt = Date.now();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const choice = await ask('잠깐 쉬어요 ⏸', `${s.title} · ${s.items.length}문제 중 ${doneCount(s)}문제 풀었어요 · ${s.score}점`, [
      { label: '▶ 계속 풀기', value: 'continue' },
      { label: '💾 나중에 이어서 하기', value: 'later', cls: 'secondary' },
      { label: '그만하기', value: 'stop', cls: 'secondary danger' }
    ]);
    const keepGoing = () => { s.startedAt += Date.now() - pausedAt; }; // 쉬는 시간은 풀이 시간에서 뺌
    if (choice === 'continue') return keepGoing();
    if (choice === 'later') {
      saveSession();
      toast('저장했어요! 처음 화면에서 이어서 풀 수 있어요');
      return goHome();
    }
    const sure = await ask('정말 그만할까요?', '지금까지 얻은 점수와 기록은 남아요. 이어서 풀기는 사라져요.', [
      { label: '그만하기', value: true, cls: 'danger' },
      { label: '취소', value: false, cls: 'secondary' }
    ]);
    if (!sure) return keepGoing();
    clearSession();
    goHome();
  }

  function resumeSession() {
    const s = loadSession();
    if (!s) return renderHome();
    state.session = s;
    if (s.answered) s.index++; // 답하고 "다음"을 누르기 전에 멈췄던 경우
    if (s.index >= s.items.length) return renderResult();
    renderQuestion();
  }

  async function discardSession() {
    const ok = await ask('풀던 문제를 지울까요?', '지금까지 얻은 점수와 기록은 남아요.', [
      { label: '지우기', value: true, cls: 'danger' },
      { label: '취소', value: false, cls: 'secondary' }
    ]);
    if (!ok) return;
    clearSession();
    renderHome();
  }

  async function startRegular(chapterId) {
    const chapter = state.chapters.find(c => c.id === chapterId);
    if (!chapter) return;
    if (!(await confirmOverwrite())) return;
    app.innerHTML = '<div class="loading">문제를 준비하고 있어요…</div>';
    try {
      const qs = await Api.questions(chapterId);
      if (!qs.length) { toast('이 챕터에는 아직 문제가 없어요'); return renderHome(); }
      beginSession({
        mode: 'regular',
        chapterId,
        title: chapter.name,
        items: shuffle(qs).map(q => ({ q, chapterId, chapterName: chapter.name }))
      });
    } catch (e) {
      toast('문제를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
      renderHome();
    }
  }

  async function startNote(chapterId) {
    let list = state.note.filter(n => !chapterId || n.chapterId === chapterId);
    if (!list.length) { toast('풀 오답 문제가 없어요'); return renderHome(); }
    if (!(await confirmOverwrite())) return;
    list = list.slice().sort((a, b) => b.wrong - a.wrong).slice(0, window.CONFIG.NOTE_SIZE);
    beginSession({
      mode: 'note',
      noteChapter: chapterId,
      title: chapterId ? '오답노트 · ' + list[0].chapterName : '오답노트',
      items: shuffle(list).map(n => ({ q: n.q, chapterId: n.chapterId, chapterName: n.chapterName }))
    });
  }

  function beginSession(opts) {
    state.session = Object.assign(opts, { index: 0, score: 0, combo: 0, correct: 0, wrongs: [], answered: false });
    saveSession();
    renderQuestion();
  }

  // ───────────── 문제 화면 ─────────────

  function renderQuestion() {
    const s = state.session;
    const item = s.items[s.index];
    const q = item.q;
    s.answered = false;
    s.startedAt = Date.now();

    if (q.type === 'choice') {
      s.options = shuffle([mainAnswer(q)].concat(q.wrongs));
    }

    // 문제가 영어일 때만 미리 듣기 버튼을 보여줌 (답을 알려주지 않도록)
    const preSpeak = hasLatin(q.question) ? speakText(q) : '';

    const body = q.type === 'choice'
      ? `<div class="choices">${s.options.map((o, i) => `<button class="choice" data-choice="${i}">${esc(o)}</button>`).join('')}</div>`
      : `<form class="short-form" autocomplete="off">
           <input id="short-input" type="text" inputmode="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="영어로 써 보세요" enterkeyhint="done">
           <button class="btn" type="submit">확인</button>
         </form>`;

    app.innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" data-action="pause" aria-label="멈추기">⏸</button>
        <div class="progress"><div style="width:${(s.index / s.items.length) * 100}%"></div></div>
      </div>
      <div class="quiz-info">
        <span>${esc(s.title)} · <b>${s.index + 1}</b> / ${s.items.length}</span>
        <span>${s.combo >= 2 ? `<span class="combo">🔥${s.combo}콤보</span> · ` : ''}<b>${s.score}</b>점</span>
      </div>
      <div class="question">
        <div class="tag">${q.type === 'choice' ? '알맞은 답을 골라요' : '영어로 써 보세요'}</div>
        <div class="text">${esc(q.question)}</div>
        ${preSpeak ? `<button class="speak-btn" data-speak="${esc(preSpeak)}">🔊 듣기</button>` : ''}
      </div>
      ${body}
      <div id="after"></div>
    `;

    if (q.type === 'short') {
      const input = document.getElementById('short-input');
      setTimeout(() => input.focus(), 50);
    }
  }

  function answerChoice(i) {
    const s = state.session;
    if (!s || s.answered) return;
    const q = s.items[s.index].q;
    const picked = s.options[i];
    const ok = picked === mainAnswer(q);
    app.querySelectorAll('.choice').forEach((b, idx) => {
      b.disabled = true;
      if (s.options[idx] === mainAnswer(q)) b.classList.add('correct');
      else if (idx === i) b.classList.add('wrong');
    });
    finishAnswer(picked, ok);
  }

  function answerShort() {
    const s = state.session;
    if (!s || s.answered) return;
    const input = document.getElementById('short-input');
    if (!normalize(input.value)) { input.focus(); return; }
    const q = s.items[s.index].q;
    const ok = isCorrect(q, input.value);
    input.disabled = true;
    input.classList.add(ok ? 'correct' : 'wrong');
    app.querySelector('.short-form button').remove();
    input.blur();
    finishAnswer(input.value.trim(), ok);
  }

  function finishAnswer(input, ok) {
    const s = state.session;
    const item = s.items[s.index];
    const q = item.q;
    s.answered = true;

    let points = 0;
    if (ok) {
      s.combo++;
      s.correct++;
      points = 10 + (s.combo >= 3 ? 5 : 0);
      s.score += points;
      sound.good();
    } else {
      s.combo = 0;
      s.wrongs.push({ q, input });
      sound.bad();
    }
    addPoints(points);
    saveSession();

    Api.record({
      time: new Date().toISOString(),
      mode: s.mode,
      chapterId: item.chapterId,
      chapterName: item.chapterName,
      questionId: q.id,
      question: q.question,
      input,
      answer: q.answer,
      correct: ok,
      points,
      seconds: Math.round((Date.now() - s.startedAt) / 1000)
    });

    const say = speakText(q);
    const cheers = ['정답! 대단해요!', '맞았어요! 최고!', '정답이에요! 멋져요!', '딩동댕! 잘했어요!'];
    const after = document.getElementById('after');
    after.innerHTML = `
      <div class="feedback ${ok ? 'good' : 'bad'}">
        ${ok ? `⭕ ${cheers[Math.floor(Math.random() * cheers.length)]} +${points}${s.combo >= 3 ? ' (콤보 보너스!)' : ''}`
             : `❌ 아쉬워요!<small>정답은 <b>${esc(answers(q).join(' / '))}</b></small>`}
      </div>
      <div class="actions" style="margin-top:12px">
        ${say ? `<button class="btn secondary" data-speak="${esc(say)}">🔊 발음 듣기</button>` : ''}
        <button class="btn" data-action="next">${s.index + 1 < s.items.length ? '다음 문제 ▶' : '결과 보기 🎉'}</button>
      </div>
    `;
    // 진행 막대와 점수 갱신
    app.querySelector('.progress div').style.width = ((s.index + 1) / s.items.length) * 100 + '%';
    const info = app.querySelector('.quiz-info span:last-child');
    info.innerHTML = `${s.combo >= 2 ? `<span class="combo">🔥${s.combo}콤보</span> · ` : ''}<b>${s.score}</b>점`;

    if (ok && say) setTimeout(() => speak(say), 350);
  }

  function nextQuestion() {
    const s = state.session;
    if (!s || !s.answered) return;
    s.index++;
    if (s.index < s.items.length) renderQuestion();
    else renderResult();
  }

  // ───────────── 결과 화면 ─────────────

  function renderResult() {
    const s = state.session;
    const total = s.items.length;
    const rate = s.correct / total;
    const n = stars(rate);
    clearSession();
    sound.finish();

    // 챕터 최고 기록 (정규 풀이만)
    let isRecord = false;
    if (s.mode === 'regular') {
      const st = loadStats();
      st.best = st.best || {};
      const prev = st.best[s.chapterId];
      isRecord = !!prev && (n > prev.stars || (n === prev.stars && s.score > prev.score));
      if (!prev || n > prev.stars || (n === prev.stars && s.score > prev.score)) {
        st.best[s.chapterId] = { stars: n, score: s.score, date: today() };
      } else {
        prev.date = today();
      }
      saveStats(st);
    }

    const msg = n === 3 ? '완벽해요! 🎉' : n === 2 ? '잘했어요! 👍' : '조금만 더 힘내요! 💪';
    const wrongHtml = s.wrongs.length
      ? `<h2 class="section-title">틀린 문제</h2>
         <div class="wrong-list">${s.wrongs.map(w => {
            const say = speakText(w.q);
            return `<div class="wrong-item">
              <div class="q"><b>${esc(w.q.question)} → ${esc(answers(w.q).join(' / '))}</b><span>내 답: <s>${esc(w.input)}</s></span></div>
              ${say ? `<button class="icon-btn" data-speak="${esc(say)}" aria-label="발음 듣기">🔊</button>` : ''}
            </div>`;
          }).join('')}</div>`
      : '';

    app.innerHTML = `
      <div class="card result-hero">
        <div class="big-stars">${starText(n)}</div>
        <h2>${msg}</h2>
        <div class="score">${s.score}점</div>
        <div class="sub">${esc(s.title)} · ${total}문제 중 ${s.correct}문제 정답</div>
        ${isRecord ? '<div class="record">🏆 신기록!</div>' : ''}
      </div>
      ${wrongHtml}
      <div class="actions">
        <button class="btn ${s.mode === 'note' ? 'note' : ''}" data-action="again">다시 하기</button>
        <button class="btn secondary" data-action="home">처음으로</button>
      </div>
    `;

    // 오답노트 최신 상태로 갱신 (결과 전송 후)
    Api.flush().then(() => Api.note()).then(note => { state.note = note; }).catch(() => {});
  }

  // ───────────── 시작 ─────────────

  window.addEventListener('online', () => Api.flush());
  renderHome();
  refreshHome();
})();
