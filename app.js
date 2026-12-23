/* JHP 가계부 UI. 데이터는 localStorage에만 저장되고 서버로 전송되지 않는다. */
(function () {
  'use strict';
  var core = window.JhpLedgerCore;
  var STORAGE_KEY = 'jhp-ledger-v1';

  var state = load();
  var currentTab = 'home';
  var currentMonth = null;
  var txFilter = 'all';
  var txSearch = '';
  var importMessage = null;

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        return {
          transactions: parsed.transactions || [],
          rules: parsed.rules || {},
          keywordRules: parsed.keywordRules || {},
          dismissedKeywords: parsed.dismissedKeywords || [],
          budget: parsed.budget || 0,
          salary: parsed.salary || 0,
          selfName: parsed.selfName || '',
          excludeIncomeFrom: parsed.excludeIncomeFrom || {}
        };
      }
    } catch (e) { /* 손상된 저장값은 무시 */ }
    return { transactions: [], rules: {}, keywordRules: {}, dismissedKeywords: [], budget: 0, salary: 0, selfName: '', excludeIncomeFrom: {} };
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
    return core.analyze(state.transactions, { rules: state.rules, keywordRules: state.keywordRules, selfName: state.selfName, excludeIncomeFrom: state.excludeIncomeFrom });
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

  function categoryColor(name) {
    return (core.CATEGORY_COLORS && core.CATEGORY_COLORS[name]) || '#9e9e9e';
  }

  function dotHtml(name) {
    return '<span class="cat-dot" style="background:' + categoryColor(name) + '"></span>';
  }

  // 증감 표시: 지출이 늘면 빨강, 줄면 초록. ratio가 null이면 금액만.
  function diffHtml(diff, ratio) {
    if (diff === 0) return '<span class="diff flat">변동 없음</span>';
    var cls = diff > 0 ? 'up' : 'down';
    var arrow = diff > 0 ? '▲' : '▼';
    var text = arrow + ' ' + won(Math.abs(diff));
    if (ratio != null) text += ' (' + (diff > 0 ? '+' : '-') + Math.abs(Math.round(ratio * 100)) + '%)';
    return '<span class="diff ' + cls + '">' + text + '</span>';
  }

  function todayStr() {
    var now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') +
      '-' + String(now.getDate()).padStart(2, '0');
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
    var cmp = core.compareMonths(items, currentMonth, { salary: state.salary });
    var summary = cmp.current;
    var savings = summary.savingsRate == null ? '-' : Math.round(summary.savingsRate * 100) + '%';
    var daily = core.dailyAverageExpense(summary.expense, currentMonth, todayStr());

    var diffLine = cmp.previous.expense === 0 && cmp.expenseDiffRatio == null
      ? '<div class="sub">전월 데이터가 없습니다 · 취소 차감 순액</div>'
      : '<div class="sub">전월보다 ' + diffHtml(cmp.expenseDiff, cmp.expenseDiffRatio) +
        ' · 취소 차감 순액</div>';

    var salaryHtml = state.salary > 0
      ? '<div class="sub">수입에 설정한 월급 ' + won(state.salary) + ' 포함</div>' : '';

    var budgetHtml = '';
    var progress = core.budgetProgress(summary.expense, state.budget);
    if (progress) {
      var pct = Math.round(progress.ratio * 100);
      budgetHtml =
        '<div class="budget-block">' +
        '<div class="budget-head"><span>예산 ' + won(progress.budget) + '</span>' +
        '<span class="' + (progress.over ? 'neg' : 'pos') + '">' +
        (progress.over ? won(-progress.remaining) + ' 초과' : '남은 예산 ' + won(progress.remaining)) +
        ' · ' + pct + '% 사용</span></div>' +
        '<div class="bar-track budget-track"><div class="bar-fill' + (progress.over ? ' over' : '') +
        '" style="width:' + Math.min(100, Math.max(2, progress.ratio * 100)) + '%"></div></div></div>';
    }

    var heroHtml =
      '<section class="card hero">' +
      '<div class="hero-label">이번 달 지출 · ' + summary.expenseCount + '건</div>' +
      '<div class="hero-value">' + won(summary.expense) + '</div>' +
      diffLine +
      '<div class="stat-row">' +
      '<div class="stat"><span>수입</span><b class="pos">' + won(summary.income) + '</b></div>' +
      '<div class="stat"><span>잔액</span><b>' + won(summary.balance) + '</b></div>' +
      '<div class="stat"><span>저축률</span><b>' + savings + '</b></div>' +
      '</div>' +
      '<div class="sub">하루 평균 ' + won(daily.average) + ' 썼습니다' +
      (daily.days > 0 && daily.days < daily.totalDays ? ' (' + daily.days + '일 기준)' : '') + '</div>' +
      salaryHtml + budgetHtml + '</section>';

    // 카테고리 분석: 색상 도트·비율 바·횟수·전월 대비
    var activeCats = cmp.categories.filter(function (c) { return c.amount > 0; });
    var categoryHtml;
    if (activeCats.length === 0) {
      categoryHtml = '<div class="sub">이 달 지출이 없습니다.</div>';
    } else {
      categoryHtml = activeCats.map(function (cat) {
        return '<div class="bar-row"><div class="bar-head">' +
          '<span class="cat-name">' + dotHtml(cat.name) + esc(cat.name) +
          ' <span class="cat-count">' + cat.count + '건</span></span>' +
          '<span class="amt">' + won(cat.amount) + ' · ' + Math.round(cat.ratio * 100) + '%</span></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' +
          Math.max(2, cat.ratio * 100) + '%;background:' + categoryColor(cat.name) + '"></div></div>' +
          '<div class="cat-diff">전월 대비 ' + (cat.prevAmount > 0
            ? diffHtml(cat.diff, cat.diffRatio) : '<span class="diff flat">새로 생긴 지출</span>') +
          '</div></div>';
      }).join('');
      var unclassified = activeCats.filter(function (c) { return c.name === '미분류'; })[0];
      if (unclassified && unclassified.ratio >= 0.3) {
        categoryHtml += '<div class="sub">미분류가 많습니다. 거래 탭에서 가맹점별로 한 번만 정하면 같은 가맹점은 전부 자동 적용됩니다.</div>';
      }
    }
    var categoryCard =
      '<section class="card"><h2>카테고리별 지출</h2>' +
      '<p class="section-note">어디에 썼는지 자동으로 나눈 결과입니다.</p>' +
      categoryHtml + '</section>';

    // 고정비·구독
    var fixed = core.fixedCostSummary(items);
    var fixedHtml;
    if (fixed.count === 0) {
      fixedHtml = '<section class="card"><h2>고정비·구독</h2>' +
        '<div class="sub">아직 감지된 고정비가 없습니다. 두 달 이상 같은 금액이 반복되면 자동으로 모아 보여드립니다.</div></section>';
    } else {
      fixedHtml = '<section class="card"><h2>고정비·구독</h2>' +
        '<p class="section-note">매달 반복되는 지출 ' + fixed.count + '곳 · 월 평균 합계 <b>' +
        won(fixed.totalMonthly) + '</b></p>' +
        fixed.candidates.slice(0, 8).map(function (f) {
          return '<div class="fixed-row"><span class="fixed-name">' + esc(f.merchant) +
            ' <span class="badge">' + f.monthCount + '개월 반복</span></span><b>' + won(f.average) + '</b></div>';
        }).join('') + '</section>';
    }

    // 월별 추이: 최근 6개월 수입·지출 바, 탭하면 해당 월로 이동
    var trend = core.monthlyTrend(items, currentMonth, 6, { salary: state.salary });
    var maxValue = trend.reduce(function (m, t) {
      return Math.max(m, t.income, t.expense);
    }, 0);
    var trendHtml =
      '<section class="card"><h2>월별 추이</h2>' +
      '<p class="section-note"><span class="legend-dot income"></span>수입 ' +
      '<span class="legend-dot expense"></span>지출 · 막대를 누르면 그 달로 이동합니다.</p>' +
      '<div class="trend">' + trend.map(function (t) {
        var incomeH = maxValue > 0 ? Math.max(2, t.income / maxValue * 100) : 2;
        var expenseH = maxValue > 0 ? Math.max(2, t.expense / maxValue * 100) : 2;
        var label = parseInt(t.month.slice(5, 7), 10) + '월';
        return '<button type="button" class="trend-col' + (t.month === currentMonth ? ' active' : '') +
          '" data-month="' + t.month + '" aria-label="' + t.month + '로 이동">' +
          '<span class="trend-bars">' +
          '<span class="trend-bar income" style="height:' + incomeH + '%"></span>' +
          '<span class="trend-bar expense" style="height:' + expenseH + '%"></span></span>' +
          '<span class="trend-label">' + label + '</span>' +
          '<span class="trend-value">' + won(t.expense) + '</span></button>';
      }).join('') + '</div></section>';

    return monthStepperHtml() + heroHtml + categoryCard + fixedHtml + trendHtml;
  }

  function bindHome() {
    bindMonthStepper();
    document.querySelectorAll('.trend-col').forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentMonth = btn.dataset.month;
        render();
      });
    });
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

  function dateGroupLabel(dateStr) {
    var parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    var weekdays = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    var day = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2])).getUTCDay();
    return parseInt(parts[1], 10) + '월 ' + parseInt(parts[2], 10) + '일 ' + weekdays[day];
  }

  function txRowHtml(item) {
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

    return '<div class="tx-row">' + dotHtml(item.category) + '<div class="tx-main">' +
      '<div class="tx-merchant">' + esc(item.merchant) + badges + '</div>' +
      '<div class="tx-meta">' + (item.source === 'card' ? '카드' : '계좌') +
      (item.type !== 'income' ? ' · ' + esc(item.category) : ' · 수입') + '</div>' +
      toggleHtml + '</div>' +
      '<div class="tx-amount ' + amountClass + '">' + amountText + '</div></div>';
  }

  // 미분류 그룹 + 거래 목록 (검색 입력 시 이 부분만 다시 그려 포커스를 유지한다)
  function txListHtml(items) {
    var groups = (txFilter === 'all' || txFilter === 'unclassified') ? unclassifiedGroups(items) : [];
    var groupHtml = '';
    if (groups.length > 0) {
      groupHtml = '<section class="card"><h2>미분류 가맹점 ' + groups.length + '곳</h2>' +
        '<p class="section-note">가맹점마다 한 번만 정하면 같은 가맹점 거래 전부에 자동 적용됩니다. 거래를 하나하나 분류할 필요는 없습니다.</p>' +
        groups.map(function (g) {
          return '<div class="group-row">' + dotHtml('미분류') + '<div class="group-main">' +
            '<div class="tx-merchant">' + esc(g.merchant) + '</div>' +
            '<div class="tx-meta">' + g.count + '건 · ' + won(g.amount) + '</div></div>' +
            '<select class="cat-select group-cat" data-merchant="' + esc(g.merchant) + '" aria-label="카테고리 선택">' +
            categoryOptions('미분류') + '</select></div>';
        }).join('') + '</section>';
    }

    var monthItems = items
      .filter(function (i) {
        return i.month === currentMonth && matchesFilter(i) &&
          core.matchesMerchantSearch(i.merchant, txSearch);
      })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });

    if (monthItems.length === 0) {
      return groupHtml + '<div class="empty">' +
        (txSearch ? '검색 결과가 없습니다.' : '해당 거래가 없습니다.') + '</div>';
    }

    var html = '<section class="card"><h2>거래 ' + monthItems.length + '건</h2>';
    var lastDate = null;
    monthItems.forEach(function (item) {
      if (item.date !== lastDate) {
        lastDate = item.date;
        html += '<div class="date-header">' + esc(dateGroupLabel(item.date)) + '</div>';
      }
      html += txRowHtml(item);
    });
    return groupHtml + html + '</section>';
  }

  function bindTxList(items) {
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

  // 자주 보이는 미분류 키워드를 알림 카드로 하나씩 묻는다.
  function keywordQuestionHtml(items) {
    var candidates = core.keywordCandidates(items, {
      dismissed: state.dismissedKeywords,
      keywordRules: state.keywordRules,
      limit: 1
    });
    if (candidates.length === 0) return '';
    var c = candidates[0];
    var chips = core.CATEGORIES
      .filter(function (cat) { return cat !== '미분류'; })
      .map(function (cat) {
        return '<button type="button" class="kw-chip" data-keyword="' + esc(c.keyword) +
          '" data-category="' + esc(cat) + '">' + dotHtml(cat) + esc(cat) + '</button>';
      }).join('');
    return '<section class="card keyword-card" role="alert">' +
      '<div class="kw-question">‘' + esc(c.keyword) + '’ 키워드가 자주 보여요 (' + c.count + '건). ' +
      '어떤 카테고리로 자동 분류할까요?</div>' +
      '<div class="kw-chips">' + chips + '</div>' +
      '<button type="button" class="text-btn kw-dismiss" data-keyword="' + esc(c.keyword) + '">건너뛰기</button>' +
      '</section>';
  }

  function bindKeywordQuestion() {
    document.querySelectorAll('.kw-chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.keywordRules[btn.dataset.keyword] = btn.dataset.category;
        save();
        render();
      });
    });
    document.querySelectorAll('.kw-dismiss').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.dismissedKeywords.indexOf(btn.dataset.keyword) === -1) {
          state.dismissedKeywords.push(btn.dataset.keyword);
        }
        save();
        render();
      });
    });
  }

  function renderTransactions(items) {
    ensureMonth(items);
    var chips = '<div class="chip-row">' + FILTERS.map(function (f) {
      return '<button class="chip' + (txFilter === f[0] ? ' active' : '') + '" data-filter="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    var searchHtml =
      '<div class="search-row"><input type="search" id="tx-search" class="search-input" ' +
      'placeholder="가맹점 검색" value="' + esc(txSearch) + '" aria-label="가맹점 검색">' +
      '<button type="button" class="search-clear' + (txSearch ? '' : ' hidden') +
      '" id="tx-search-clear" aria-label="검색 지우기">✕</button>' +
      '</div>';
    return monthStepperHtml() + keywordQuestionHtml(items) + searchHtml + chips +
      '<div id="tx-list">' + txListHtml(items) + '</div>';
  }

  function bindTransactions(items) {
    bindMonthStepper();
    bindKeywordQuestion();
    document.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        txFilter = chip.dataset.filter;
        render();
      });
    });
    var searchInput = document.getElementById('tx-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        txSearch = searchInput.value;
        var list = document.getElementById('tx-list');
        if (list) { list.innerHTML = txListHtml(items); bindTxList(items); }
        var clearBtn = document.getElementById('tx-search-clear');
        if (clearBtn) clearBtn.classList.toggle('hidden', !txSearch);
      });
    }
    var clearButton = document.getElementById('tx-search-clear');
    if (clearButton) {
      clearButton.addEventListener('click', function () {
        txSearch = '';
        render();
      });
    }
    bindTxList(items);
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
      '월급 계좌가 따로 있으면 그 파일을 같이 넣어도 되고, 귀찮으면 헤더의 월급·예산에서 월급만 설정하면 됩니다.<br>' +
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
    core.monthlyChangeNotices(before, state.transactions, { rules: state.rules, keywordRules: state.keywordRules }).forEach(function (notice) {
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
      state = { transactions: [], rules: {}, keywordRules: {}, dismissedKeywords: [], budget: 0, salary: 0, selfName: '', excludeIncomeFrom: {} };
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
    else if (currentTab === 'transactions') { view.innerHTML = renderTransactions(items); bindTransactions(items); }
    else { view.innerHTML = renderImport(); bindImport(); }
    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.tab === currentTab);
    });
  }

  var settingsPanel = document.getElementById('settings-panel');
  var settingsToggle = document.getElementById('settings-toggle');
  function closeSettings() {
    settingsPanel.hidden = true;
    settingsToggle.setAttribute('aria-expanded', 'false');
  }
  settingsToggle.addEventListener('click', function () {
    if (settingsPanel.hidden) {
      document.getElementById('salary-input').value = state.salary || '';
      document.getElementById('self-name-input').value = state.selfName || '';
      document.getElementById('budget-input').value = state.budget || '';
      settingsPanel.hidden = false;
      settingsToggle.setAttribute('aria-expanded', 'true');
    } else {
      closeSettings();
    }
  });
  document.getElementById('settings-close').addEventListener('click', closeSettings);
  document.getElementById('settings-save').addEventListener('click', function () {
    var budget = parseInt(document.getElementById('budget-input').value, 10);
    var salary = parseInt(document.getElementById('salary-input').value, 10);
    state.budget = isNaN(budget) || budget < 0 ? 0 : budget;
    state.salary = isNaN(salary) || salary < 0 ? 0 : salary;
    state.selfName = document.getElementById('self-name-input').value.trim();
    save();
    closeSettings();
    render();
  });

  document.querySelectorAll('.nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      currentTab = btn.dataset.tab;
      render();
    });
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js?v=12').catch(function () { /* 오프라인 캐시는 선택 기능 */ });
  }

  render();
})();
