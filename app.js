/* JHP 가계부 UI. 데이터는 localStorage에만 저장되고 서버로 전송되지 않는다. */
(function () {
  'use strict';
  var core = window.JhpLedgerCore;
  var STORAGE_KEY = 'jhp-ledger-v1';

  var state = load();
  var currentTab = 'home';
  var currentMonth = null;
  var txFilter = 'all';
  var importMessage = null;

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        return {
          transactions: parsed.transactions || [],
          rules: parsed.rules || {},
          budget: parsed.budget || 0,
          salary: parsed.salary || 0,
          selfName: parsed.selfName || '',
          excludeIncomeFrom: parsed.excludeIncomeFrom || {}
        };
      }
    } catch (e) { /* 손상된 저장값은 무시 */ }
    return { transactions: [], rules: {}, budget: 0, salary: 0, selfName: '', excludeIncomeFrom: {} };
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function won(n) {
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }

  function analyzed() {
    return core.analyze(state.transactions, { rules: state.rules, selfName: state.selfName, excludeIncomeFrom: state.excludeIncomeFrom });
  }

  function ensureMonth(items) {
    var months = core.availableMonths(items);
    if (!currentMonth || months.indexOf(currentMonth) === -1) {
      var now = new Date();
      var thisMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
      currentMonth = months.indexOf(thisMonth) !== -1 ? thisMonth : (months[months.length - 1] || thisMonth);
    }
    return currentMonth;
  }

  function shiftMonth(month, delta) {
    var y = parseInt(month.slice(0, 4), 10);
    var m = parseInt(month.slice(5, 7), 10) + delta;
    while (m < 1) { y -= 1; m += 12; }
    while (m > 12) { y += 1; m -= 12; }
    return y + '-' + String(m).padStart(2, '0');
  }

  function monthStepperHtml() {
    var label = currentMonth.slice(0, 4) + '년 ' + parseInt(currentMonth.slice(5, 7), 10) + '월';
    return '<div class="month-stepper">' +
      '<button class="step-btn" id="month-prev" aria-label="이전 달">‹</button>' +
      '<div class="month-label">' + esc(label) + '</div>' +
      '<button class="step-btn" id="month-next" aria-label="다음 달">›</button></div>';
  }

  function bindMonthStepper() {
    var prev = document.getElementById('month-prev');
    var next = document.getElementById('month-next');
    if (prev) prev.addEventListener('click', function () { currentMonth = shiftMonth(currentMonth, -1); render(); });
    if (next) next.addEventListener('click', function () { currentMonth = shiftMonth(currentMonth, 1); render(); });
  }

  function categoryOptions(selected) {
    return core.CATEGORIES.map(function (cat) {
      return '<option value="' + esc(cat) + '"' + (cat === selected ? ' selected' : '') + '>' + esc(cat) + '</option>';
    }).join('');
  }

  function bindCategorySelects(selector) {
    document.querySelectorAll(selector).forEach(function (select) {
      select.addEventListener('change', function () {
        state.rules[core.normalizeMerchant(select.dataset.merchant)] = select.value;
        save();
        render();
      });
    });
  }

  // ---------- 홈 ----------
  function renderHome(items) {
    ensureMonth(items);
    if (state.transactions.length === 0) {
      return '<div class="empty"><div class="big">아직 거래가 없습니다</div>' +
        '가져오기 탭에서 계좌·카드 엑셀 파일을 선택하면<br>자동으로 계산해 보여드립니다.</div>';
    }
    var summary = core.summarizeMonth(items, currentMonth, { salary: state.salary });
    var prev = core.summarizeMonth(items, core.prevMonth(currentMonth), { salary: state.salary });
    var diff = summary.expense - prev.expense;
    var diffText = prev.expense === 0
      ? '전월 데이터가 없습니다.'
      : '전월 지출보다 ' + (diff >= 0 ? '+' : '') + won(diff);
    var savings = summary.savingsRate == null ? '-' : Math.round(summary.savingsRate * 100) + '%';

    var salaryHtml = state.salary > 0
      ? '<div class="sub">수입에 설정한 월급 ' + won(state.salary) + ' 포함</div>' : '';
    var budgetHtml = '';
    if (state.budget > 0) {
      var left = state.budget - summary.expense;
      budgetHtml = '<div class="sub">총예산 ' + won(state.budget) + ' · 남은 예산 <b class="' +
        (left >= 0 ? 'pos' : 'neg') + '">' + won(left) + '</b></div>';
    }

    var categoryHtml;
    if (summary.categories.length === 0) {
      categoryHtml = '<div class="sub">이 달 지출이 없습니다.</div>';
    } else {
      categoryHtml = summary.categories.map(function (cat) {
        return '<div class="bar-row"><div class="bar-head"><span>' + esc(cat.name) +
          '</span><span class="amt">' + won(cat.amount) + ' · ' + Math.round(cat.ratio * 100) + '%</span></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + Math.max(2, cat.ratio * 100) + '%"></div></div></div>';
      }).join('');
      var unclassified = summary.categories.filter(function (c) { return c.name === '미분류'; })[0];
      if (unclassified && unclassified.ratio >= 0.3) {
        categoryHtml += '<div class="sub">미분류가 많습니다. 거래 탭에서 가맹점별로 한 번만 정하면 같은 가맹점은 전부 자동 적용됩니다.</div>';
      }
    }

    var fixed = core.fixedCostCandidates(items).slice(0, 6);
    var fixedHtml = fixed.length
      ? '<section class="card"><h2>고정비 후보</h2>' + fixed.map(function (f) {
          return '<div class="fixed-row"><span>' + esc(f.merchant) +
            ' <span class="badge">' + f.monthCount + '개월 반복</span></span><b>' + won(f.average) + '</b></div>';
        }).join('') + '</section>'
      : '';

    return monthStepperHtml() +
      '<section class="card hero">' +
      '<div class="hero-label">지출</div>' +
      '<div class="hero-value">' + won(summary.expense) + '</div>' +
      '<div class="sub">' + esc(diffText) + ' · 취소 차감 순액</div>' +
      '<div class="stat-row">' +
      '<div class="stat"><span>수입</span><b class="pos">' + won(summary.income) + '</b></div>' +
      '<div class="stat"><span>잔액</span><b>' + won(summary.balance) + '</b></div>' +
      '<div class="stat"><span>저축률</span><b>' + savings + '</b></div>' +
      '</div>' + salaryHtml + budgetHtml + '</section>' +
      '<section class="card"><h2>카테고리별 지출</h2>' +
      '<p class="section-note">어디에 썼는지 자동으로 나눈 결과입니다.</p>' +
      categoryHtml + '</section>' +
      fixedHtml +
      '<details class="card budget-card"><summary>월급·예산 설정</summary>' +
      '<label class="field-label" for="salary-input">월급 (한 번 입력하면 매달 수입에 자동 반영)</label>' +
      '<input type="number" id="salary-input" inputmode="numeric" placeholder="예: 2500000" value="' + (state.salary || '') + '">' +
      '<label class="field-label" for="self-name-input">본인 이름 (본인 이름으로 들어온 입금은 수입에서 자동으로 빠집니다)</label>' +
      '<input type="text" id="self-name-input" autocomplete="name" placeholder="예: 홍길동" value="' + esc(state.selfName || '') + '">' +
      '<label class="field-label" for="budget-input">월 총예산</label>' +
      '<input type="number" id="budget-input" inputmode="numeric" placeholder="예: 1500000" value="' + (state.budget || '') + '">' +
      '<button class="btn secondary" id="settings-save">저장</button></details>';
  }

  function bindHome() {
    bindMonthStepper();
    var btn = document.getElementById('settings-save');
    if (btn) {
      btn.addEventListener('click', function () {
        var budget = parseInt(document.getElementById('budget-input').value, 10);
        var salary = parseInt(document.getElementById('salary-input').value, 10);
        state.budget = isNaN(budget) || budget < 0 ? 0 : budget;
        state.salary = isNaN(salary) || salary < 0 ? 0 : salary;
        state.selfName = document.getElementById('self-name-input').value.trim();
        save();
        render();
      });
    }
  }

  // ---------- 거래 ----------
  var FILTERS = [
    ['all', '전체'],
    ['unclassified', '미분류'],
    ['income', '수입'],
    ['expense', '지출'],
    ['cancel', '취소·제외']
  ];

  function matchesFilter(item) {
    if (txFilter === 'all') return true;
    if (txFilter === 'unclassified') {
      return item.type === 'expense' && !item.excluded && item.remaining > 0 && item.category === '미분류';
    }
    if (txFilter === 'income') return item.type === 'income';
    if (txFilter === 'expense') return item.type === 'expense' && !item.excluded;
    if (txFilter === 'cancel') return item.type === 'cancel' || !!item.excluded;
    return true;
  }

  function unclassifiedGroups(items) {
    var groups = {};
    items.forEach(function (item) {
      if (item.month !== currentMonth || item.type !== 'expense' || item.excluded) return;
      if (item.remaining <= 0 || item.category !== '미분류') return;
      var key = core.normalizeMerchant(item.merchant);
      if (!groups[key]) groups[key] = { merchant: item.merchant, count: 0, amount: 0 };
      groups[key].count++;
      groups[key].amount += item.remaining;
    });
    return Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) { return b.amount - a.amount; });
  }

  function renderTransactions(items) {
    ensureMonth(items);
    var chips = '<div class="chip-row">' + FILTERS.map(function (f) {
      return '<button class="chip' + (txFilter === f[0] ? ' active' : '') + '" data-filter="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>';

    var groups = unclassifiedGroups(items);
    var groupHtml = '';
    if (groups.length > 0) {
      groupHtml = '<section class="card"><h2>미분류 가맹점 ' + groups.length + '곳</h2>' +
        '<p class="section-note">가맹점마다 한 번만 정하면 같은 가맹점 거래 전부에 자동 적용됩니다. 거래를 하나하나 분류할 필요는 없습니다.</p>' +
        groups.map(function (g) {
          return '<div class="group-row"><div class="group-main">' +
            '<div class="tx-merchant">' + esc(g.merchant) + '</div>' +
            '<div class="tx-meta">' + g.count + '건 · ' + won(g.amount) + '</div></div>' +
            '<select class="cat-select group-cat" data-merchant="' + esc(g.merchant) + '" aria-label="카테고리 선택">' +
            categoryOptions('미분류') + '</select></div>';
        }).join('') + '</section>';
    }

    var monthItems = items
      .filter(function (i) { return i.month === currentMonth && matchesFilter(i); })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });

    var listHtml;
    if (monthItems.length === 0) {
      listHtml = '<div class="empty">해당 거래가 없습니다.</div>';
    } else {
      listHtml = '<section class="card"><h2>거래 ' + monthItems.length + '건</h2>' + monthItems.map(function (item) {
        var badges = '';
        if (item.excluded) badges += '<span class="badge">' + esc(item.excluded) + ' 제외</span>';
        if (item.type === 'expense' && item.cancelledAmount > 0 && item.remaining === 0) badges += '<span class="badge">취소됨</span>';
        if (item.type === 'expense' && item.cancelledAmount > 0 && item.remaining > 0) {
          badges += '<span class="badge">부분취소 -' + won(item.cancelledAmount) + '</span>';
        }
        if (item.type === 'cancel' && item.unmatched > 0) badges += '<span class="badge warn">미매칭 취소 ' + won(item.unmatched) + '</span>';
        if (item.type === 'cancel' && item.allocations.length > 0) {
          badges += '<span class="badge">' + esc(item.allocations[0].month) + ' 지출에서 차감</span>';
        }

        var amountText, amountClass = '';
        if (item.type === 'income') { amountText = '+' + won(item.amount); amountClass = 'income'; }
        else if (item.type === 'cancel') { amountText = '취소 ' + won(item.amount); amountClass = 'cancel'; }
        else { amountText = '-' + won(item.remaining); }

        var toggleHtml = '';
        if (item.type === 'income' && (!item.excluded || item.excludedByUser)) {
          toggleHtml = '<button class="toggle-btn' + (item.excludedByUser ? ' on' : '') +
            '" data-merchant="' + esc(item.merchant) + '">' +
            (item.excludedByUser ? '본인 이체 제외 해제' : '본인 이체로 제외') + '</button>';
        }

        return '<div class="tx-row"><div class="tx-main">' +
          '<div class="tx-merchant">' + esc(item.merchant) + badges + '</div>' +
          '<div class="tx-meta">' + esc(item.date) + ' · ' + (item.source === 'card' ? '카드' : '계좌') +
          (item.type !== 'income' ? ' · ' + esc(item.category) : '') + '</div>' +
          toggleHtml + '</div>' +
          '<div class="tx-amount ' + amountClass + '">' + amountText + '</div></div>';
      }).join('') + '</section>';
    }

    return monthStepperHtml() + chips + groupHtml + listHtml;
  }

  function bindTransactions() {
    bindMonthStepper();
    document.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        txFilter = chip.dataset.filter;
        render();
      });
    });
    bindCategorySelects('.group-cat');
    document.querySelectorAll('.toggle-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = core.normalizeMerchant(btn.dataset.merchant);
        if (state.excludeIncomeFrom[key]) delete state.excludeIncomeFrom[key];
        else state.excludeIncomeFrom[key] = true;
        save();
        render();
      });
    });
  }

  // ---------- 가져오기 ----------
  function renderImport() {
    var messageHtml = '';
    if (importMessage) {
      messageHtml = '<div class="notice ' + (importMessage.ok ? 'ok' : '') + '">' + importMessage.html + '</div>';
    }
    return messageHtml +
      '<section class="card"><h2>엑셀 파일 가져오기</h2>' +
      '<p class="section-note">계좌·카드 파일을 여러 개 한 번에 선택할 수 있습니다. ' +
      'CSV/XLSX/XLS를 지원하고, 파일은 이 기기 안에서만 처리됩니다.</p>' +
      '<label class="field-label" for="source-select">파일 종류</label>' +
      '<select class="field" id="source-select">' +
      '<option value="auto">자동 판별</option><option value="bank">계좌 파일</option><option value="card">카드 파일</option></select>' +
      '<input type="file" id="file-input" accept=".csv,.xlsx,.xls" multiple style="display:none">' +
      '<button class="btn" id="file-button">파일 선택</button>' +
      '<div class="sub">현재 저장된 거래 ' + state.transactions.length + '건</div></section>' +
      '<section class="card"><h2>파일 받는 방법</h2><div class="sub guide">' +
      '계좌: 주거래 은행 PC 인터넷뱅킹 → 조회 → 거래내역조회 → 엑셀 저장<br>' +
      '카드: 카드사 홈페이지 → 이용내역 → 엑셀 저장<br>' +
      '월급 계좌가 따로 있으면 그 파일을 같이 넣어도 되고, 귀찮으면 홈에서 월급만 설정하면 됩니다.<br>' +
      '모바일 앱은 PDF만 주는 경우가 많아 PC를 권장합니다.<br>' +
      'PDF 증명서가 아니라 엑셀/CSV 파일이어야 합니다.</div></section>' +
      '<button class="text-btn danger" id="reset-button">전체 초기화</button>';
  }

  function countBySourceAndType(transactions) {
    var counts = { bank: { income: 0, expense: 0, cancel: 0 }, card: { income: 0, expense: 0, cancel: 0 } };
    transactions.forEach(function (tx) {
      if (counts[tx.source] && counts[tx.source][tx.type] != null) counts[tx.source][tx.type]++;
    });
    return counts;
  }

  function applyImport(incoming, label, headerLines) {
    var before = state.transactions;
    var result = core.mergeTransactions(before, incoming);
    state.transactions = result.merged;
    save();
    var counts = countBySourceAndType(incoming);
    var lines = [];
    if (counts.bank.income + counts.bank.expense + counts.bank.cancel > 0) {
      lines.push('계좌 파일: 수입 ' + counts.bank.income + '건 · 지출 ' + counts.bank.expense + '건' +
        (counts.bank.cancel ? ' · 취소 ' + counts.bank.cancel + '건' : ''));
    }
    if (counts.card.income + counts.card.expense + counts.card.cancel > 0) {
      lines.push('카드 파일: 지출 ' + counts.card.expense + '건 · 취소 ' + counts.card.cancel + '건' +
        (counts.card.income ? ' · 수입 ' + counts.card.income + '건' : ''));
    }
    var html = esc(label) + ': ' + result.addedCount + '건 추가, 중복 ' + result.duplicateCount + '건 제외' +
      (result.updatedCount ? ', 기존 거래 ' + result.updatedCount + '건 정보 교체' : '') + '.';
    if (lines.length) html += '<br>' + lines.map(esc).join('<br>');
    // 인식한 열 이름만 보여줘 헤더가 맞게 잡혔는지 확인할 수 있게 한다. (거래 내용·금액은 표시 안 함)
    (headerLines || []).forEach(function (line) { html += '<br>' + esc(line); });

    var incomingIds = {};
    incoming.forEach(function (tx) { incomingIds[tx.id] = true; });
    var incomeItems = analyzed().filter(function (i) { return i.type === 'income' && incomingIds[i.id]; });
    if (incomeItems.length > 0) {
      var reflected = incomeItems.filter(function (i) { return !i.excluded; }).length;
      var excludedReasons = {};
      incomeItems.forEach(function (i) {
        if (i.excluded) excludedReasons[i.excluded] = (excludedReasons[i.excluded] || 0) + 1;
      });
      var excludedTotal = incomeItems.length - reflected;
      html += '<br>수입 ' + reflected + '건 반영';
      if (excludedTotal > 0) {
        html += ', ' + excludedTotal + '건 제외(' +
          Object.keys(excludedReasons).map(function (r) { return r + ' ' + excludedReasons[r] + '건'; }).join(', ') + ')';
      }
      html += '.';
    }
    core.monthlyChangeNotices(before, state.transactions, { rules: state.rules }).forEach(function (notice) {
      html += '<br>' + esc(notice.message);
    });
    var unmatched = analyzed().filter(function (i) { return i.type === 'cancel' && i.unmatched > 0; });
    if (unmatched.length > 0) {
      html += '<br>미매칭 취소 ' + unmatched.length + '건이 있습니다. 거래 탭에서 확인해주세요.';
    }
    importMessage = { ok: true, html: html };
    currentMonth = null;
  }

  function readFileAsRows(file) {
    return file.arrayBuffer().then(function (buffer) {
      var name = file.name.toLowerCase();
      if (name.endsWith('.csv')) {
        return core.parseCSV(core.decodeTextBuffer(buffer));
      }
      if (typeof XLSX === 'undefined') {
        throw new Error('엑셀 라이브러리를 불러오지 못했습니다. 인터넷 연결 후 다시 시도해주세요.');
      }
      var workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      var sheet = workbook.Sheets[workbook.SheetNames[0]];
      return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
    });
  }

  function bindImport() {
    var fileInput = document.getElementById('file-input');
    document.getElementById('file-button').addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      var files = Array.from(fileInput.files || []);
      if (files.length === 0) return;
      var sourceHint = document.getElementById('source-select').value;
      var allIncoming = [];
      var headerLines = [];
      var errors = [];
      var chain = Promise.resolve();
      files.forEach(function (file, index) {
        chain = chain.then(function () {
          return readFileAsRows(file).then(function (rows) {
            var result = core.rowsToTransactions(rows, { sourceHint: sourceHint });
            if (result.error) errors.push((index + 1) + '번째 파일: ' + result.error);
            else {
              allIncoming = allIncoming.concat(result.transactions);
              if (result.headers && result.headers.length) {
                headerLines.push((result.source === 'card' ? '카드' : '계좌') +
                  ' 파일 인식한 열: ' + result.headers.join(', '));
              }
            }
          }).catch(function (err) {
            errors.push((index + 1) + '번째 파일: ' + err.message);
          });
        });
      });
      chain.then(function () {
        if (allIncoming.length > 0) {
          applyImport(allIncoming, files.length + '개 파일', headerLines);
          if (errors.length > 0) {
            importMessage.html += '<br>' + errors.map(esc).join('<br>');
            importMessage.ok = false;
          }
        } else {
          importMessage = { ok: false, html: errors.map(esc).join('<br>') || '가져올 거래가 없습니다.' };
        }
        render();
      });
    });

    document.getElementById('reset-button').addEventListener('click', function () {
      if (!confirm('모든 거래와 규칙을 삭제할까요?')) return;
      state = { transactions: [], rules: {}, budget: 0, salary: 0, selfName: '', excludeIncomeFrom: {} };
      save();
      currentMonth = null;
      importMessage = { ok: true, html: '초기화했습니다.' };
      render();
    });
  }

  // ---------- 렌더링 ----------
  function render() {
    var items = analyzed();
    var view = document.getElementById('view');
    if (currentTab === 'home') { view.innerHTML = renderHome(items); bindHome(); }
    else if (currentTab === 'transactions') { view.innerHTML = renderTransactions(items); bindTransactions(); }
    else { view.innerHTML = renderImport(); bindImport(); }
    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.tab === currentTab);
    });
  }

  document.querySelectorAll('.nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      currentTab = btn.dataset.tab;
      render();
    });
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js?v=5').catch(function () { /* 오프라인 캐시는 선택 기능 */ });
  }

  render();
})();
