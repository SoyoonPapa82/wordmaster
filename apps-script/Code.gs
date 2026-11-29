/**
 * WordMaster - Google Apps Script 백엔드
 *
 * 처음 한 번: 편집기에서 setup 함수를 실행하세요.
 *   - 내 드라이브에 WordMaster 폴더, 챕터 폴더, 샘플 챕터 2개, 학습결과 시트를 만듭니다.
 * 그다음: 배포 > 새 배포 > 웹 앱 (실행: 나, 액세스: 모든 사용자)
 *
 * GET  ?action=chapters               챕터 목록
 * GET  ?action=questions&chapter=ID   챕터 문제
 * GET  ?action=note                   오답노트 문제 목록
 * POST {"results":[...]}              풀이 결과 저장 (Content-Type: text/plain)
 */

var ROOT_FOLDER_NAME = 'WordMaster';
var CHAPTER_FOLDER_NAME = '챕터';
var RESULT_FILE_NAME = '학습결과';
var TEMPLATE_FILE_NAME = '_챕터 템플릿';

var QUESTION_HEADERS = ['ID', '유형', '문제', '정답', '보기2', '보기3', '보기4', '발음'];
var RESULT_HEADERS = ['일시', '모드', '챕터', '챕터ID', '문제ID', '문제', '입력한 답', '정답', '정답여부', '획득점수', '소요시간(초)'];

/** 오답노트 규칙 */
var NOTE_MIN_WRONG = 2;     // 틀린 횟수가 이 이상이면 오답노트에 들어감
var NOTE_GRADUATE = 3;      // 연속으로 이만큼 맞히면 졸업

// ───────────────────────── 설정 ─────────────────────────

function setup() {
  var props = PropertiesService.getScriptProperties();
  var root = getOrCreateFolder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
  var chapters = getOrCreateFolder_(root, CHAPTER_FOLDER_NAME);

  // 학습결과 시트
  var resultId = props.getProperty('RESULT_ID');
  if (!resultId || !fileExists_(resultId)) {
    var rs = SpreadsheetApp.create(RESULT_FILE_NAME);
    var sh = rs.getSheets()[0];
    sh.setName('결과');
    sh.getRange(1, 1, 1, RESULT_HEADERS.length).setValues([RESULT_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    moveToFolder_(rs.getId(), root);
    resultId = rs.getId();
  }

  // 템플릿 (챕터 폴더 밖에 두어 앱 목록에는 나오지 않음)
  if (!root.getFilesByName(TEMPLATE_FILE_NAME).hasNext()) {
    createChapter_(root, TEMPLATE_FILE_NAME, [
      [1, '객관식', '사과', 'apple', 'banana', 'grape', 'lemon', ''],
      [2, '주관식', '엄마', 'mom|mother', '', '', '', 'mom']
    ]);
  }

  // 샘플 챕터 (챕터 폴더가 비어 있을 때만)
  if (!chapters.getFilesByType(MimeType.GOOGLE_SHEETS).hasNext()) {
    createChapter_(chapters, '01 과일', [
      [1, '객관식', '사과', 'apple', 'banana', 'grape', 'lemon', ''],
      [2, '객관식', '바나나', 'banana', 'apple', 'peach', 'melon', ''],
      [3, '객관식', '포도', 'grape', 'orange', 'cherry', 'pear', ''],
      [4, '주관식', '딸기', 'strawberry', '', '', '', ''],
      [5, '주관식', '수박', 'watermelon', '', '', '', ''],
      [6, '객관식', 'orange', '오렌지', '레몬', '복숭아', '키위', 'orange']
    ]);
    createChapter_(chapters, '02 동물', [
      [1, '객관식', '고양이', 'cat', 'dog', 'cow', 'pig', ''],
      [2, '객관식', '강아지', 'dog', 'cat', 'bird', 'fish', ''],
      [3, '주관식', '토끼', 'rabbit|bunny', '', '', '', 'rabbit'],
      [4, '주관식', '사자', 'lion', '', '', '', ''],
      [5, '객관식', 'elephant', '코끼리', '기린', '원숭이', '호랑이', 'elephant']
    ]);
  }

  props.setProperties({ ROOT_ID: root.getId(), CHAPTER_FOLDER_ID: chapters.getId(), RESULT_ID: resultId });
  Logger.log('설정 완료! 드라이브의 "' + ROOT_FOLDER_NAME + '" 폴더를 확인하세요.');
}

function createChapter_(folder, name, rows) {
  var ss = SpreadsheetApp.create(name);
  var sh = ss.getSheets()[0];
  sh.setName('문제');
  sh.getRange(1, 1, 1, QUESTION_HEADERS.length).setValues([QUESTION_HEADERS]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, QUESTION_HEADERS.length).setValues(rows);
  sh.setFrozenRows(1);
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(['객관식', '주관식'], true).build();
  sh.getRange(2, 2, 500, 1).setDataValidation(rule);
  moveToFolder_(ss.getId(), folder);
  return ss;
}

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function moveToFolder_(fileId, folder) {
  DriveApp.getFileById(fileId).moveTo(folder);
}

function fileExists_(id) {
  try { return !DriveApp.getFileById(id).isTrashed(); } catch (e) { return false; }
}

function prop_(key) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) throw new Error('setup 함수를 먼저 실행해 주세요.');
  return v;
}

