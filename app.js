const state = {
  lessons: [],
  activeLesson: null,
  activeView: 'all',
  saved: new Set(JSON.parse(localStorage.getItem('fieldnotes-saved') || '[]')),
  speech: {
    utterances: [],
    index: 0,
    active: false,
    lessonId: null
  }
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
}[char]));
const formatDate = (date) => {
  const [year, month, day] = date.split('-');
  return `${year}.${month}.${day}`;
};
const topicShort = {
  Science: '科学',
  'Chinese culture': '中国文化',
  Environment: '环境',
  Health: '健康',
  'Education & culture': '教育文化',
  'World society': '世界社会',
  'Guangzhou local': '广州本土'
};
const topicClass = {
  Science: 'science',
  'Chinese culture': 'culture',
  Environment: 'environment',
  Health: 'health',
  'Education & culture': 'education',
  'World society': 'society',
  'Guangzhou local': 'guangzhou'
};
const levelClass = { A2: 'a2', B1: 'b1', B2: 'b2' };
const levelLabel = { A2: 'A2', B1: 'B1', B2: 'B2' };

document.addEventListener('DOMContentLoaded', init);

async function init() {
  try {
    const response = await fetch('lessons.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`lessons.json ${response.status}`);
    state.lessons = await response.json();
  } catch (error) {
    console.error(error);
    const isFile = window.location.protocol === 'file:';
    showToast(isFile ? '请用本地服务器打开：python -m http.server 8765' : '资料库加载失败，请检查 lessons.json 是否可访问。');
    return;
  }

  updateCounts();
  buildTopicNavigation();
  buildTopicFilter();
  bindGlobalEvents();
  renderArticles();
  syncSavedCount();
}

function updateCounts() {
  $('#article-count').textContent = String(state.lessons.length).padStart(2, '0');
  $('#sidebar-total').textContent = String(state.lessons.length).padStart(2, '0');
  const topics = new Set(state.lessons.flatMap((lesson) => lesson.topics));
  $('#topic-count').textContent = String(topics.size).padStart(2, '0');
}

function buildTopicNavigation() {
  const counts = countTopics();
  const order = ['Science', 'Chinese culture', 'Environment', 'Health', 'Education & culture', 'World society', 'Guangzhou local'];
  $('#topic-nav').innerHTML = order.filter((topic) => counts[topic]).map((topic) => `
    <button class="topic-nav-item" type="button" data-topic="${escapeHtml(topic)}">
      <span class="topic-dot topic-${topicClass[topic] || 'default'}"></span><span>${topicShort[topic] || topic}</span><small>${counts[topic]}</small>
    </button>`).join('');
  $$('.topic-nav-item').forEach((button) => button.addEventListener('click', () => {
    $('#topic-filter').value = button.dataset.topic;
    state.activeView = 'all';
    setActiveNav('all');
    renderArticles();
    $('#library-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}

function countTopics() {
  return state.lessons.flatMap((lesson) => lesson.topics).reduce((counts, topic) => {
    counts[topic] = (counts[topic] || 0) + 1;
    return counts;
  }, {});
}

function buildTopicFilter() {
  const counts = countTopics();
  const topics = Object.keys(counts).sort((a, b) => (topicShort[a] || a).localeCompare(topicShort[b] || b, 'zh-CN'));
  $('#topic-filter').insertAdjacentHTML('beforeend', topics.map((topic) => `<option value="${escapeHtml(topic)}">${escapeHtml(topicShort[topic] || topic)}</option>`).join(''));
}

function bindGlobalEvents() {
  $('#search-input').addEventListener('input', renderArticles);
  ['topic-filter', 'level-filter', 'date-from', 'date-to', 'sort-filter'].forEach((id) => {
    $(`#${id}`).addEventListener('change', renderArticles);
  });
  $('#date-toggle').addEventListener('click', () => {
    const expanded = $('#filter-panel').classList.toggle('show-date');
    $('#date-toggle').setAttribute('aria-expanded', String(expanded));
    $('#date-toggle').innerHTML = `日期范围 <span>${expanded ? '－' : '＋'}</span>`;
  });
  $('#reset-filters').addEventListener('click', resetFilters);
  $('#empty-reset').addEventListener('click', resetFilters);
  $$('.nav-item').forEach((button) => button.addEventListener('click', () => {
    state.activeView = button.dataset.view;
    setActiveNav(state.activeView);
    renderArticles();
  }));
  $('#open-level-guide').addEventListener('click', openGuide);
  $('#level-guide-inline').addEventListener('click', openGuide);
  $('#close-guide').addEventListener('click', () => $('#guide-dialog').close());
  $('#mobile-menu').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#close-lesson').addEventListener('click', closeLesson);
  $('#close-lesson-icon').addEventListener('click', closeLesson);
  $('#lesson-bookmark').addEventListener('click', () => {
    if (!state.activeLesson) return;
    toggleSaved(state.activeLesson.id);
    updateLessonBookmark();
  });
  $('#play-article').addEventListener('click', () => {
    if (state.speech.active) {
      window.speechSynthesis.pause();
      $('#pause-article').disabled = false;
      $('#reader-status').textContent = '已暂停，可继续播放';
      return;
    }
    startSpeech();
  });
  $('#pause-article').addEventListener('click', () => {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      $('#reader-status').textContent = '继续朗读…';
    } else {
      window.speechSynthesis.pause();
      $('#reader-status').textContent = '已暂停';
    }
  });
  $('#speech-rate').addEventListener('change', () => {
    if (state.speech.active) {
      window.speechSynthesis.cancel();
      startSpeech(state.speech.index);
    }
  });
  $('#download-student').addEventListener('click', () => downloadPractice(false));
  $('#download-teacher').addEventListener('click', () => downloadPractice(true));
  $('#print-student').addEventListener('click', () => printPractice(false));
  $('#print-teacher').addEventListener('click', () => printPractice(true));
  $('#download-blank-map').addEventListener('click', downloadBlankMap);
  $('#print-blank-map').addEventListener('click', () => printBlankMap());
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#search-input').focus();
    }
    if (event.key === 'Escape') {
      if ($('#lesson-dialog').open) closeLesson();
      if ($('#guide-dialog').open) $('#guide-dialog').close();
    }
  });
}

function setActiveNav(view) {
  $$('.nav-item').forEach((button) => button.classList.toggle('is-active', button.dataset.view === view));
  $('#current-view-label').textContent = view === 'saved' ? '我的收藏' : '全部文章';
  document.body.classList.remove('nav-open');
}

function resetFilters() {
  $('#search-input').value = '';
  $('#topic-filter').value = '';
  $('#level-filter').value = '';
  $('#date-from').value = '';
  $('#date-to').value = '';
  $('#sort-filter').value = 'newest';
  renderArticles();
}

function getFilteredLessons() {
  const query = $('#search-input').value.trim().toLowerCase();
  const topic = $('#topic-filter').value;
  const level = $('#level-filter').value;
  const from = $('#date-from').value;
  const to = $('#date-to').value;
  let lessons = state.lessons.filter((lesson) => {
    if (state.activeView === 'saved' && !state.saved.has(lesson.id)) return false;
    if (topic && !lesson.topics.includes(topic)) return false;
    if (level && lesson.level !== level) return false;
    if (from && lesson.sourceDate < from) return false;
    if (to && lesson.sourceDate > to) return false;
    if (!query) return true;
    const text = [
      lesson.title, lesson.subtitle, lesson.sourceOrg, lesson.sourceTitle,
      ...lesson.topics, ...lesson.paragraphs.flat(), ...lesson.vocabulary.map((word) => `${word.word} ${word.en} ${word.zh}`)
    ].join(' ').toLowerCase();
    return text.includes(query);
  });
  const sort = $('#sort-filter').value;
  if (sort === 'oldest') lessons.sort((a, b) => a.sourceDate.localeCompare(b.sourceDate));
  else if (sort === 'level') lessons.sort((a, b) => ({ A2: 1, B1: 2, B2: 3 }[a.level] - ({ A2: 1, B1: 2, B2: 3 }[b.level]) || b.sourceDate.localeCompare(a.sourceDate)));
  else lessons.sort((a, b) => b.sourceDate.localeCompare(a.sourceDate));
  return lessons;
}

function renderArticles() {
  const lessons = getFilteredLessons();
  const total = state.lessons.length;
  const prefix = state.activeView === 'saved' ? '收藏夹中有' : '显示';
  $('#results-summary').textContent = `${prefix} ${lessons.length} / ${total} 篇文章`;
  $('#article-grid').innerHTML = lessons.map(renderArticleCard).join('');
  $('#empty-state').hidden = lessons.length > 0;
  $$('.article-card').forEach((card) => {
    card.addEventListener('click', (event) => {
      if (event.target.closest('.card-bookmark')) return;
      openLesson(card.dataset.id);
    });
  });
  $$('.card-bookmark').forEach((button) => button.addEventListener('click', () => {
    toggleSaved(button.dataset.id);
    renderArticles();
  }));
}

function renderArticleCard(lesson) {
  const topic = lesson.topics[0];
  const paragraphs = lesson.paragraphs.flat();
  const preview = paragraphs[0];
  const saved = state.saved.has(lesson.id);
  const latest = lesson.sourceDate >= '2026-12-01';
  return `
    <article class="article-card card-${topicClass[topic] || 'default'}" data-id="${lesson.id}">
      <div class="card-topline"><div class="card-tags"><span class="topic-tag">${escapeHtml(topicShort[topic] || topic)}</span>${latest ? '<span class="new-tag">NEW</span>' : ''}</div><button class="card-bookmark ${saved ? 'is-saved' : ''}" type="button" data-id="${lesson.id}" aria-label="${saved ? '取消收藏' : '收藏'}">${saved ? '♥' : '♡'}</button></div>
      <div class="card-body">
        <p class="card-kicker">${escapeHtml(lesson.sourceOrg)} <span>·</span> ${formatDate(lesson.sourceDate)}</p>
        <h3>${escapeHtml(lesson.title)}</h3>
        <p class="card-subtitle">${escapeHtml(lesson.subtitle)}</p>
        <p class="card-preview">${escapeHtml(preview)}</p>
      </div>
      <div class="card-footer"><span class="level-pill level-${levelClass[lesson.level]}"><i></i>${lesson.level} · ${lesson.audience.split('·')[0].trim()}</span><span class="reading-time">◷ ${lesson.minutes} MIN READ</span><span class="card-arrow">↗</span></div>
    </article>`;
}

function openLesson(id) {
  state.activeLesson = state.lessons.find((lesson) => lesson.id === id);
  if (!state.activeLesson) return;
  const lesson = state.activeLesson;
  $('#lesson-dialog').className = `lesson-dialog lesson-${levelClass[lesson.level]}`;
  $('#lesson-title').textContent = lesson.title;
  $('#lesson-subtitle').textContent = lesson.subtitle;
  $('#lesson-meta').innerHTML = `<div class="lesson-topic-row"><span class="topic-tag">${escapeHtml(topicShort[lesson.topics[0]] || lesson.topics[0])}</span><span class="lesson-date">${formatDate(lesson.sourceDate)} · ${escapeHtml(lesson.audience)}</span></div>`;
  $('#source-link').textContent = lesson.sourceTitle;
  $('#source-link').href = lesson.sourceUrl;
  $('#source-details').textContent = `${lesson.sourceOrg} · 发布于 ${formatDate(lesson.sourceDate)}`;
  $('#source-language').textContent = lesson.sourceLanguage ? `原文为${lesson.sourceLanguage}，英文版为事实改写` : '官方英文来源';
  $('#grammar-name').textContent = lesson.grammar.name;
  $('#grammar-note').textContent = lesson.grammar.note;
  $('#vocab-count').textContent = `${String(lesson.vocabulary.length).padStart(2, '0')} WORDS`;
  $('#map-type').textContent = lesson.map.kind.toUpperCase();
  $('#map-description').textContent = lesson.map.description;
  $('#level-chip').className = `level-chip level-${levelClass[lesson.level]}`;
  $('#level-chip').textContent = `${lesson.level} · ${lesson.level === 'A2' ? '绿色' : lesson.level === 'B1' ? '黄色' : '红色'}`;
  $('#audience-label').textContent = `推荐：${lesson.audience}`;
  renderReading(lesson);
  renderVocabulary(lesson);
  renderMap(lesson);
  renderQuestions(lesson);
  updateLessonBookmark();
  resetSpeech();
  $('#lesson-dialog').showModal();
  document.body.classList.add('dialog-open');
  $('#lesson-dialog').scrollTop = 0;
}

function closeLesson() {
  resetSpeech();
  if ($('#lesson-dialog').open) $('#lesson-dialog').close();
  document.body.classList.remove('dialog-open');
}

function updateLessonBookmark() {
  const isSaved = state.activeLesson && state.saved.has(state.activeLesson.id);
  const button = $('#lesson-bookmark');
  button.textContent = isSaved ? '♥' : '♡';
  button.classList.toggle('is-saved', Boolean(isSaved));
  button.setAttribute('aria-label', isSaved ? '取消收藏文章' : '收藏文章');
}

function renderReading(lesson) {
  const grammarExamples = new Set(lesson.grammar.examples || []);
  $('#article-reading').innerHTML = lesson.paragraphs.map((paragraph, pIndex) => `
    <div class="reading-paragraph" data-paragraph="${pIndex}">
      ${paragraph.map((sentence, sIndex) => {
        const sentenceWithMark = highlightGrammar(sentence, grammarExamples);
        return `<button class="sentence" type="button" data-text="${escapeHtml(sentence)}" data-sentence="${pIndex}-${sIndex}">${sentenceWithMark}</button>`;
      }).join(' ')}
    </div>`).join('');
  $$('.sentence').forEach((button) => button.addEventListener('click', () => speakSingleSentence(button)));
}

function highlightGrammar(sentence, examples) {
  let highlighted = escapeHtml(sentence);
  examples.forEach((example) => {
    const escaped = escapeHtml(example);
    const pattern = new RegExp(`(${escaped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    highlighted = highlighted.replace(pattern, '<mark class="grammar-mark">$1</mark>');
  });
  return highlighted;
}

function renderVocabulary(lesson) {
  $('#vocab-list').innerHTML = lesson.vocabulary.map((word) => `
    <button class="vocab-item" type="button" data-word="${escapeHtml(word.word)}">
      <span class="vocab-speak">▶</span><span class="vocab-word">${escapeHtml(word.word)}</span><span class="vocab-part">${escapeHtml(word.part)}</span><span class="vocab-chevron">⌄</span>
      <span class="vocab-detail"><span><b>EN</b>${escapeHtml(word.en)}</span><span><b>中</b>${escapeHtml(word.zh)}</span><span><b>例</b>${escapeHtml(word.example)}</span></span>
    </button>`).join('');
  $$('.vocab-item').forEach((item, index) => item.addEventListener('click', () => {
    item.classList.toggle('is-open');
    speakText(lesson.vocabulary[index].word, 0.88);
  }));
}

function renderMap(lesson) {
  const map = lesson.map;
  const maxX = Math.max(...map.nodes.map((node) => node.x + node.w), 840);
  const maxY = Math.max(...map.nodes.map((node) => node.y + node.h), 330);
  const edges = map.edges.map(([from, to]) => {
    const start = map.nodes[from];
    const end = map.nodes[to];
    const x1 = start.x + start.w;
    const y1 = start.y + start.h / 2;
    const x2 = end.x;
    const y2 = end.y + end.h / 2;
    const curve = Math.max(20, Math.abs(x2 - x1) * 0.38);
    return `<path d="M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}" marker-end="url(#arrow)"></path>`;
  }).join('');
  const nodes = map.nodes.map((node, index) => `
    <div class="map-node ${index === 0 ? 'map-node-start' : ''}" style="left:${(node.x / maxX) * 100}%;top:${(node.y / maxY) * 100}%;width:${(node.w / maxX) * 100}%;min-height:${(node.h / maxY) * 100}%" data-node="${index}">
      <strong>${escapeHtml(node.label)}</strong><span>${escapeHtml(node.detail)}</span>
    </div>`).join('');
  $('#map-canvas').innerHTML = `<div class="map-art" style="aspect-ratio:${maxX}/${maxY}"><svg viewBox="0 0 ${maxX} ${maxY}" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 z"></path></marker></defs>${edges}</svg>${nodes}</div>`;
}

function renderQuestions(lesson) {
  $('#question-total').textContent = `${lesson.questions.length} QUESTIONS`;
  $('#question-list').innerHTML = lesson.questions.map((question, index) => {
    const number = String(index + 1).padStart(2, '0');
    if (question.type === 'short') {
      return `<article class="question-card" data-question="${index}"><div class="question-number">${number}</div><div class="question-content"><h3>${escapeHtml(question.question)}</h3><textarea rows="2" placeholder="用英文写下你的答案…"></textarea><button class="answer-toggle" type="button">查看参考答案 <span>＋</span></button><div class="answer-panel"><strong>参考答案</strong><p>${escapeHtml(question.model)}</p><small>${escapeHtml(question.explanation)}</small></div></div></article>`;
    }
    return `<article class="question-card" data-question="${index}"><div class="question-number">${number}</div><div class="question-content"><h3>${escapeHtml(question.question)}</h3><div class="option-list">${question.options.map((option, optionIndex) => `<button type="button" class="option" data-option="${optionIndex}"><span>${String.fromCharCode(65 + optionIndex)}</span>${escapeHtml(option)}</button>`).join('')}</div><button class="answer-toggle" type="button">查看答案与解析 <span>＋</span></button><div class="answer-panel"><strong>答案：${String.fromCharCode(65 + question.answer)} · ${escapeHtml(question.options[question.answer])}</strong><p>${escapeHtml(question.explanation)}</p></div></div></article>`;
  }).join('');
  $$('.answer-toggle').forEach((button) => button.addEventListener('click', () => {
    const panel = button.nextElementSibling;
    const open = panel.classList.toggle('is-open');
    button.classList.toggle('is-open', open);
    button.querySelector('span').textContent = open ? '－' : '＋';
  }));
  $$('.option').forEach((button) => button.addEventListener('click', () => {
    const question = state.activeLesson.questions[Number(button.closest('.question-card').dataset.question)];
    $$('.option', button.closest('.option-list')).forEach((option) => option.classList.remove('selected', 'is-right', 'is-wrong'));
    button.classList.add('selected');
    button.classList.add(Number(button.dataset.option) === question.answer ? 'is-right' : 'is-wrong');
  }));
}

function toggleSaved(id) {
  if (state.saved.has(id)) state.saved.delete(id);
  else state.saved.add(id);
  localStorage.setItem('fieldnotes-saved', JSON.stringify([...state.saved]));
  syncSavedCount();
  showToast(state.saved.has(id) ? '已加入收藏' : '已取消收藏');
}

function syncSavedCount() {
  $('#saved-total').textContent = String(state.saved.size).padStart(2, '0');
}

function speakText(text, rate = Number($('#speech-rate').value || 1), onEnd) {
  if (!('speechSynthesis' in window)) {
    showToast('当前浏览器不支持语音朗读。');
    return null;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = rate;
  utterance.pitch = 1;
  utterance.voice = findEnglishVoice();
  utterance.onend = () => onEnd?.();
  window.speechSynthesis.speak(utterance);
  return utterance;
}

function findEnglishVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices().filter((voice) => /^en(?:-|_)/i.test(voice.lang));
  return voices.find((voice) => /natural|neural|aria|jenny|samantha|google us english/i.test(voice.name))
    || voices.find((voice) => voice.lang.toLowerCase() === 'en-us')
    || voices[0]
    || null;
}

function speakSingleSentence(button) {
  resetSpeech();
  $$('.sentence').forEach((sentence) => sentence.classList.remove('is-speaking'));
  button.classList.add('is-speaking');
  $('#reader-status').textContent = '正在播放这一句…';
  speakText(button.dataset.text, Number($('#speech-rate').value || 1), () => {
    button.classList.remove('is-speaking');
    $('#reader-status').textContent = '点句子可单独播放';
  });
}

function startSpeech(startIndex = 0) {
  const sentences = $$('.sentence');
  if (!sentences.length) return;
  window.speechSynthesis.cancel();
  state.speech.active = true;
  state.speech.lessonId = state.activeLesson.id;
  state.speech.utterances = sentences.map((button) => button.dataset.text);
  state.speech.index = startIndex;
  $('#play-icon').textContent = 'Ⅱ';
  $('#play-label').textContent = '朗读中';
  $('#pause-article').disabled = false;
  speakNext();
}

function speakNext() {
  const index = state.speech.index;
  const sentences = $$('.sentence');
  if (!state.speech.active || index >= state.speech.utterances.length) {
    endSpeech();
    return;
  }
  sentences.forEach((sentence, i) => sentence.classList.toggle('is-speaking', i === index));
  $('#reader-status').textContent = `正在播放第 ${index + 1} 句，共 ${state.speech.utterances.length} 句`;
  const utterance = new SpeechSynthesisUtterance(state.speech.utterances[index]);
  utterance.lang = 'en-US';
  utterance.rate = Number($('#speech-rate').value || 1);
  utterance.voice = findEnglishVoice();
  utterance.onend = () => {
    state.speech.index += 1;
    speakNext();
  };
  utterance.onerror = () => endSpeech();
  window.speechSynthesis.speak(utterance);
}

function endSpeech() {
  state.speech.active = false;
  $$('.sentence').forEach((sentence) => sentence.classList.remove('is-speaking'));
  $('#play-icon').textContent = '▶';
  $('#play-label').textContent = '朗读全文';
  $('#pause-article').disabled = true;
  $('#reader-status').textContent = '点句子可单独播放';
}

function resetSpeech() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  state.speech.active = false;
  state.speech.index = 0;
  $$('.sentence').forEach((sentence) => sentence.classList.remove('is-speaking'));
  const playIcon = $('#play-icon');
  if (playIcon) playIcon.textContent = '▶';
  const playLabel = $('#play-label');
  if (playLabel) playLabel.textContent = '朗读全文';
  const pause = $('#pause-article');
  if (pause) pause.disabled = true;
  const status = $('#reader-status');
  if (status) status.textContent = '点句子可单独播放';
}

function openGuide() {
  $('#guide-dialog').showModal();
}

function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('is-visible'), 2600);
}

function downloadPractice(withAnswers) {
  if (!state.activeLesson) return;
  const lesson = state.activeLesson;
  const html = buildPrintableDocument(lesson, withAnswers, false);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${lesson.id}-${withAnswers ? 'teacher' : 'student'}.html`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1000);
  showToast(`${withAnswers ? '教师版' : '学生版'}已下载，可在浏览器中打印或保存为 PDF。`);
}

function printPractice(withAnswers) {
  if (!state.activeLesson) return;
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    showToast('浏览器拦截了打印窗口，请允许弹窗后重试。');
    return;
  }
  printWindow.document.write(buildPrintableDocument(state.activeLesson, withAnswers, false));
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => printWindow.print(), 250);
}

function downloadBlankMap() {
  if (!state.activeLesson) return;
  const lesson = state.activeLesson;
  const svg = buildMapSvg(lesson.map, true);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${lesson.id}-blank-concept-map.svg`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1000);
  showToast('空白 Concept Map 已下载。');
}

function printBlankMap() {
  if (!state.activeLesson) return;
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;
  printWindow.document.write(buildPrintableDocument(state.activeLesson, false, true));
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => printWindow.print(), 250);
}

