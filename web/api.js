// 데이터 처리: Apps Script와 통신하고, 휴대폰에 캐시와 전송 대기열을 저장함
(function () {
  'use strict';

  // ── 휴대폰 저장소 (실패해도 앱이 멈추지 않도록) ──
  const Store = {
    get(key, fallback) {
      try { const v = localStorage.getItem('wm_' + key); return v == null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('wm_' + key, JSON.stringify(value)); } catch (e) { /* 저장 불가 */ }
    }
  };

  const NOTE_MIN_WRONG = 2;
  const NOTE_GRADUATE = 3;

  // ── 체험 모드용 샘플 데이터 ──
  const DEMO = [
    { id: 'demo-fruit', fileName: '01 과일', name: '과일', questions: [
      { id: '1', type: 'choice', question: '사과', answer: 'apple', wrongs: ['banana', 'grape', 'lemon'], speak: '' },
      { id: '2', type: 'choice', question: '바나나', answer: 'banana', wrongs: ['apple', 'peach', 'melon'], speak: '' },
      { id: '3', type: 'choice', question: '포도', answer: 'grape', wrongs: ['orange', 'cherry', 'pear'], speak: '' },
      { id: '4', type: 'short', question: '딸기', answer: 'strawberry', wrongs: [], speak: '' },
      { id: '5', type: 'short', question: '수박', answer: 'watermelon', wrongs: [], speak: '' },
      { id: '6', type: 'choice', question: 'orange', answer: '오렌지', wrongs: ['레몬', '복숭아', '키위'], speak: 'orange' }
    ] },
    { id: 'demo-animal', fileName: '02 동물', name: '동물', questions: [
      { id: '1', type: 'choice', question: '고양이', answer: 'cat', wrongs: ['dog', 'cow', 'pig'], speak: '' },
      { id: '2', type: 'choice', question: '강아지', answer: 'dog', wrongs: ['cat', 'bird', 'fish'], speak: '' },
      { id: '3', type: 'short', question: '토끼', answer: 'rabbit|bunny', wrongs: [], speak: 'rabbit' },
      { id: '4', type: 'short', question: '사자', answer: 'lion', wrongs: [], speak: '' },
      { id: '5', type: 'choice', question: 'elephant', answer: '코끼리', wrongs: ['기린', '원숭이', '호랑이'], speak: 'elephant' }
    ] }
  ];

  const isDemo = !window.CONFIG.API_URL;

  // 학습결과 목록으로 오답노트를 계산 (Apps Script와 같은 규칙)
  function computeNote(results, chapters) {
    const stats = {};
    results.slice().sort((a, b) => new Date(a.time) - new Date(b.time)).forEach(r => {
      const key = r.chapterId + '::' + r.questionId;
      const s = stats[key] || (stats[key] = { chapterId: r.chapterId, questionId: String(r.questionId), wrong: 0, streak: 0, graduated: false });
      if (r.correct) {
        s.streak++;
        if (s.wrong >= NOTE_MIN_WRONG && s.streak >= NOTE_GRADUATE) s.graduated = true;
      } else {
        s.wrong++; s.streak = 0; s.graduated = false;
      }
    });
    const out = [];
    Object.values(stats).forEach(s => {
      if (s.wrong < NOTE_MIN_WRONG || s.graduated) return;
      const ch = chapters.find(c => c.id === s.chapterId);
      const q = ch && ch.questions.find(x => x.id === s.questionId);
      if (q) out.push({ chapterId: s.chapterId, chapterName: ch.name, wrong: s.wrong, streak: s.streak, q });
    });
    return out.sort((a, b) => b.wrong - a.wrong);
  }

  // ── Apps Script 통신 ──
  async function get(params) {
    const url = window.CONFIG.API_URL + '?' + new URLSearchParams(params).toString();
    const res = await fetch(url, { cache: 'no-store' });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || '서버 오류');
    return json;
  }

  async function post(results) {
    // text/plain으로 보내야 Apps Script에서 CORS 사전 요청 없이 받음
    const res = await fetch(window.CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ results })
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || '저장 실패');
    return json;
  }

  const Api = {
    isDemo,
    Store,

    async chapters() {
      if (isDemo) {
        return DEMO.map(c => ({ id: c.id, fileName: c.fileName, name: c.name, count: c.questions.length }));
      }
      const data = await get({ action: 'chapters' });
      Store.set('chapters', data.chapters);
      return data.chapters;
    },

    cachedChapters() { return Store.get('chapters', null); },

    async questions(chapterId) {
      if (isDemo) return DEMO.find(c => c.id === chapterId).questions;
      try {
        const data = await get({ action: 'questions', chapter: chapterId });
        Store.set('q_' + chapterId, data.questions);
        return data.questions;
      } catch (e) {
        const cached = Store.get('q_' + chapterId, null);
        if (cached) return cached;
        throw e;
      }
    },

    async note() {
      if (isDemo) return computeNote(Store.get('demo_results', []), DEMO);
      const data = await get({ action: 'note' });
      Store.set('note', data.note);
      return data.note;
    },

    cachedNote() { return isDemo ? computeNote(Store.get('demo_results', []), DEMO) : Store.get('note', []); },

    // 결과는 대기열에 넣고, 보낼 수 있을 때 보냄
    record(result) {
      const queue = Store.get('queue', []);
      queue.push(result);
      Store.set('queue', queue);
      return this.flush();
    },

    pending() { return Store.get('queue', []).length; },

    _flushing: null,
    flush() {
      if (this._flushing) return this._flushing;
      this._flushing = (async () => {
        // 한 박자 쉬어서, 아래 finally가 _flushing 대입보다 먼저 실행되지 않게 함
        await null;
        try {
          let queue = Store.get('queue', []);
          if (!queue.length) return;
          if (isDemo) {
            Store.set('demo_results', Store.get('demo_results', []).concat(queue));
          } else {
            await post(queue);
          }
          // 보내는 동안 새로 쌓인 것은 남겨둠
          queue = Store.get('queue', []).slice(queue.length);
          Store.set('queue', queue);
        } catch (e) {
          console.warn('결과 전송 실패, 나중에 다시 보냅니다.', e);
        } finally {
          this._flushing = null;
        }
      })();
      return this._flushing;
    }
  };

  window.Api = Api;
})();
