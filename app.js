/* JHP 가계부 UI. 데이터는 localStorage에만 저장되고 서버로 전송되지 않는다. */
(function () {
  'use strict';
  var core = window.JhpLedgerCore;
  var STORAGE_KEY = 'jhp-ledger-v1';

  var state = load();
  var currentTab = 'home';
  var currentMonth = null;
  var importMessage = null;

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        return {
          transactions: parsed.transactions || [],
          rules: parsed.rules || {},
          budget: parsed.budget || 0
        };
      }
    } catch (e) { /* 손상된 저장값은 무시 */ }
    return { transactions: [], rules: {}, budget: 0 };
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
    return core.analyze(state.transactions, { rules: state.rules });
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

  function monthPickerHtml() {
    return '<div class="month-row"><input type="month" id="month-input" value="' + esc(currentMonth) + '"></div>';
  }

  function bindMonthPicker() {
    var input = document.getElementById('month-input');
    if (input) {
      input.addEventListener('change', function () {
        if (input.value) { currentMonth = input.value; render(); }
      });
    }
  }

  // ---------- 홈 ----------
  function renderHome(items) {
    ensureMonth(items);
    if (state.transactions.length === 0) {
      return '<div class="empty"><div class="big">아직 거래가 없습니다</div>' +
        '가져오기 탭에서 KB 계좌·카드 엑셀 파일을 선택하거나,<br>샘플 데이터로 먼저 둘러보세요.</div>';
    }
    var summary = core.summarizeMonth(items, currentMonth);
    var prev = core.summarizeMonth(items, core.prevMonth(currentMonth));
    var diff = summary.expense - prev.expense;
    var diffText = prev.expense === 0
      ? '전월 데이터가 없습니다.'
      : '전월 지출 ' + won(prev.expense) + ' 대비 ' + (diff >= 0 ? '+' : '') + won(diff);
    var savings = summary.savingsRate == null ? '-' : Math.round(summary.savingsRate * 100) + '%';
    var budgetHtml = '';
    if (state.budget > 0) {
      var left = state.budget - summary.expense;
      budgetHtml = '<div class="sub">총예산 ' + won(state.budget) + ' · 남은 예산 <b style="color:' +
        (left >= 0 ? 'var(--green)' : 'var(--red)') + '">' + won(left) + '</b></div>';
    }
    var fixed = core.fixedCostCandidates(items).slice(0, 6);
    var fixedHtml = fixed.length
      ? '<div class="card"><h2>고정비 후보</h2>' + fixed.map(function (f) {
          return '<div class="fixed-row"><span>' + esc(f.merchant) +
            ' <span class="badge">' + f.monthCount + '개월 반복</span></span><b>' + won(f.average) + '</b></div>';
        }).join('') + '</div>'
      : '';

    return monthPickerHtml() +
      '<div class="card"><div class="summary-grid">' +
      '<div class="summary-item"><div class="label">수입</div><div class="value income">' + won(summary.income) + '</div></div>' +
      '<div class="summary-item"><div class="label">지출 (취소 차감 순액)</div><div class="value expense">' + won(summary.expense) + '</div></div>' +
      '<div class="summary-item"><div class="label">잔액</div><div class="value">' + won(summary.balance) + '</div></div>' +
      '<div class="summary-item"><div class="label">저축률</div><div class="value">' + savings + '</div></div>' +
      '</div><div class="sub">' + esc(diffText) + '</div>' + budgetHtml + '</div>' +
      '<div class="card"><h2>월 총예산</h2>' +
      '<input type="number" id="budget-input" inputmode="numeric" placeholder="예: 1500000" value="' + (state.budget || '') + '">' +
      '<button class="btn secondary" id="budget-save">예산 저장</button></div>' +
      fixedHtml;
  }

  function bindHome() {
    bindMonthPicker();
    var btn = document.getElementById('budget-save');
    if (btn) {
      btn.addEventListener('click', function () {
        var value = parseInt(document.getElementById('budget-input').value, 10);
        state.budget = isNaN(value) || value < 0 ? 0 : value;
        save();
        render();
      });
    }
  }

  // ---------- 분류 ----------
  function renderCategories(items) {
    ensureMonth(items);
    var summary = core.summarizeMonth(items, currentMonth);
    if (summary.categories.length === 0) {
      return monthPickerHtml() + '<div class="empty">이 달 지출이 없습니다.</div>';
    }
    var bars = summary.categories.map(function (cat) {
      return '<div class="bar-row"><div class="bar-head"><span>' + esc(cat.name) +
        '</span><span class="amt">' + won(cat.amount) + ' · ' + Math.round(cat.ratio * 100) + '%</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + Math.max(2, cat.ratio * 100) + '%"></div></div></div>';
    }).join('');
    return monthPickerHtml() + '<div class="card"><h2>' + esc(currentMonth) + ' 카테고리별 지출</h2>' + bars + '</div>';
  }

  // ---------- 거래 ----------
  function renderTransactions(items) {
    ensureMonth(items);
    var monthItems = items
      .filter(function (i) { return i.month === currentMonth; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    if (monthItems.length === 0) {
      return monthPickerHtml() + '<div class="empty">이 달 거래가 없습니다.</div>';
    }
    var rows = monthItems.map(function (item) {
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

      var categoryControl = '';
      if (item.type === 'expense' && !item.excluded) {
        var options = core.CATEGORIES.map(function (cat) {
          return '<option value="' + esc(cat) + '"' + (cat === item.category ? ' selected' : '') + '>' + esc(cat) + '</option>';
        }).join('');
        categoryControl = '<select class="cat-select" data-merchant="' + esc(item.merchant) + '" aria-label="카테고리 변경">' + options + '</select>';
      }

      return '<div class="tx-row"><div class="tx-main">' +
        '<div class="tx-merchant">' + esc(item.merchant) + badges + '</div>' +
        '<div class="tx-meta">' + esc(item.date) + ' · ' + (item.source === 'card' ? '카드' : '계좌') +
        (item.type !== 'income' ? ' · ' + esc(item.category) : '') + '</div></div>' +
        categoryControl +
        '<div class="tx-amount ' + amountClass + '">' + amountText + '</div></div>';
    }).join('');

    return monthPickerHtml() +
      '<div class="card"><h2>' + esc(currentMonth) + ' 거래 ' + monthItems.length + '건</h2>' + rows +
      '<div class="sub">카테고리를 바꾸면 같은 가맹점은 다음부터 자동으로 그 카테고리로 분류됩니다.</div></div>';
  }

  function bindTransactions() {
    bindMonthPicker();
    document.querySelectorAll('.cat-select').forEach(function (select) {
      select.addEventListener('change', function () {
        state.rules[core.normalizeMerchant(select.dataset.merchant)] = select.value;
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
      '<div class="card"><h2>엑셀 파일 가져오기</h2>' +
      '<div class="sub" style="margin:0 0 12px">KB 계좌·카드 파일을 여러 개 한 번에 선택할 수 있습니다. ' +
      'CSV/XLSX/XLS를 지원하고, 파일은 이 기기 안에서만 처리됩니다.</div>' +
      '<label class="field-label" for="source-select">파일 종류</label>' +
      '<select class="field" id="source-select">' +
      '<option value="auto">자동 판별</option><option value="bank">계좌 파일</option><option value="card">카드 파일</option></select>' +
      '<input type="file" id="file-input" accept=".csv,.xlsx,.xls" multiple style="display:none">' +
      '<button class="btn" id="file-button">파일 선택</button></div>' +
      '<div class="card"><h2>샘플·백업</h2>' +
      '<button class="btn secondary" id="sample-button">샘플 데이터 넣기 (가짜 거래)</button>' +
      '<button class="btn secondary" id="backup-export">백업 JSON 내보내기</button>' +
      '<input type="file" id="backup-input" accept=".json" style="display:none">' +
      '<button class="btn secondary" id="backup-import">백업 JSON 가져오기</button>' +
      '<button class="btn danger" id="reset-button">전체 초기화</button>' +
      '<div class="sub">현재 저장된 거래 ' + state.transactions.length + '건 · 가맹점 규칙 ' +
      Object.keys(state.rules).length + '개</div></div>' +
      '<div class="card"><h2>파일 받는 방법</h2><div class="sub" style="margin:0">' +
      '계좌: PC KB국민은행 인터넷뱅킹 → 조회 → 거래내역조회 → 엑셀저장<br>' +
      '카드: PC KB국민카드 홈페이지 → My KB → 이용내역/매출전표 → 엑셀파일저장<br>' +
      'PDF 증명서가 아니라 엑셀 파일이어야 합니다.</div></div>';
  }

  function applyImport(incoming, label) {
    var before = state.transactions;
    var result = core.mergeTransactions(before, incoming);
    state.transactions = result.merged;
    save();
    var notices = core.monthlyChangeNotices(before, state.transactions, { rules: state.rules });
    var html = esc(label) + ': ' + result.addedCount + '건 추가, 중복 ' + result.duplicateCount + '건 제외.';
    notices.forEach(function (notice) {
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
      var errors = [];
      var chain = Promise.resolve();
      files.forEach(function (file) {
        chain = chain.then(function () {
          return readFileAsRows(file).then(function (rows) {
            var result = core.rowsToTransactions(rows, { sourceHint: sourceHint });
            if (result.error) errors.push(file.name + ': ' + result.error);
            else allIncoming = allIncoming.concat(result.transactions);
          }).catch(function (err) {
            errors.push(file.name + ': ' + err.message);
          });
        });
      });
      chain.then(function () {
        if (allIncoming.length > 0) {
          applyImport(allIncoming, files.length + '개 파일');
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

    document.getElementById('sample-button').addEventListener('click', function () {
      applyImport(core.sampleTransactions(), '샘플 데이터');
      render();
    });

    document.getElementById('backup-export').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'jhp-ledger-backup.json';
      a.click();
      URL.revokeObjectURL(url);
    });

    var backupInput = document.getElementById('backup-input');
    document.getElementById('backup-import').addEventListener('click', function () { backupInput.click(); });
    backupInput.addEventListener('change', function () {
      var file = backupInput.files && backupInput.files[0];
      if (!file) return;
      file.text().then(function (text) {
        var parsed = JSON.parse(text);
        if (!Array.isArray(parsed.transactions)) throw new Error('백업 형식이 아닙니다.');
        state = {
          transactions: parsed.transactions,
          rules: parsed.rules || {},
          budget: parsed.budget || 0
        };
        save();
        currentMonth = null;
        importMessage = { ok: true, html: '백업을 불러왔습니다. 거래 ' + state.transactions.length + '건.' };
        render();
      }).catch(function (err) {
        importMessage = { ok: false, html: '백업 가져오기 실패: ' + esc(err.message) };
        render();
      });
    });

    document.getElementById('reset-button').addEventListener('click', function () {
      if (!confirm('모든 거래와 규칙을 삭제할까요?')) return;
      state = { transactions: [], rules: {}, budget: 0 };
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
    else if (currentTab === 'categories') { view.innerHTML = renderCategories(items); bindMonthPicker(); }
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
    navigator.serviceWorker.register('sw.js').catch(function () { /* 오프라인 캐시는 선택 기능 */ });
  }

  render();
})();