// ───────────────────────── 웹앱 진입점 ─────────────────────────

function doGet(e) {
  return respond_(function () {
    var p = (e && e.parameter) || {};
    switch (p.action) {
      case 'chapters': return { chapters: listChapters_() };
      case 'questions': return { questions: readQuestions_(p.chapter) };
      case 'note': return { note: buildNote_() };
      default: return { ok: true, app: 'WordMaster' };
    }
  });
}

function doPost(e) {
  return respond_(function () {
    var body = JSON.parse(e.postData.contents || '{}');
    var results = body.results || [];
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      return { saved: appendResults_(results) };
    } finally {
      lock.releaseLock();
    }
  });
}

function respond_(fn) {
  var out;
  try { out = fn(); out.ok = out.ok !== false; }
  catch (err) { out = { ok: false, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ───────────────────────── 챕터와 문제 ─────────────────────────

function listChapters_() {
  var folder = DriveApp.getFolderById(prop_('CHAPTER_FOLDER_ID'));
  var it = folder.getFilesByType(MimeType.GOOGLE_SHEETS);
  var list = [];
  while (it.hasNext()) {
    var f = it.next();
    var fileName = f.getName();
    var count = 0;
    try { count = readQuestions_(f.getId()).length; } catch (err) { count = 0; }
    list.push({
      id: f.getId(),
      fileName: fileName,
      name: fileName.replace(/^\s*\d+[\s._-]*/, '') || fileName,
      count: count,
      updated: f.getLastUpdated().toISOString()
    });
  }
  list.sort(function (a, b) { return a.fileName.localeCompare(b.fileName, 'ko', { numeric: true }); });
  return list;
}

/** 챕터 파일의 첫 번째 시트를 읽어 문제 목록으로 바꿈 */
function readQuestions_(chapterId) {
  if (!chapterId) throw new Error('chapter 값이 없습니다.');
  // 챕터 폴더 안의 파일인지 확인 (다른 파일을 읽지 못하도록)
  var file = DriveApp.getFileById(chapterId);
  var chapterFolderId = prop_('CHAPTER_FOLDER_ID');
  var parents = file.getParents(), inFolder = false;
  while (parents.hasNext()) if (parents.next().getId() === chapterFolderId) inFolder = true;
  if (!inFolder) throw new Error('챕터 폴더에 없는 파일입니다.');

  var values = SpreadsheetApp.openById(chapterId).getSheets()[0].getDataRange().getDisplayValues();
  if (values.length < 2) return [];
  var header = values[0].map(function (h) { return String(h).trim(); });
  var col = {};
  QUESTION_HEADERS.forEach(function (h) { col[h] = header.indexOf(h); });
  function cell(row, h) { return col[h] >= 0 ? String(row[col[h]] || '').trim() : ''; }

  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var id = cell(row, 'ID'), q = cell(row, '문제'), a = cell(row, '정답');
    if (!id || !q || !a) continue;
    var type = cell(row, '유형') === '주관식' ? 'short' : 'choice';
    var wrongs = ['보기2', '보기3', '보기4'].map(function (h) { return cell(row, h); }).filter(String);
    if (type === 'choice' && wrongs.length === 0) type = 'short'; // 보기가 없으면 주관식으로 처리
    out.push({ id: id, type: type, question: q, answer: a, wrongs: wrongs, speak: cell(row, '발음') });
  }
  return out;
}

// ───────────────────────── 결과 저장 ─────────────────────────

function resultSheet_() {
  return SpreadsheetApp.openById(prop_('RESULT_ID')).getSheets()[0];
}

function appendResults_(results) {
  if (!results.length) return 0;
  var rows = results.map(function (r) {
    return [
      r.time ? new Date(r.time) : new Date(),
      r.mode === 'note' ? '오답노트' : '정규',
      r.chapterName || '',
      r.chapterId || '',
      String(r.questionId || ''),
      r.question || '',
      r.input || '',
      r.answer || '',
      r.correct ? 'O' : 'X',
      Number(r.points) || 0,
      Number(r.seconds) || 0
    ];
  });
  var sh = resultSheet_();
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, RESULT_HEADERS.length).setValues(rows);
  return rows.length;
}

// ───────────────────────── 오답노트 ─────────────────────────

/**
 * 학습결과를 시간순으로 훑으며 문제별 상태를 계산함
 *  - 틀리면: 틀린 횟수 +1, 연속 정답 0, 졸업 취소
 *  - 맞히면: 연속 정답 +1, 오답노트 대상이면서 연속 정답이 기준 이상이면 졸업
 */
function computeStats_() {
  var sh = resultSheet_();
  var last = sh.getLastRow();
  var stats = {};
  if (last < 2) return stats;
  var values = sh.getRange(2, 1, last - 1, RESULT_HEADERS.length).getValues();
  values.sort(function (a, b) { return new Date(a[0]) - new Date(b[0]); });
  values.forEach(function (v) {
    var key = v[3] + '::' + v[4];
    var s = stats[key] || (stats[key] = { chapterId: String(v[3]), questionId: String(v[4]), wrong: 0, streak: 0, graduated: false });
    if (v[8] === 'O') {
      s.streak++;
      if (s.wrong >= NOTE_MIN_WRONG && s.streak >= NOTE_GRADUATE) s.graduated = true;
    } else {
      s.wrong++;
      s.streak = 0;
      s.graduated = false;
    }
  });
  return stats;
}

function buildNote_() {
  var stats = computeStats_();
  var items = Object.keys(stats).map(function (k) { return stats[k]; })
    .filter(function (s) { return s.wrong >= NOTE_MIN_WRONG && !s.graduated; });
  if (!items.length) return [];

  var chapters = {};
  listChapters_().forEach(function (c) { chapters[c.id] = c; });

  var cache = {};
  var out = [];
  items.forEach(function (s) {
    var ch = chapters[s.chapterId];
    if (!ch) return; // 삭제된 챕터
    if (!cache[s.chapterId]) cache[s.chapterId] = readQuestions_(s.chapterId);
    var q = cache[s.chapterId].filter(function (x) { return x.id === s.questionId; })[0];
    if (!q) return; // 삭제된 문제
    out.push({ chapterId: s.chapterId, chapterName: ch.name, wrong: s.wrong, streak: s.streak, q: q });
  });
  out.sort(function (a, b) { return b.wrong - a.wrong; });
  return out;
}