function buildPrintableDocument(lesson, withAnswers, blankMap) {
  const questions = lesson.questions.map((question, index) => {
    const q = `<div class="q"><b>${index + 1}. ${escapeHtml(question.question)}</b>${question.type === 'short' ? '<div class="lines"></div>' : `<ol type="A">${question.options.map((option) => `<li>${escapeHtml(option)}</li>`).join('')}</ol>`}</div>`;
    if (!withAnswers) return q;
    return `${q}<div class="answer"><b>答案与解析</b> ${question.type === 'short' ? escapeHtml(question.model) : `${String.fromCharCode(65 + question.answer)}. ${escapeHtml(question.explanation)}`}</div>`;
  }).join('');
  const blank = blankMap || !withAnswers;
  const map = buildMapSvg(lesson.map, blank);
  const vocabulary = `<section><h2>Vocabulary</h2>${lesson.vocabulary.map((word) => `<p><b>${escapeHtml(word.word)}</b> — ${escapeHtml(word.en)} · ${escapeHtml(word.zh)} · ${escapeHtml(word.example)}</p>`).join('')}</section>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(lesson.title)}</title><style>${printStyles()}</style></head><body><header><small>FIELDNOTES · ${withAnswers ? '教师版' : '学生版'}</small><h1>${escapeHtml(lesson.title)}</h1><p>${escapeHtml(lesson.subtitle)}</p><p class="meta">${escapeHtml(lesson.sourceOrg)} · ${formatDate(lesson.sourceDate)} · ${lesson.level}</p></header><section><h2>Reading</h2>${lesson.paragraphs.map((paragraph) => `<p>${paragraph.map(escapeHtml).join(' ')}</p>`).join('')}</section>${blankMap ? '' : `<section><h2>${blank ? 'Blank Concept Map' : 'Concept Map'}</h2><div class="print-map">${map}</div></section>`}${blankMap ? '' : `<section><h2>Practice</h2>${questions}</section>`}${vocabulary}${withAnswers ? '' : ''}<footer>学习版为基于官方原文事实的英文改写。原文：${escapeHtml(lesson.sourceUrl)}</footer></body></html>`;
}

