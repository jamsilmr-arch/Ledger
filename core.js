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

  // 카테고리 색상 (뱅크샐러드식 색상 도트/바). 검은 배경에서 구분되는 색만 쓴다.
  var CATEGORY_COLORS = {
    '식비': '#ff7847', '카페': '#c98a4b', '교통': '#4da3ff', '쇼핑': '#ff4d8d',
    '주거·통신': '#8b7bff', '구독': '#e50914', '의료': '#2ecc71', '여가': '#ffb020',
    '기타': '#9e9e9e', '미분류': '#5c5c5c', '수입': '#2ecc71'
  };

  var INDUSTRY_RULES = [
    ['카페', ['커피전문점', '커피', '카페', '제과점', '베이커리']],
    ['식비', ['음식점', '한식', '중식', '일식', '양식', '분식', '패스트푸드', '치킨', '피자', '편의점', '슈퍼마켓', '식료품', '주점', '호프', '고기', '횟집', '국수', '냉면', '돈까스', '족발', '보쌈', '떡볶이', '라멘', '우동', '초밥', '베이커리', '제과']],
    ['교통', ['대중교통', '주유소', '택시', '버스', '지하철', '철도', '주차장', '자동차정비', '카센터', '통행료']],
    ['주거·통신', ['통신', '인터넷', '전기', '가스', '수도', '관리비', '보험', '렌탈', '임대']],
    ['의료', ['병원', '의원', '약국', '치과', '한의원', '의료', '안경']],
    ['여가', ['영화', '공연', '전시', '서점', '학원', '교육', '숙박', '호텔', '항공', '여행', '스포츠', '헬스', '수영', '골프', '노래방', '노래연습장', '게임', '볼링', '당구', '클라이밍', '방탈출']],
    ['쇼핑', ['온라인쇼핑', '대형마트', '마트', '백화점', '의류', '화장품', '잡화', '가구', '가전', '생활용품', '쇼핑', '면세점', '주유상품권']]
  ];

  var CATEGORY_RULES = [
    ['카페', ['스타벅스', '투썸', '메가커피', '메가엠지씨', '컴포즈', '이디야', '빽다방', '할리스', '폴바셋', '커피빈', '카페', 'coffee', 'cafe', '커피']],
    ['식비', ['배달의민족', '배민', '쿠팡이츠', '요기요', '식당', '김밥', '국밥', '치킨', '피자', '버거', '맥도날드', '롯데리아', '버거킹', '서브웨이', '편의점', 'cu', '씨유', 'gs25', '지에스25', '세븐일레븐', '이마트24', '미니스톱', '베이커리', '파리바게뜨', '뚜레쥬르', '음식점', '한식', '중식', '일식', '양식', '분식', '패스트푸드', '고기', '횟집', '회집', '술집', '호프', '소바', '떡볶이', '가츠', '돈까스', '돈가스', '라멘', '우동', '찌개', '초밥', '스시', '파스타', '쌀국수', '마라', '제과', '떡집', '족발', '보쌈', '삼겹', '갈비', '곱창', '냉면', '칼국수', '수제비', '만두', '순대', '닭갈비', '찜닭', '감자탕', '해장국', '설렁탕', '곰탕', '비빔밥', '덮밥', '카레', '오므라이스', '샌드위치', '토스트', '핫도그', '타코', '부리또']],
    ['교통', ['지하철', '버스', '택시', '카카오t', '카카오모빌리티', '주유', 'gs칼텍스', 'sk에너지', 's-oil', '에쓰오일', '하이패스', '교통카드', '티머니', '코레일', 'srt', '주차', '대중교통', '주유소', '통행료', '자동차보험']],
    ['주거·통신', ['월세', '관리비', '통신', 'skt', 'kt', 'lg유플러스', '유플러스', '전기요금', '한국전력', '가스요금', '수도요금', '인터넷', '임대료', '보험료', '보험', '렌탈', '정수기', '공과금', '도시가스', '지역난방']],
    ['구독', ['넷플릭스', 'netflix', '유튜브', 'youtube', '멜론', '스포티파이', 'spotify', '디즈니', '웨이브', '티빙', '쿠팡와우', '구독', '애플닷컴', 'apple.com', '구글플레이', 'google', 'chatgpt', 'openai']],
    ['의료', ['병원', '약국', '의원', '치과', '한의원', '안과', '피부과', '내과', '정형외과', '의료', '안경']],
    ['여가', ['cgv', '롯데시네마', '메가박스', '공연', '콘서트', '헬스', '헬스장', '피트니스', '필라테스', '요가', '수영', '수영장', '볼링', '노래방', '노래연습장', '코인노래', 'pc방', '피씨방', '게임', '영화', '서점', '교보문고', '학원', '숙박', '호텔', '항공', '여행', '골프', '당구', '스크린골프', '클라이밍', '방탈출', '보드게임', '만화카페']],
    ['쇼핑', ['쿠팡', '무신사', '올리브영', '다이소', '이마트', '홈플러스', '롯데마트', '마트', '11번가', '지마켓', '옥션', '아마존', '백화점', '아울렛', '온라인쇼핑', '의류', '화장품', '슈퍼마켓', '대형마트']],
    ['기타', ['네이버페이', '카카오페이', '토스페이', '페이', 'pg', '결제', '온라인', '플랫폼', '스토어', '쇼핑몰', '마켓', '상점', '판매', '서비스', '수수료', '세금', '이자']]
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

  function shiftMonth(month, delta) {
    var y = parseInt(month.slice(0, 4), 10);
    var m = parseInt(month.slice(5, 7), 10) + (delta || 0);
    while (m < 1) { y -= 1; m += 12; }
    while (m > 12) { y += 1; m -= 12; }
    return y + '-' + pad2(m);
  }

  function prevMonth(month) { return shiftMonth(month, -1); }

  function matchRules(text, rules) {
    var norm = normalizeMerchant(text);
    if (!norm) return null;
    for (var i = 0; i < rules.length; i++) {
      var keywords = rules[i][1];
      for (var j = 0; j < keywords.length; j++) {
        if (norm.indexOf(normalizeText(keywords[j])) !== -1) return rules[i][0];
      }
    }
    return null;
  }

  // 사람 이름 이체 판정: 마스킹된 이름(김*수)이나
  // '토스/카카오페이/네이버페이 + 짧은 이름' 형태는 소비가 아니라 이체로 보고 기타로 분류한다.
  // 토스페이먼츠·토스페이 같은 결제 사업자 표기는 기존 규칙(기타/결제 플랫폼)을 그대로 따른다.
  function isPersonTransfer(merchant) {
    var raw = String(merchant == null ? '' : merchant).trim();
    if (!raw) return false;
    if (/토스페이먼츠|토스페이|카카오페이결제|네이버페이결제/.test(raw.replace(/\s/g, ''))) return false;
    // 마스킹된 이름이 포함된 경우 (예: 김*수, 토스 김*수)
    if (/[가-힣]\*[가-힣]/.test(raw)) return true;
    var m = raw.match(/^(토스|카카오페이|네이버페이)\s*([가-힣]{2,4})$/);
    if (m) {
      // 뒤에 붙은 말이 결제·서비스 명칭이면 사람 이름이 아니다.
      if (/^(페이|뱅크|증권|결제|스토어|쇼핑|머니|포인트|카드|보험|대출)/.test(m[2])) return false;
      return true;
    }
    return false;
  }

  var SPECIFIC_RULES = [
    ['여가', ['만화카페', '코인노래', '노래연습장', '방탈출', '보드게임']]
  ];

  // ---------- 미분류 키워드 질문 ----------
  // 자주 보이는 미분류 키워드를 사용자에게 물어 카테고리를 정하게 한다.
  // 우선순위: 가맹점 정확 규칙 > 사용자 키워드 규칙 > 기본 키워드 규칙.

  var KEYWORD_STOP_TOKENS = [
    '주식회사', '유한회사', '지점', '본점', '직영점', '가맹점', '매장', '스토어', '호점',
    '온라인', '오프라인', '결제', '카드', '은행', '서비스', '코리아', '한국',
    // 지역명 (지점 위치 표기라 분류 단서가 아니다)
    '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원',
    '충북', '충남', '전북', '전남', '경북', '경남', '제주',
    '잠실', '논현', '강남', '서초', '송파', '마포', '용산', '성동', '광진',
    '동대문', '중랑', '성북', '강북', '도봉', '노원', '은평', '서대문', '양천',
    '강서', '구로', '금천', '영등포', '동작', '관악', '종로', '중구', '신논현',
    '홍대', '합정', '연남', '성수', '건대', '왕십리', '신촌', '이태원', '한남',
    '압구정', '청담', '삼성', '역삼', '선릉', '교대', '방배', '사당', '신림',
    '목동', '여의도', '구월', '부평', '송도', '분당', '판교', '수원', '일산',
    '해운대', '서면', '광안리', '전주', '청주', '천안', '포항', '창원', '김해'
  ];

  // 가맹점명에서 키워드 후보 토큰을 뽑는다.
  // 괄호 내용·숫자·지점 접미사를 제거하고 공백/구분자로 나눈다.
  function tokenizeMerchantKeywords(merchant) {
    var raw = String(merchant == null ? '' : merchant)
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/주식회사|유한회사/g, ' ');
    var tokens = [];
    raw.split(/[\s\-_·.,/\\|&+]+/).forEach(function (part) {
      var token = part.replace(/[0-9]/g, '').replace(/[^가-힣a-zA-Z]/g, '').trim();
      // 지점 접미사 제거: '무지개점' -> '무지개', '강남지점' -> '강남'
      if (/지점$/.test(token) && token.length > 3) token = token.slice(0, -2);
      else if (/점$/.test(token) && token.length > 2) token = token.slice(0, -1);
      if (token.length < 2) return;
      if (KEYWORD_STOP_TOKENS.indexOf(token) !== -1) return;
      // 동/구/시/군/읍/면/리 로 끝나는 짧은 토큰은 지역 표기로 본다.
      if (/[동구시군읍면리]$/.test(token) && token.length <= 4) return;
      if (tokens.indexOf(token) === -1) tokens.push(token);
    });
    return tokens;
  }

  // 사용자 키워드 규칙 적용: 키워드를 포함하는 가맹점을 해당 카테고리로.
  // 긴 키워드(더 구체적)부터 검사한다.
  function matchKeywordRules(merchant, keywordRules) {
    if (!keywordRules) return null;
    var norm = normalizeMerchant(merchant);
    if (!norm) return null;
    var keywords = Object.keys(keywordRules)
      .filter(function (k) {
        return k && CATEGORIES.indexOf(keywordRules[k]) !== -1 && keywordRules[k] !== '미분류';
      })
      .sort(function (a, b) { return normalizeText(b).length - normalizeText(a).length; });
    for (var i = 0; i < keywords.length; i++) {
      if (norm.indexOf(normalizeText(keywords[i])) !== -1) return keywordRules[keywords[i]];
    }
    return null;
  }

  // 미분류 거래에서 자주 등장하는 키워드 후보를 빈도순으로 반환한다.
  // items: analyze() 결과. options: { dismissed: [], keywordRules: {}, limit: n }
  function keywordCandidates(items, options) {
    options = options || {};
    var dismissed = {};
    (options.dismissed || []).forEach(function (k) { dismissed[normalizeText(k)] = true; });
    var existing = {};
    Object.keys(options.keywordRules || {}).forEach(function (k) { existing[normalizeText(k)] = true; });

    var stats = {};
    (items || []).forEach(function (item) {
      if (item.type !== 'expense' || item.excluded) return;
      if (item.category !== '미분류') return;
      if (item.remaining != null && item.remaining <= 0) return;
      tokenizeMerchantKeywords(item.merchant).forEach(function (token) {
        var key = normalizeText(token);
        if (dismissed[key] || existing[key]) return;
        if (!stats[key]) {
          stats[key] = { keyword: token, count: 0, merchants: {}, amount: 0 };
        }
        stats[key].count++;
        stats[key].merchants[normalizeMerchant(item.merchant)] = item.merchant;
        stats[key].amount += item.remaining != null ? item.remaining : (item.amount || 0);
      });
    });

    return Object.keys(stats)
      .map(function (key) {
        var s = stats[key];
        return {
          keyword: s.keyword,
          count: s.count,
          merchantCount: Object.keys(s.merchants).length,
          amount: s.amount,
          merchants: Object.keys(s.merchants).map(function (k) { return s.merchants[k]; })
        };
      })
      .filter(function (c) { return c.count >= 2 || c.merchantCount >= 2; })
      .sort(function (a, b) {
        return b.count - a.count || b.merchantCount - a.merchantCount || b.amount - a.amount;
      })
      .slice(0, options.limit || 10);
  }

  function classifyMerchant(merchant, userRules, extraText, keywordRules) {
    var norm = normalizeMerchant(merchant);
    if (userRules && userRules[norm]) return userRules[norm];
    var byKeyword = matchKeywordRules(merchant, keywordRules);
    if (byKeyword) return byKeyword;
    if (isPersonTransfer(merchant)) return '기타';
    return matchRules(merchant, SPECIFIC_RULES)
      || matchRules(merchant, CATEGORY_RULES)
      || (extraText ? matchRules(extraText, INDUSTRY_RULES) || matchRules(extraText, CATEGORY_RULES) : null)
      || '미분류';
  }

  function classifyTransaction(tx, userRules, keywordRules) {
    var norm = normalizeMerchant(tx.merchant);
    if (userRules && userRules[norm]) return userRules[norm];
    var byKeyword = matchKeywordRules(tx.merchant, keywordRules);
    if (byKeyword) return byKeyword;
    if (isPersonTransfer(tx.merchant)) return '기타';
    // 업종 열이 있으면 가맹점명보다 먼저 본다.
    var matched = matchRules(tx.merchant, SPECIFIC_RULES)
      || matchRules(tx.industry || '', INDUSTRY_RULES)
      || matchRules(tx.merchant, CATEGORY_RULES)
      || matchRules(tx.classifyText || '', INDUSTRY_RULES)
      || matchRules(tx.classifyText || '', CATEGORY_RULES);
    if (matched) return matched;
    // 계좌 파일에서 규칙에 안 걸리는 짧은 한글 이름은 사람 이름 이체로 보고
    // 여가 등 소비 카테고리가 아니라 기타로 분류한다.
    if (tx.source === 'bank' && /^[가-힣]{2,4}$/.test(String(tx.merchant || '').trim())) return '기타';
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

  // 표시 가맹점 우선순위: 상대방 이름이 적요성 코드보다 먼저다.
  var MERCHANT_PRIORITY = [
    '보낸분/받는분', '보낸분받는분', '받는분', '보낸분', '상대계좌예금주명', '예금주명', '거래상대', '상대방',
    '입금자명', '출금자명', '송금인', '수취인', '입금자', '출금자',
    '이용하신곳', '이용하신 곳', '사용하신곳',
    '기재내용',
    '가맹점명', '이용가맹점', '가맹점',
    '거래처명', '거래내용', '상호', '사용처', '거래처', '내용',
    '적요'
  ];

  // 가맹점 폴백 후보 열: 우선순위대로 훑어 구체적인 텍스트를 찾는다.
  var TEXT_COLUMN_KEYWORDS = MERCHANT_PRIORITY.concat([
    '송금메모', '거래메모', '메모', '비고', '상세내용'
  ]);

  var HEADER_KEYWORDS = {
    date: ['거래일자', '이용일자', '승인일자', '거래일시', '이용일시', '승인일시', '거래일', '이용일', '승인일', '날짜', '일자', 'date'],
    merchant: MERCHANT_PRIORITY,
    industry: ['가맹점정보', '가맹점업종', '업종명', '업종', '가맹점종류'],
    memo: ['송금메모', '기재내용', '거래내용', '적요', '거래메모', '메모', '비고', '상세내용'],
    withdrawal: ['출금액', '출금', '지급액', '지급', '찾으신금액', '인출액'],
    deposit: ['입금액', '입금', '맡기신금액', '수입액'],
    // 국내(원화) 금액을 해외(외화) 금액보다 우선한다.
    amount: ['국내이용금액', '국내금액', '이용금액', '승인금액', '거래금액', '결제금액', '사용금액', '금액', '합계금액'],
    approvalNo: ['승인번호', '승인no', '승인num'],
    // 카드 취소는 '상태' 열 표기로 판정한다. '결제방법'(일시불/할부)은 kind가 아니다.
    kind: ['상태', '거래구분', '구분', '취소여부', '매출구분', '승인구분', '거래종류', '입출금구분'],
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

  // 가맹점/텍스트 폴백으로 쓰면 안 되는 열 (고객명·카드명은 가맹점이 아니고,
  // 가맹점정보는 업종 분류용으로만 쓴다)
  var NON_MERCHANT_HEADERS = ['이용고객명', '고객명', '이용카드명', '카드명', '가맹점정보'];
  function isNonMerchantHeader(normCell) {
    return NON_MERCHANT_HEADERS.some(function (h) {
      return normCell.indexOf(normalizeText(h)) !== -1;
    });
  }

  function mapColumns(headerCells) {
    var normCells = headerCells.map(function (c) { return normalizeText(c); });
    var mapping = {};
    var used = {};

    function findByKeywords(keywords, exactOnly, skipCell) {
      var normKeywords = keywords.map(normalizeText);
      for (var k = 0; k < normKeywords.length; k++) {
        for (var i = 0; i < normCells.length; i++) {
          if (used[i] || !normCells[i]) continue;
          if (skipCell && skipCell(normCells[i])) continue;
          var match = exactOnly
            ? normCells[i] === normKeywords[k]
            : normCells[i].indexOf(normKeywords[k]) !== -1;
          if (match) return i;
        }
      }
      return -1;
    }

    // 가맹점은 열 순서가 아니라 키워드 우선순위로 고른다.
    // (적요 열이 앞에 있어도 보낸분/받는분·이용하신곳을 먼저 잡는다)
    var merchantIdx = findByKeywords(MERCHANT_PRIORITY, true, isNonMerchantHeader);
    if (merchantIdx === -1) merchantIdx = findByKeywords(MERCHANT_PRIORITY, false, isNonMerchantHeader);
    if (merchantIdx !== -1) { mapping.merchant = merchantIdx; used[merchantIdx] = true; }

    var order = ['approvalNo', 'date', 'withdrawal', 'deposit', 'amount', 'industry', 'memo', 'kind', 'balance', 'cardNo'];
    order.forEach(function (key) {
      // 해외(외화) 금액 열은 원화 금액으로 쓰지 않는다.
      var skipCell = key === 'amount'
        ? function (cell) { return cell.indexOf('해외') !== -1; }
        : null;
      var idx = findByKeywords(HEADER_KEYWORDS[key], true, skipCell);
      if (idx === -1) idx = findByKeywords(HEADER_KEYWORDS[key], false, skipCell);
      if (idx !== -1) { mapping[key] = idx; used[idx] = true; }
    });
    return mapping;
  }

  function detectSource(headerCells, mapping) {
    var joined = headerCells.map(normalizeText).join('|');
    var cardScore = 0, bankScore = 0;
    ['가맹점', '이용금액', '승인번호', '승인일자', '이용일자', '카드번호', '매출', '이용하신곳', '업종'].forEach(function (kw) {
      if (joined.indexOf(normalizeText(kw)) !== -1) cardScore++;
    });
    ['입금액', '출금액', '잔액', '적요', '거래후잔액', '보낸분', '받는분'].forEach(function (kw) {
      if (joined.indexOf(normalizeText(kw)) !== -1) bankScore++;
    });
    if (mapping.withdrawal != null || mapping.deposit != null) bankScore += 2;
    return cardScore > bankScore ? 'card' : 'bank';
  }

  // 헤더에서 텍스트 후보 열 인덱스를 우선순위 순서로 반환한다.
  function textColumnIndexes(headerCells) {
    var normCells = headerCells.map(function (c) { return normalizeText(c); });
    var indexes = [];
    function collect(exactOnly) {
      TEXT_COLUMN_KEYWORDS.forEach(function (kw) {
        var normKw = normalizeText(kw);
        for (var i = 0; i < normCells.length; i++) {
          if (!normCells[i] || indexes.indexOf(i) !== -1) continue;
          if (isNonMerchantHeader(normCells[i])) continue;
          var match = exactOnly ? normCells[i] === normKw : normCells[i].indexOf(normKw) !== -1;
          if (match) { indexes.push(i); break; }
        }
      });
    }
    collect(true);
    collect(false);
    return indexes;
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
      industry: fields.industry ? String(fields.industry).trim() : '',
      classifyText: fields.classifyText ? String(fields.classifyText).trim() : '',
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
      return { transactions: [], source: options.sourceHint || null, headerIndex: -1, mapping: {}, headers: [], skipped: rows.length, error: '헤더 행을 찾지 못했습니다. 날짜·금액 열이 있는 파일인지 확인해주세요.' };
    }
    var header = rows[headerIndex];
    var mapping = mapColumns(header);
    var textColumns = textColumnIndexes(header);
    var recognizedHeaders = header
      .map(function (c) { return String(c == null ? '' : c).trim(); })
      .filter(function (c) { return c !== ''; });
    var source = (options.sourceHint === 'bank' || options.sourceHint === 'card')
      ? options.sourceHint
      : detectSource(header, mapping);

    var raw = [];
    var skipped = 0;
    for (var i = headerIndex + 1; i < rows.length; i++) {
      var row = rows[i];
      var date = parseDate(row[mapping.date]);
      var industry = mapping.industry != null ? String(row[mapping.industry] || '').trim() : '';
      var memo = mapping.memo != null ? String(row[mapping.memo] || '').trim() : '';
      // 가맹점 폴백: 텍스트 후보 열을 우선순위대로 훑어
      // 구체적인 이름이 있으면 그걸, 없으면 비어 있지 않은 첫 값을 쓴다.
      // (상대방 열이 비어 '(내용 없음)'이 되거나 적요 코드만 남는 경우 방지)
      var merchant = '';
      var firstText = '';
      for (var t = 0; t < textColumns.length; t++) {
        var cellText = String(row[textColumns[t]] || '').trim();
        if (!cellText) continue;
        if (!firstText) firstText = cellText;
        if (!isGenericMerchant(cellText)) { merchant = cellText; break; }
      }
      if (!merchant) merchant = firstText;
      if (!date) { skipped++; continue; }
      if (/^(합계|총계|소계|total)/i.test(merchant.replace(/\s/g, ''))) { skipped++; continue; }

      var kind = mapping.kind != null ? String(row[mapping.kind] || '').trim() : '';
      var approvalNo = mapping.approvalNo != null ? String(row[mapping.approvalNo] || '').trim() : '';
      var isCancelKind = CANCEL_PATTERN.test(kind) || /^(y|yes|취소)$/i.test(kind);
      var classifyParts = [];
      var rowTexts = textColumns.map(function (idx) { return String(row[idx] || '').trim(); });
      [merchant, industry, memo, kind].concat(rowTexts).forEach(function (part) {
        if (part && classifyParts.indexOf(part) === -1) classifyParts.push(part);
      });
      var classifyText = classifyParts.join(' ');

      if (mapping.withdrawal != null || mapping.deposit != null) {
        var withdrawal = mapping.withdrawal != null ? Math.abs(parseAmount(row[mapping.withdrawal])) : 0;
        var deposit = mapping.deposit != null ? Math.abs(parseAmount(row[mapping.deposit])) : 0;
        if (withdrawal > 0) {
          raw.push({ source: source, date: date, merchant: merchant, type: 'expense', amount: withdrawal, approvalNo: approvalNo, kind: kind, industry: industry, classifyText: classifyText });
        }
        if (deposit > 0) {
          // 계좌 입금은 기본 수입이다. 적요/메모에 환불·취소 단어가 있어도
          // 승인번호 같은 짝지을 근거가 있을 때만 취소로 취급한다.
          var depositType = approvalNo && (CANCEL_PATTERN.test(classifyText) || isCancelKind) ? 'cancel' : 'income';
          raw.push({ source: source, date: date, merchant: merchant, type: depositType, amount: deposit, approvalNo: approvalNo, kind: kind, industry: industry, classifyText: classifyText });
        }
        if (withdrawal === 0 && deposit === 0) skipped++;
      } else if (mapping.amount != null) {
        var amount = parseAmount(row[mapping.amount]);
        if (amount === 0) { skipped++; continue; }
        var type;
        if (isCancelKind || CANCEL_PATTERN.test(classifyText) && source === 'card') {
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
        raw.push({ source: source, date: date, merchant: merchant, type: type, amount: Math.abs(amount), approvalNo: approvalNo, kind: kind, industry: industry, classifyText: classifyText });
      } else {
        skipped++;
      }
    }

    return {
      transactions: assignOccurrences(raw),
      source: source,
      headerIndex: headerIndex,
      mapping: mapping,
      headers: recognizedHeaders,
      skipped: skipped,
      error: null
    };
  }

  var GENERIC_MERCHANTS = [
    '체크카드', '전자금융', '자동이체', '타행이체', '당행이체', '이체', '출금', '입금',
    '카드결제', '신용카드', '체크', 'cms', '지로', '대체', '현금', 'atm', 'cd기',
    '오픈뱅킹출금', '오픈뱅킹입금', '오픈뱅킹', '내용없음', '체크카드출금', '카드출금', '승인', '일시불'
  ].map(normalizeMerchant);

  function isGenericMerchant(merchant) {
    var norm = normalizeMerchant(merchant);
    if (!norm) return true;
    if (GENERIC_MERCHANTS.indexOf(norm) !== -1 || /^[0-9]+$/.test(norm)) return true;
    // '오픈뱅킹출금', '전자금융이체' 같은 적요성 코드
    return /^(오픈뱅킹|체크카드|전자금융|자동이체|타행이체|당행이체)/.test(norm);
  }

  function isSpecificMerchant(merchant) {
    return !isGenericMerchant(merchant) && normalizeMerchant(merchant).length >= 2;
  }

  function mergeTransactions(existing, incoming) {
    var merged = (existing || []).slice();
    var seen = {};
    merged.forEach(function (tx) { seen[tx.fingerprint] = true; });
    var added = [];
    var duplicates = 0;
    var updatedCount = 0;
    var consumedIds = {};

    (incoming || []).forEach(function (tx) {
      if (seen[tx.fingerprint]) { duplicates++; return; }

      // 같은 거래인데 한쪽 가맹점만 적요성 코드인 경우:
      // 새 파일이 구체적이면 기존 거래를 교체하고, 반대면 중복으로 본다.
      // 초기화 없이 파일만 다시 넣어도 표시·분류가 고쳐지게 하기 위함이다.
      var candidate = null;
      for (var i = 0; i < merged.length; i++) {
        var old = merged[i];
        if (consumedIds[old.id]) continue;
        if (old.source !== tx.source || old.date !== tx.date || old.type !== tx.type || old.amount !== tx.amount) continue;
        if (old.approvalNo && tx.approvalNo && old.approvalNo !== tx.approvalNo) continue;
        var oldGeneric = isGenericMerchant(old.merchant);
        var newGeneric = isGenericMerchant(tx.merchant);
        if (oldGeneric === newGeneric) continue;
        candidate = { index: i, old: old, oldGeneric: oldGeneric };
        break;
      }

      if (candidate && candidate.oldGeneric && isSpecificMerchant(tx.merchant)) {
        var replaced = Object.assign({}, candidate.old, {
          merchant: tx.merchant,
          approvalNo: tx.approvalNo || candidate.old.approvalNo || '',
          kind: tx.kind || candidate.old.kind || '',
          industry: tx.industry || candidate.old.industry || '',
          classifyText: tx.classifyText || candidate.old.classifyText || '',
          fingerprint: tx.fingerprint,
          id: tx.id
        });
        merged[candidate.index] = replaced;
        consumedIds[replaced.id] = true;
        seen[tx.fingerprint] = true;
        updatedCount++;
        duplicates++;
        return;
      }
      if (candidate && !candidate.oldGeneric) {
        consumedIds[candidate.old.id] = true;
        duplicates++;
        return;
      }

      seen[tx.fingerprint] = true;
      added.push(tx);
      merged.push(tx);
    });

    return {
      merged: merged,
      added: added,
      addedCount: added.length,
      duplicateCount: duplicates,
      updatedCount: updatedCount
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
    /계좌\s*간\s*이체/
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
    // 사용자가 '본인 이체'로 지정한 입금 상대방 목록 (정규화된 이름 배열 또는 객체)
    var excludeIncomeFrom = {};
    var excludeList = Array.isArray(options.excludeIncomeFrom)
      ? options.excludeIncomeFrom
      : Object.keys(options.excludeIncomeFrom || {});
    excludeList.forEach(function (name) { excludeIncomeFrom[normalizeMerchant(name)] = true; });
    // 본인 이름: 상대방 이름에 포함된 입금은 본인 이체로 자동 제외한다.
    // 한 글자 이름은 부분 일치가 너무 넓어 제외 규칙으로 쓰지 않는다.
    var selfName = normalizeMerchant(options.selfName || '');
    if (selfName.length < 2) selfName = '';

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
        industry: tx.industry || '',
        classifyText: tx.classifyText || '',
        category: tx.type === 'income' ? '수입' : classifyTransaction(tx, userRules, options.keywordRules),
        excluded: null,
        excludedByUser: false,
        excludedBySelfName: false,
        remaining: tx.type === 'expense' ? tx.amount : 0,
        cancelledAmount: 0,
        allocations: [],
        unmatched: 0
      };
    });

    // 0) 본인 이체 입금 제외 (월급 계좌에서 옮겨온 돈 등).
    //    - 본인 이름이 상대방 이름에 포함되면 자동 제외한다.
    //      이름 뒤에 은행명 등이 붙어도 부분 일치로 잡는다.
    //    - 급여 표기가 있는 입금은 본인 이름이 있어도 제외하지 않는다.
    //    - 사용자가 거래 탭에서 지정한 상대방도 제외한다 (예외 처리용).
    //    지출은 건드리지 않는다.
    items.forEach(function (item) {
      if (item.type !== 'income') return;
      var merchantNorm = normalizeMerchant(item.merchant);
      var salaryLike = /급여|월급|상여|봉급|salary/i.test(
        item.merchant + ' ' + item.classifyText + ' ' + item.kind);
      if (selfName && !salaryLike && merchantNorm.indexOf(selfName) !== -1) {
        item.excluded = '본인 이체';
        item.excludedBySelfName = true;
      }
      if (excludeIncomeFrom[merchantNorm]) {
        item.excluded = '본인 이체';
        item.excludedByUser = true;
      }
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

    // 2-1) 같은 날 같은 금액의 계좌 입금+출금 쌍이고 양쪽 모두
    //      본인 이체 표기가 명확할 때만 본인 이동으로 제외한다.
    //      (급여 입금의 적요에 '이체'가 있어도 제외하지 않기 위함)
    var bankExpenses = items.filter(function (i) { return i.source === 'bank' && i.type === 'expense' && !i.excluded; });
    items.forEach(function (income) {
      if (income.source !== 'bank' || income.type !== 'income' || income.excluded) return;
      if (!matchesAny(SELF_TRANSFER_PATTERNS, income.merchant)) return;
      var pair = bankExpenses.filter(function (e) {
        return !e.excluded && e.amount === income.amount && e.date === income.date
          && matchesAny(SELF_TRANSFER_PATTERNS, e.merchant);
      })[0];
      if (pair) {
        income.excluded = '본인 이체';
        pair.excluded = '본인 이체';
      }
    });

    // 2-2) 계좌가 여러 개일 때 본인 계좌 간 이동 상쇄:
    //      월급 계좌 출금과 생활비 계좌 입금이 같은 금액·같은 상대방 이름으로
    //      하루 안에 찍히고 한쪽이라도 이체 표기가 있으면 양쪽 모두 제외한다.
    //      급여 입금(상대방이 회사)은 상대방 이름이 달라 짝지어지지 않는다.
    items.forEach(function (income) {
      if (income.source !== 'bank' || income.type !== 'income' || income.excluded) return;
      if (/급여|월급|상여/.test(income.merchant + ' ' + income.classifyText)) return;
      var pair = bankExpenses.filter(function (e) {
        if (e.excluded || e.amount !== income.amount) return false;
        if (dateDiffDays(e.date, income.date) > 1) return false;
        if (!merchantSimilar(e.merchant, income.merchant)) return false;
        var text = e.merchant + ' ' + e.classifyText + ' ' + income.merchant + ' ' + income.classifyText;
        return /이체|송금|입금/.test(text);
      })[0];
      if (pair) {
        income.excluded = '본인 이체';
        pair.excluded = '본인 이체';
      }
    });

    // 3) 체크카드 중복: 카드 지출과 같은 결제가 계좌 출금에도 있으면 계좌 쪽 제외.
    //    3-1) 가맹점 이름이 비슷한 경우를 먼저 짝짓는다.
    //    3-2) 계좌 쪽 가맹점이 비어 있거나 적요성 코드(체크카드·오픈뱅킹출금 등)이고
    //         카드 쪽 가맹점이 구체적이면, 이름이 달라도 같은 날짜(±2일)·같은 금액을
    //         건수만큼만 짝지어 계좌 쪽을 제외한다.
    var cardExpenses = items.filter(function (i) { return i.source === 'card' && i.type === 'expense'; });
    var usedCardIds = {};
    function pairBankCardDuplicate(bankItem, predicate) {
      var match = cardExpenses.filter(function (cardItem) {
        return !usedCardIds[cardItem.id]
          && cardItem.amount === bankItem.amount
          && dateDiffDays(cardItem.date, bankItem.date) <= 2
          && predicate(cardItem);
      })[0];
      if (match) {
        usedCardIds[match.id] = true;
        bankItem.excluded = '계좌·카드 중복';
        return true;
      }
      return false;
    }
    items.forEach(function (bankItem) {
      if (bankItem.source !== 'bank' || bankItem.type !== 'expense' || bankItem.excluded) return;
      pairBankCardDuplicate(bankItem, function (cardItem) {
        return merchantSimilar(cardItem.merchant, bankItem.merchant);
      });
    });
    items.forEach(function (bankItem) {
      if (bankItem.source !== 'bank' || bankItem.type !== 'expense' || bankItem.excluded) return;
      if (!isGenericMerchant(bankItem.merchant)) return;
      pairBankCardDuplicate(bankItem, function (cardItem) {
        return isSpecificMerchant(cardItem.merchant);
      });
    });

    // 3-3) 같은 계좌 거래가 열 매칭이 다른 파일로 두 번 들어온 경우:
    //      한쪽이 '(내용 없음)'이고 다른 쪽이 적요성 코드이며 날짜·금액이 같으면
    //      내용 없는 쪽을 건수만큼만 제외한다.
    var emptyBankExpenses = items.filter(function (i) {
      return i.source === 'bank' && i.type === 'expense' && !i.excluded
        && normalizeMerchant(i.merchant) === normalizeMerchant('(내용 없음)');
    });
    var usedPairIds = {};
    emptyBankExpenses.forEach(function (emptyItem) {
      var pair = items.filter(function (other) {
        return other !== emptyItem && !usedPairIds[other.id]
          && other.source === 'bank' && other.type === 'expense' && !other.excluded
          && other.amount === emptyItem.amount && other.date === emptyItem.date
          && isGenericMerchant(other.merchant)
          && normalizeMerchant(other.merchant) !== normalizeMerchant('(내용 없음)');
      })[0];
      if (pair) {
        usedPairIds[pair.id] = true;
        emptyItem.excluded = '계좌·카드 중복';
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

  function summarizeMonth(items, month, options) {
    options = options || {};
    // 월급 직접 설정: 파일에 없는 월급을 매달 수입에 자동 가산한다. 0/미입력이면 적용 안 함.
    var salary = Math.max(0, Math.round(options.salary || 0));
    var income = salary, expense = 0, expenseCount = 0, incomeCount = 0;
    var byCategory = {};
    var countByCategory = {};
    items.forEach(function (item) {
      if (item.excluded || item.month !== month) return;
      if (item.type === 'income') {
        income += item.amount;
        incomeCount++;
      } else if (item.type === 'expense' && item.remaining > 0) {
        expense += item.remaining;
        expenseCount++;
        byCategory[item.category] = (byCategory[item.category] || 0) + item.remaining;
        countByCategory[item.category] = (countByCategory[item.category] || 0) + 1;
      }
    });
    var categories = Object.keys(byCategory)
      .map(function (name) {
        return {
          name: name,
          amount: byCategory[name],
          count: countByCategory[name] || 0,
          ratio: expense > 0 ? byCategory[name] / expense : 0
        };
      })
      .sort(function (a, b) { return b.amount - a.amount; });
    return {
      month: month,
      income: income,
      salary: salary,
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


  // 전월 대비 비교: 지출 증감(금액·비율)과 카테고리별 증감을 한 번에 계산한다.
  // 전월 지출이 0이면 비율은 null (화면에서 '전월 데이터 없음'으로 표시).
  function compareMonths(items, month, options) {
    var current = summarizeMonth(items, month, options);
    var previous = summarizeMonth(items, prevMonth(month), options);
    var prevByName = {};
    previous.categories.forEach(function (c) { prevByName[c.name] = c; });
    var seen = {};
    var categories = current.categories.map(function (c) {
      seen[c.name] = true;
      var prev = prevByName[c.name];
      var prevAmount = prev ? prev.amount : 0;
      return {
        name: c.name, amount: c.amount, count: c.count, ratio: c.ratio,
        prevAmount: prevAmount, prevCount: prev ? prev.count : 0,
        diff: c.amount - prevAmount,
        diffRatio: prevAmount > 0 ? (c.amount - prevAmount) / prevAmount : null
      };
    });
    // 이번 달에 0원이 된 카테고리도 증감 표시를 위해 뒤에 붙인다.
    previous.categories.forEach(function (c) {
      if (seen[c.name]) return;
      categories.push({
        name: c.name, amount: 0, count: 0, ratio: 0,
        prevAmount: c.amount, prevCount: c.count,
        diff: -c.amount, diffRatio: c.amount > 0 ? -1 : null
      });
    });
    return {
      month: month,
      prevMonth: previous.month,
      current: current,
      previous: previous,
      expenseDiff: current.expense - previous.expense,
      expenseDiffRatio: previous.expense > 0
        ? (current.expense - previous.expense) / previous.expense : null,
      incomeDiff: current.income - previous.income,
      categories: categories
    };
  }

  // 최근 N개월 수입·지출 추이 (오래된 달 -> 최근 달 순).
  function monthlyTrend(items, endMonth, count, options) {
    var n = Math.max(1, Math.min(24, count || 6));
    var trend = [];
    for (var i = n - 1; i >= 0; i--) {
      var month = shiftMonth(endMonth, -i);
      var summary = summarizeMonth(items, month, options);
      // 거래가 전혀 없는 달은 설정 월급만으로 수입 막대가 뜨지 않게 0으로 둔다.
      var hasData = items.some(function (i) { return !i.excluded && i.month === month; });
      trend.push({
        month: month, income: hasData ? summary.income : 0, expense: summary.expense,
        balance: summary.balance, expenseCount: summary.expenseCount
      });
    }
    return trend;
  }

  function daysInMonth(month) {
    var y = parseInt(month.slice(0, 4), 10);
    var m = parseInt(month.slice(5, 7), 10);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  // 하루 평균 지출. 이번 달이면 오늘까지 지난 일수로, 지난 달이면 그 달 전체 일수로 나눈다.
  // today는 'YYYY-MM-DD' (테스트 주입용). 미래 달이면 평균 0.
  function dailyAverageExpense(expense, month, today) {
    var totalDays = daysInMonth(month);
    var days = totalDays;
    if (today && monthOf(today) === month) {
      days = Math.max(1, Math.min(totalDays, parseInt(today.slice(8, 10), 10) || 1));
    } else if (today && month > monthOf(today)) {
      days = 0;
    }
    return {
      expense: expense, days: days, totalDays: totalDays,
      average: days > 0 ? Math.round(expense / days) : 0
    };
  }

  // 예산 진행률. 예산 미설정(0 이하)이면 null.
  function budgetProgress(expense, budget) {
    var b = Math.max(0, Math.round(budget || 0));
    if (b <= 0) return null;
    return {
      budget: b, spent: expense, remaining: b - expense,
      ratio: expense / b, over: expense > b
    };
  }

  // 고정비·구독 요약: 후보 목록 + 월 평균 합계.
  function fixedCostSummary(items) {
    var candidates = fixedCostCandidates(items);
    var total = candidates.reduce(function (sum, f) { return sum + f.average; }, 0);
    return { candidates: candidates, count: candidates.length, totalMonthly: total };
  }

  // 가맹점 검색 일치 여부 (공백·대소문자 무시 부분 일치). 빈 검색어는 전부 일치.
  function matchesMerchantSearch(merchant, query) {
    var q = normalizeMerchant(query || '');
    if (!q) return true;
    return normalizeMerchant(merchant).indexOf(q) !== -1;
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
      { source: 'bank', date: '2026-12-14', merchant: '카드 결제대금', type: 'expense', amount: 412300 },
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
    CATEGORY_COLORS: CATEGORY_COLORS,
    normalizeText: normalizeText,
    normalizeMerchant: normalizeMerchant,
    parseAmount: parseAmount,
    parseDate: parseDate,
    monthOf: monthOf,
    prevMonth: prevMonth,
    shiftMonth: shiftMonth,
    classifyMerchant: classifyMerchant,
    isPersonTransfer: isPersonTransfer,
    classifyTransaction: classifyTransaction,
    tokenizeMerchantKeywords: tokenizeMerchantKeywords,
    matchKeywordRules: matchKeywordRules,
    keywordCandidates: keywordCandidates,
    isGenericMerchant: isGenericMerchant,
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
    compareMonths: compareMonths,
    monthlyTrend: monthlyTrend,
    daysInMonth: daysInMonth,
    dailyAverageExpense: dailyAverageExpense,
    budgetProgress: budgetProgress,
    fixedCostSummary: fixedCostSummary,
    matchesMerchantSearch: matchesMerchantSearch,
    monthlyChangeNotices: monthlyChangeNotices,
    sampleTransactions: sampleTransactions
  };
});
