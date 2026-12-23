/*
 * JHP 가계부 코어 로직 (브라우저 + Node 공용, UMD)
 * - 실제 금융 데이터는 다루지 않는다. 사용자가 기기에서 선택한 파일만 파싱한다.
 * - 모든 계산은 순수 함수로 수행되며 서버 전송이 없다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JhpLedgerCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CATEGORIES = ['식비', '카페', '교통', '쇼핑', '주거·통신', '구독', '의료', '여가', '기타', '미분류'];

  var CATEGORY_RULES = [
    ['카페', ['스타벅스', '투썸', '메가커피', '메가엠지씨', '컴포즈', '이디야', '빽다방', '할리스', '폴바셋', '커피빈', '카페', 'coffee', 'cafe']],
    ['식비', ['배달의민족', '배민', '쿠팡이츠', '요기요', '식당', '김밥', '국밥', '치킨', '피자', '버거', '맥도날드', '롯데리아', '버거킹', '서브웨이', '편의점', 'cu', 'gs25', '세븐일레븐', '이마트24', '베이커리', '파리바게뜨', '뚜레쥬르']],
    ['교통', ['지하철', '버스', '택시', '카카오t', '카카오모빌리티', '주유', 'gs칼텍스', 'sk에너지', 's-oil', '에쓰오일', '하이패스', '교통카드', '티머니', '코레일', 'srt', '주차']],
    ['주거·통신', ['월세', '관리비', '통신', 'skt', 'kt', 'lg유플러스', '유플러스', '전기요금', '한국전력', '가스요금', '수도요금', '인터넷', '임대료']],
    ['구독', ['넷플릭스', 'netflix', '유튜브', 'youtube', '멜론', '스포티파이', 'spotify', '디즈니', '웨이브', '티빙', '쿠팡와우', '구독', '애플닷컴', 'apple.com', '구글플레이', 'google']],
    ['의료', ['병원', '약국', '의원', '치과', '한의원', '안과', '피부과', '내과', '정형외과']],
    ['여가', ['cgv', '롯데시네마', '메가박스', '공연', '콘서트', '헬스', '피트니스', '필라테스', '수영', '볼링', '노래방', 'pc방', '게임']],
    ['쇼핑', ['쿠팡', '무신사', '올리브영', '다이소', '이마트', '홈플러스', '롯데마트', '마트', '네이버페이', '카카오페이', '토스페이', '11번가', '지마켓', '옥션', '아마존', '백화점', '아울렛']]
  ];

  // ---------- 기본 유틸 ----------

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .toLowerCase()
      .replace(/[\s\-_·.,/\\()[\]{}'"`~!@#$%^&*+=:;<>?|]/g, '')
      .trim();
  }

  function normalizeMerchant(value) {
    return normalizeText(value)
      .replace(/주식회사/g, '')
      .replace(/\(주\)/g, '');
  }

  function hashString(str) {
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193;
    for (var i = 0; i < str.length; i++) {
      h1 ^= str.charCodeAt(i);
      h1 = Math.imul(h1, 0x01000193);
      h2 = Math.imul(h2 ^ str.charCodeAt(i), 0x85ebca6b);
    }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }

  function parseAmount(value) {
    if (value == null || value === '') return 0;
    if (typeof value === 'number') return Math.round(value);
    var s = String(value).trim();
    if (!s || s === '-' || s === '—') return 0;
    var negative = false;
    if (/^\(.*\)$/.test(s)) negative = true;
    if (/^-/.test(s) || /△|▲/.test(s)) negative = true;
    var digits = s.replace(/[^0-9.]/g, '');
    if (!digits) return 0;
    var n = Math.round(parseFloat(digits));
    if (isNaN(n)) return 0;
    return negative ? -n : n;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function parseDate(value) {
    if (value == null || value === '') return null;
    if (value instanceof Date && !isNaN(value)) {
      return value.getFullYear() + '-' + pad2(value.getMonth() + 1) + '-' + pad2(value.getDate());
    }
    if (typeof value === 'number' && value > 20000 && value < 80000) {
      // Excel serial date
      var d = new Date(Math.round((value - 25569) * 86400 * 1000));
      return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
    }
    var s = String(value).trim();
    var m = s.match(/(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/);
    if (!m) m = s.match(/^(20\d{2})(\d{2})(\d{2})/);
    if (!m) {
      var m2 = s.match(/^(\d{2})[-./](\d{1,2})[-./](\d{1,2})/);
      if (m2) m = [m2[0], '20' + m2[1], m2[2], m2[3]];
    }
    if (!m) return null;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), da = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    return y + '-' + pad2(mo) + '-' + pad2(da);
  }

  function monthOf(dateStr) { return String(dateStr || '').slice(0, 7); }

  function prevMonth(month) {
    var y = parseInt(month.slice(0, 4), 10);
    var m = parseInt(month.slice(5, 7), 10) - 1;
    if (m === 0) { y -= 1; m = 12; }
    return y + '-' + pad2(m);
  }

  function classifyMerchant(merchant, userRules) {
    var norm = normalizeMerchant(merchant);
    if (userRules && userRules[norm]) return userRules[norm];
    for (var i = 0; i < CATEGORY_RULES.length; i++) {
      var keywords = CATEGORY_RULES[i][1];
      for (var j = 0; j < keywords.length; j++) {
        if (norm.indexOf(normalizeText(keywords[j])) !== -1) return CATEGORY_RULES[i][0];
      }
    }
    return '미분류';
  }

  // ---------- CSV 파싱 ----------

  function decodeTextBuffer(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    // BOM 제거
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      bytes = bytes.slice(3);
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try {
        return new TextDecoder('euc-kr').decode(bytes);
      } catch (e2) {
        return new TextDecoder('utf-8').decode(bytes);
      }
    }
  }

  function detectDelimiter(text) {
    var sample = text.split(/\r?\n/).slice(0, 10).join('\n');
    var candidates = [',', '\t', ';'];
    var best = ',', bestCount = -1;
    candidates.forEach(function (d) {
      var count = sample.split(d).length - 1;
      if (count > bestCount) { bestCount = count; best = d; }
    });
    return best;
  }

  function parseCSV(text) {
    if (typeof text !== 'string') text = decodeTextBuffer(text);
    text = text.replace(/^\uFEFF/, '');
    var delimiter = detectDelimiter(text);
    var rows = [];
    var row = [];
    var cell = '';
    var inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell); cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        rows.push(row); row = [];
      } else {
        cell += ch;
      }
    }
    if (cell !== '' || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ''; });
    });
  }

  // ---------- 헤더 탐지 / 열 매칭 ----------

  var HEADER_KEYWORDS = {
    date: ['거래일자', '이용일자', '승인일자', '거래일시', '이용일시', '승인일시', '거래일', '이용일', '승인일', '날짜', '일자', 'date'],
    merchant: ['가맹점명', '이용가맹점', '가맹점', '적요', '거래내용', '내용', '상호', '사용처', '거래처', '메모'],
    withdrawal: ['출금액', '출금', '지급액', '지급', '찾으신금액', '인출액'],
    deposit: ['입금액', '입금', '맡기신금액', '수입액'],
    amount: ['이용금액', '승인금액', '거래금액', '결제금액', '사용금액', '금액', '합계금액'],
    approvalNo: ['승인번호', '승인no', '승인num'],
    kind: ['거래구분', '구분', '취소여부', '매출구분', '승인구분', '거래종류', '입출금구분'],
    balance: ['잔액', '거래후잔액', '남은금액'],
    cardNo: ['카드번호', '카드no', '이용카드']
  };

  function headerScore(cells) {
    var normCells = cells.map(function (c) { return normalizeText(c); });
    var found = {};
    var score = 0;
    Object.keys(HEADER_KEYWORDS).forEach(function (key) {
      var hit = normCells.some(function (cell) {
        return HEADER_KEYWORDS[key].some(function (kw) {
          return cell === normalizeText(kw) || cell.indexOf(normalizeText(kw)) !== -1;
        });
      });
      if (hit) { found[key] = true; score += (key === 'date' || key === 'merchant') ? 3 : 2; }
    });
    var hasAmount = found.withdrawal || found.deposit || found.amount;
    if (!found.date || !hasAmount) return { score: 0, found: found };
    return { score: score, found: found };
  }

  function findHeaderRow(rows) {
    var best = -1, bestScore = 0;
    var limit = Math.min(rows.length, 25);
    for (var i = 0; i < limit; i++) {
      var result = headerScore(rows[i]);
      if (result.score > bestScore) { bestScore = result.score; best = i; }
    }
    return bestScore >= 5 ? best : -1;
  }

  function mapColumns(headerCells) {
    var normCells = headerCells.map(function (c) { return normalizeText(c); });
    var mapping = {};
    // 우선순위가 높은 키부터, 정확 일치 우선
    var order = ['approvalNo', 'date', 'withdrawal', 'deposit', 'amount', 'merchant', 'kind', 'balance', 'cardNo'];
    var used = {};
    order.forEach(function (key) {
      var keywords = HEADER_KEYWORDS[key].map(normalizeText);
      var idx = -1;
      for (var pass = 0; pass < 2 && idx === -1; pass++) {
        for (var i = 0; i < normCells.length; i++) {
          if (used[i]) continue;
          var match = keywords.some(function (kw) {
            return pass === 0 ? normCells[i] === kw : normCells[i].indexOf(kw) !== -1;
          });
          if (match) { idx = i; break; }
        }
      }
      if (idx !== -1) { mapping[key] = idx; used[idx] = true; }
    });
    return mapping;
  }

  function detectSource(headerCells, mapping) {
    var joined = headerCells.map(normalizeText).join('|');
    var cardScore = 0, bankScore = 0;
    ['가맹점', '이용금액', '승인번호', '승인일자', '이용일자', '카드번호', '매출'].forEach(function (kw) {
      if (joined.indexOf(normalizeText(kw)) !== -1) cardScore++;
    });
    ['입금액', '출금액', '잔액', '적요', '거래후잔액'].forEach(function (kw) {
      if (joined.indexOf(normalizeText(kw)) !== -1) bankScore++;
    });
    if (mapping.withdrawal != null || mapping.deposit != null) bankScore += 2;
    return cardScore > bankScore ? 'card' : 'bank';
  }

  // ---------- 거래 생성 / 행 변환 ----------

  function makeTransaction(fields, occurrence) {
    var tx = {
      source: fields.source || 'bank',
      date: fields.date,
      merchant: String(fields.merchant || '').trim() || '(내용 없음)',
      type: fields.type, // income | expense | cancel
      amount: Math.abs(Math.round(fields.amount || 0)),
      approvalNo: fields.approvalNo ? String(fields.approvalNo).trim() : '',
      kind: fields.kind ? String(fields.kind).trim() : '',
      category: fields.category || null
    };
    var base = [tx.source, tx.date, normalizeMerchant(tx.merchant), tx.type, tx.amount, tx.approvalNo].join('|');
    tx.fingerprint = hashString(base) + ':' + (occurrence || 0);
    tx.id = tx.fingerprint;
    return tx;
  }

  function assignOccurrences(transactions) {
    var seen = {};
    return transactions.map(function (tx) {
      var base = [tx.source, tx.date, normalizeMerchant(tx.merchant), tx.type, tx.amount, tx.approvalNo].join('|');
      var occ = seen[base] || 0;
      seen[base] = occ + 1;
      return makeTransaction(tx, occ);
    });
  }

  var CANCEL_PATTERN = /취소|환불|반품|매출취소|cancel|refund/i;

  function rowsToTransactions(rows, options) {
    options = options || {};
    var headerIndex = findHeaderRow(rows);
    if (headerIndex === -1) {
      return { transactions: [], source: options.sourceHint || null, headerIndex: -1, mapping: {}, skipped: rows.length, error: '헤더 행을 찾지 못했습니다. 날짜·금액 열이 있는 파일인지 확인해주세요.' };
    }
    var header = rows[headerIndex];
    var mapping = mapColumns(header);
    var source = (options.sourceHint === 'bank' || options.sourceHint === 'card')
      ? options.sourceHint
      : detectSource(header, mapping);

    var raw = [];
    var skipped = 0;
    for (var i = headerIndex + 1; i < rows.length; i++) {
      var row = rows[i];
      var date = parseDate(row[mapping.date]);
      var merchant = mapping.merchant != null ? String(row[mapping.merchant] || '').trim() : '';
      if (!date) { skipped++; continue; }
      if (/^(합계|총계|소계|total)/i.test(merchant.replace(/\s/g, ''))) { skipped++; continue; }

      var kind = mapping.kind != null ? String(row[mapping.kind] || '').trim() : '';
      var approvalNo = mapping.approvalNo != null ? String(row[mapping.approvalNo] || '').trim() : '';
      var isCancelKind = CANCEL_PATTERN.test(kind) || /^(y|yes|취소)$/i.test(kind);

      if (mapping.withdrawal != null || mapping.deposit != null) {
        var withdrawal = mapping.withdrawal != null ? Math.abs(parseAmount(row[mapping.withdrawal])) : 0;
        var deposit = mapping.deposit != null ? Math.abs(parseAmount(row[mapping.deposit])) : 0;
        if (withdrawal > 0) {
          raw.push({ source: source, date: date, merchant: merchant, type: 'expense', amount: withdrawal, approvalNo: approvalNo, kind: kind });
        }
        if (deposit > 0) {
          // 계좌 입금 중 취소/환불 표기가 있으면 취소로 취급해 원거래와 상쇄한다.
          var depositType = CANCEL_PATTERN.test(merchant) || isCancelKind ? 'cancel' : 'income';
          raw.push({ source: source, date: date, merchant: merchant, type: depositType, amount: deposit, approvalNo: approvalNo, kind: kind });
        }
        if (withdrawal === 0 && deposit === 0) skipped++;
      } else if (mapping.amount != null) {
        var amount = parseAmount(row[mapping.amount]);
        if (amount === 0) { skipped++; continue; }
        var type;
        if (isCancelKind || CANCEL_PATTERN.test(merchant) && source === 'card') {
          type = 'cancel';
        } else if (amount < 0) {
          // 카드 파일의 음수 금액은 취소, 계좌 파일의 음수 금액은 출금으로 본다.
          type = source === 'card' ? 'cancel' : 'expense';
        } else if (source === 'card') {
          type = 'expense';
        } else if (/입금|수입/.test(kind)) {
          type = 'income';
        } else if (/출금|지출|이체/.test(kind)) {
          type = 'expense';
        } else {
          type = 'expense';
        }
        raw.push({ source: source, date: date, merchant: merchant, type: type, amount: Math.abs(amount), approvalNo: approvalNo, kind: kind });
      } else {
        skipped++;
      }
    }

    return {
      transactions: assignOccurrences(raw),
      source: source,
      headerIndex: headerIndex,
      mapping: mapping,
      skipped: skipped,
      error: null
    };
  }

  function mergeTransactions(existing, incoming) {
    var seen = {};
    (existing || []).forEach(function (tx) { seen[tx.fingerprint] = true; });
    var added = [];
    var duplicates = 0;
    (incoming || []).forEach(function (tx) {
      if (seen[tx.fingerprint]) { duplicates++; return; }
      seen[tx.fingerprint] = true;
      added.push(tx);
    });
    return {
      merged: (existing || []).concat(added),
      added: added,
      addedCount: added.length,
      duplicateCount: duplicates
    };
  }

  // ---------- 이중 계산 제외 판정 ----------

  var CARD_PAYMENT_PATTERNS = [
    /카드\s*(대금|이용대금|결제대금|결제)/,
    /신용카드/,
    /kb\s*카드.*(결제|대금|출금)/i,
    /국민카드.*(결제|대금)/,
    /카드사.*출금/
  ];

  var SELF_TRANSFER_PATTERNS = [
    /내\s*계좌\s*이체/,
    /본인\s*계좌/,
    /내\s*통장/,
    /자금\s*이동/,
    /계좌\s*간\s*이체/,
    /오픈뱅킹.*이체/
  ];

  function matchesAny(patterns, text) {
    return patterns.some(function (p) { return p.test(text); });
  }

  function merchantSimilar(a, b) {
    var na = normalizeMerchant(a);
    var nb = normalizeMerchant(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    var shorter = na.length < nb.length ? na : nb;
    var longer = na.length < nb.length ? nb : na;
    return shorter.length >= 2 && longer.indexOf(shorter) !== -1;
  }

  function dateDiffDays(a, b) {
    var da = Date.parse(a + 'T00:00:00Z');
    var db = Date.parse(b + 'T00:00:00Z');
    if (isNaN(da) || isNaN(db)) return 9999;
    return Math.abs(Math.round((da - db) / 86400000));
  }

  /*
   * analyze: 제외 판정 + 취소 상쇄를 적용한 거래 목록을 반환한다.
   * - expense.remaining: 취소 차감 후 순액 (원거래 달에 귀속)
   * - cancel.allocations: [{expenseId, amount, month}], cancel.unmatched: 짝 없는 금액
   * - excluded: '카드대금' | '본인 이체' | '계좌·카드 중복' | null
   */
  function analyze(transactions, options) {
    options = options || {};
    var userRules = options.rules || {};

    var items = (transactions || []).map(function (tx) {
      return {
        id: tx.id,
        fingerprint: tx.fingerprint,
        source: tx.source,
        date: tx.date,
        month: monthOf(tx.date),
        merchant: tx.merchant,
        type: tx.type,
        amount: tx.amount,
        approvalNo: tx.approvalNo || '',
        kind: tx.kind || '',
        category: tx.type === 'income' ? '수입' : classifyMerchant(tx.merchant, userRules),
        excluded: null,
        remaining: tx.type === 'expense' ? tx.amount : 0,
        cancelledAmount: 0,
        allocations: [],
        unmatched: 0
      };
    });

    // 1) 카드대금 출금 제외 (카드 파일에서 이미 지출로 셈)
    items.forEach(function (item) {
      if (item.source === 'bank' && item.type === 'expense' && matchesAny(CARD_PAYMENT_PATTERNS, item.merchant)) {
        item.excluded = '카드대금';
      }
    });

    // 2) 본인 이체 키워드 제외 (과도한 제외를 피하기 위해 명시적 키워드만)
    items.forEach(function (item) {
      if (!item.excluded && item.source === 'bank' && matchesAny(SELF_TRANSFER_PATTERNS, item.merchant)) {
        item.excluded = '본인 이체';
      }
    });

    // 2-1) 같은 날 같은 금액의 계좌 입금+출금 쌍이고 양쪽 모두 이체 표기면 본인 이동으로 제외
    var bankExpenses = items.filter(function (i) { return i.source === 'bank' && i.type === 'expense' && !i.excluded; });
    items.forEach(function (income) {
      if (income.source !== 'bank' || income.type !== 'income' || income.excluded) return;
      if (!/이체/.test(income.merchant)) return;
      var pair = bankExpenses.filter(function (e) {
        return !e.excluded && e.amount === income.amount && e.date === income.date && /이체/.test(e.merchant);
      })[0];
      if (pair) {
        income.excluded = '본인 이체';
        pair.excluded = '본인 이체';
      }
    });

    // 3) 체크카드 중복: 카드 지출과 같은 결제가 계좌 출금에도 있으면 계좌 쪽 제외
    var cardExpenses = items.filter(function (i) { return i.source === 'card' && i.type === 'expense'; });
    var usedCardIds = {};
    items.forEach(function (bankItem) {
      if (bankItem.source !== 'bank' || bankItem.type !== 'expense' || bankItem.excluded) return;
      var match = cardExpenses.filter(function (cardItem) {
        return !usedCardIds[cardItem.id]
          && cardItem.amount === bankItem.amount
          && dateDiffDays(cardItem.date, bankItem.date) <= 2
          && merchantSimilar(cardItem.merchant, bankItem.merchant);
      })[0];
      if (match) {
        usedCardIds[match.id] = true;
        bankItem.excluded = '계좌·카드 중복';
      }
    });

    // 4) 승인 취소 상쇄 (승인번호 우선, 없으면 가맹점+남은 금액 FIFO)
    var expenses = items
      .filter(function (i) { return i.type === 'expense' && !i.excluded; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });

    var cancels = items
      .filter(function (i) { return i.type === 'cancel'; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });

    cancels.forEach(function (cancel) {
      var left = cancel.amount;

      function allocate(expense, take) {
        expense.remaining -= take;
        expense.cancelledAmount += take;
        cancel.allocations.push({ expenseId: expense.id, amount: take, month: expense.month });
        if (cancel.category === '미분류') cancel.category = expense.category;
        left -= take;
      }

      // 4-1) 승인번호 매칭
      if (cancel.approvalNo) {
        expenses.forEach(function (expense) {
          if (left <= 0) return;
          if (expense.approvalNo && expense.approvalNo === cancel.approvalNo && expense.remaining > 0) {
            allocate(expense, Math.min(left, expense.remaining));
          }
        });
      }

      // 4-2) 가맹점 매칭: 같은 가맹점, 승인일이 취소일 이전, 오래된 것부터(FIFO).
      //      남은 금액이 취소 금액과 정확히 같은 건을 먼저 고른다.
      if (left > 0) {
        var candidates = expenses.filter(function (expense) {
          return expense.remaining > 0
            && expense.date <= cancel.date
            && merchantSimilar(expense.merchant, cancel.merchant);
        });
        var exact = candidates.filter(function (e) { return e.remaining === left; });
        var ordered = exact.concat(candidates.filter(function (e) { return exact.indexOf(e) === -1; }));
        ordered.forEach(function (expense) {
          if (left <= 0) return;
          allocate(expense, Math.min(left, expense.remaining));
        });
      }

      cancel.unmatched = left;
    });

    return items;
  }

  function summarizeMonth(items, month) {
    var income = 0, expense = 0, expenseCount = 0, incomeCount = 0;
    var byCategory = {};
    items.forEach(function (item) {
      if (item.excluded || item.month !== month) return;
      if (item.type === 'income') {
        income += item.amount;
        incomeCount++;
      } else if (item.type === 'expense' && item.remaining > 0) {
        expense += item.remaining;
        expenseCount++;
        byCategory[item.category] = (byCategory[item.category] || 0) + item.remaining;
      }
    });
    var categories = Object.keys(byCategory)
      .map(function (name) {
        return { name: name, amount: byCategory[name], ratio: expense > 0 ? byCategory[name] / expense : 0 };
      })
      .sort(function (a, b) { return b.amount - a.amount; });
    return {
      month: month,
      income: income,
      expense: expense,
      balance: income - expense,
      savingsRate: income > 0 ? (income - expense) / income : null,
      expenseCount: expenseCount,
      incomeCount: incomeCount,
      categories: categories
    };
  }

  function availableMonths(items) {
    var set = {};
    items.forEach(function (i) { if (!i.excluded) set[i.month] = true; });
    return Object.keys(set).sort();
  }

  function fixedCostCandidates(items) {
    var groups = {};
    items.forEach(function (item) {
      if (item.excluded || item.type !== 'expense' || item.remaining <= 0) return;
      var key = normalizeMerchant(item.merchant);
      if (!groups[key]) groups[key] = { merchant: item.merchant, amounts: [], months: {} };
      groups[key].amounts.push(item.remaining);
      groups[key].months[item.month] = true;
    });
    return Object.keys(groups)
      .map(function (key) {
        var g = groups[key];
        var months = Object.keys(g.months);
        var avg = g.amounts.reduce(function (s, n) { return s + n; }, 0) / g.amounts.length;
        var min = Math.min.apply(null, g.amounts);
        var max = Math.max.apply(null, g.amounts);
        return {
          merchant: g.merchant,
          count: g.amounts.length,
          monthCount: months.length,
          average: Math.round(avg),
          similar: min > 0 && max / min <= 1.2
        };
      })
      .filter(function (g) { return g.monthCount >= 2 && g.similar; })
      .sort(function (a, b) { return b.average - a.average; });
  }

  // 가져오기 전후 월별 지출 비교: 취소 소급으로 과거 달이 줄면 알림 문구 생성
  function monthlyChangeNotices(beforeTransactions, afterTransactions, options) {
    var beforeItems = analyze(beforeTransactions, options);
    var afterItems = analyze(afterTransactions, options);
    var months = {};
    beforeItems.concat(afterItems).forEach(function (i) { months[i.month] = true; });
    var notices = [];
    Object.keys(months).sort().forEach(function (month) {
      var before = summarizeMonth(beforeItems, month).expense;
      var after = summarizeMonth(afterItems, month).expense;
      if (before > 0 && after < before) {
        notices.push({
          month: month,
          before: before,
          after: after,
          diff: before - after,
          message: month + ' 지출이 취소 반영으로 ' + (before - after).toLocaleString('ko-KR') + '원 줄었습니다.'
        });
      }
    });
    return notices;
  }

  // ---------- 가짜 샘플 데이터 ----------

  function sampleTransactions() {
    var raw = [
      // 2026-11
      { source: 'bank', date: '2026-11-25', merchant: '급여', type: 'income', amount: 2800000 },
      { source: 'bank', date: '2026-11-05', merchant: '월세', type: 'expense', amount: 550000 },
      { source: 'card', date: '2026-11-10', merchant: '넷플릭스', type: 'expense', amount: 13500 },
      { source: 'card', date: '2026-11-15', merchant: '스타벅스 잠실점', type: 'expense', amount: 6100 },
      // 2026-12
      { source: 'bank', date: '2026-12-25', merchant: '급여', type: 'income', amount: 2800000 },
      { source: 'bank', date: '2026-12-05', merchant: '월세', type: 'expense', amount: 550000 },
      { source: 'bank', date: '2026-12-14', merchant: 'KB국민카드 결제대금', type: 'expense', amount: 412300 },
      { source: 'bank', date: '2026-12-03', merchant: '내계좌이체', type: 'expense', amount: 200000 },
      { source: 'card', date: '2026-12-10', merchant: '넷플릭스', type: 'expense', amount: 13500 },
      { source: 'card', date: '2026-12-02', merchant: '쿠팡', type: 'expense', amount: 45900, approvalNo: '10020030' },
      // 승인-취소-재승인 반복
      { source: 'card', date: '2026-12-06', merchant: '무신사', type: 'expense', amount: 30000, approvalNo: '20030040' },
      { source: 'card', date: '2026-12-06', merchant: '무신사', type: 'cancel', amount: 30000, approvalNo: '20030040' },
      { source: 'card', date: '2026-12-07', merchant: '무신사', type: 'expense', amount: 30000, approvalNo: '20030041' },
      // 부분 취소
      { source: 'card', date: '2026-12-12', merchant: '올리브영', type: 'expense', amount: 50000, approvalNo: '30040050' },
      { source: 'card', date: '2026-12-13', merchant: '올리브영', type: 'cancel', amount: 12000, approvalNo: '30040050' },
      // 체크카드 중복 (계좌+카드 양쪽)
      { source: 'card', date: '2026-12-15', merchant: 'GS25 잠실본동점', type: 'expense', amount: 7800 },
      { source: 'bank', date: '2026-12-15', merchant: 'GS25 잠실본동점', type: 'expense', amount: 7800 },
      { source: 'card', date: '2026-12-18', merchant: '배달의민족', type: 'expense', amount: 21000 },
      { source: 'card', date: '2026-12-20', merchant: '지하철 정기권', type: 'expense', amount: 62000 },
      // 12월 승인, 1월 취소 (원거래 달 소급)
      { source: 'card', date: '2026-12-28', merchant: '다이소', type: 'expense', amount: 15000, approvalNo: '40050060' },
      { source: 'card', date: '2027-01-03', merchant: '다이소', type: 'cancel', amount: 15000, approvalNo: '40050060' },
      { source: 'card', date: '2027-01-10', merchant: '넷플릭스', type: 'expense', amount: 13500 },
      // 미매칭 취소
      { source: 'card', date: '2027-01-05', merchant: '알수없는가게', type: 'cancel', amount: 9900 }
    ];
    return assignOccurrences(raw);
  }

  return {
    CATEGORIES: CATEGORIES,
    normalizeText: normalizeText,
    normalizeMerchant: normalizeMerchant,
    parseAmount: parseAmount,
    parseDate: parseDate,
    monthOf: monthOf,
    prevMonth: prevMonth,
    classifyMerchant: classifyMerchant,
    decodeTextBuffer: decodeTextBuffer,
    parseCSV: parseCSV,
    findHeaderRow: findHeaderRow,
    mapColumns: mapColumns,
    detectSource: detectSource,
    makeTransaction: makeTransaction,
    assignOccurrences: assignOccurrences,
    rowsToTransactions: rowsToTransactions,
    mergeTransactions: mergeTransactions,
    analyze: analyze,
    summarizeMonth: summarizeMonth,
    availableMonths: availableMonths,
    fixedCostCandidates: fixedCostCandidates,
    monthlyChangeNotices: monthlyChangeNotices,
    sampleTransactions: sampleTransactions
  };
});