function buildMapSvg(map, blank = false) {
  const width = Math.max(...map.nodes.map((node) => node.x + node.w), 840);
  const height = Math.max(...map.nodes.map((node) => node.y + node.h), 360);
  const edges = map.edges.map(([from, to]) => {
    const start = map.nodes[from];
    const end = map.nodes[to];
    const x1 = start.x + start.w;
    const y1 = start.y + start.h / 2;
    const x2 = end.x;
    const y2 = end.y + end.h / 2;
    const curve = Math.max(18, Math.abs(x2 - x1) * .38);
    return `<path d="M${x1} ${y1} C${x1 + curve} ${y1},${x2 - curve} ${y2},${x2} ${y2}" fill="none" stroke="#9caf98" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#arrow)"/>`;
  }).join('');
  const nodes = map.nodes.map((node, index) => {
    const labelLines = wrapSvgText(node.label, Math.max(12, Math.floor(node.w / 8)));
    const detailLines = blank ? [] : wrapSvgText(node.detail, Math.max(14, Math.floor(node.w / 7)));
    const fontLabel = 13;
    const fontDetail = 11;
    const labelHeight = labelLines.length * 16;
    const detailHeight = detailLines.length * 14;
    const totalHeight = labelHeight + detailHeight + (detailLines.length ? 5 : 0);
    const startY = node.y + (node.h - totalHeight) / 2 + fontLabel;
    const label = labelLines.map((line, i) => `<text x="${node.x + node.w / 2}" y="${startY + i * 16}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fontLabel}" font-weight="700" fill="${index === 0 ? '#946c5f' : '#536d57'}">${escapeHtml(line)}</text>`).join('');
    const detail = detailLines.map((line, i) => `<text x="${node.x + node.w / 2}" y="${startY + labelHeight + 5 + i * 14}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fontDetail}" fill="#748477">${escapeHtml(line)}</text>`).join('');
    const blanks = blank ? [0, 1].map((i) => {
      const y = node.y + node.h * (.63 + i * .17);
      return `<line x1="${node.x + 15}" y1="${y}" x2="${node.x + node.w - 15}" y2="${y}" stroke="#aebbad" stroke-width="1" stroke-dasharray="3 3"/>`;
    }).join('') : '';
    const fill = index === 0 ? '#faf2ee' : '#f7faf4';
    const stroke = index === 0 ? '#c89988' : '#a8baa4';
    return `<g><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>${label}${detail}${blanks}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(blank ? 'Blank Concept Map' : map.kind)}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8z" fill="#9caf98"/></marker></defs>${edges}${nodes}</svg>`;
}

function wrapSvgText(text, maxLength) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && candidate.length > maxLength) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

function printStyles() {
  return `@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:14px/1.7 Arial,sans-serif;color:#25302b}h1{font:28px Georgia,serif;margin:.3em 0}h2{font:19px Georgia,serif;margin:1.8em 0 .6em}.meta,small{color:#64706a}section{border-top:1px solid #d8ddd6;padding-top:8px;margin-top:24px}.q{margin:18px 0}.q ol{padding-left:24px}.lines{height:55px;border-bottom:1px solid #b9c1ba}.answer{background:#eef0e7;padding:8px 12px;margin:-8px 0 16px}.print-map svg{display:block;width:100%;height:auto;max-height:460px}footer{margin-top:30px;font-size:10px;color:#68736b;word-break:break-word}`;
}
