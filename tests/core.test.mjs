import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../core.js');

function tx(fields) {
  return core.assignOccurrences(fields);
}

test('승인-취소-재승인 반복 시 최종 승인 1건만 지출로 남는다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-06', merchant: '무신사', type: 'expense', amount: 30000, approvalNo: 'A1' },
    { source: 'card', date: '2026-12-06', merchant: '무신사', type: 'cancel', amount: 30000, approvalNo: 'A1' },
    { source: 'card', date: '2026-12-07', merchant: '무신사', type: 'expense', amount: 30000, approvalNo: 'A2' },
    { source: 'card', date: '2026-12-08', merchant: '무신사', type: 'cancel', amount: 30000, approvalNo: 'A2' },
    { source: 'card', date: '2026-12-09', merchant: '무신사', type: 'expense', amount: 30000, approvalNo: 'A3' }
  ]));
  const summary = core.summarizeMonth(items, '2026-12');
  assert.equal(summary.expense, 30000);
  assert.equal(summary.expenseCount, 1);
});

test('승인번호가 없어도 가맹점+금액 FIFO로 상쇄한다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-01', merchant: '쿠팡', type: 'expense', amount: 10000 },
    { source: 'card', date: '2026-12-02', merchant: '쿠팡', type: 'expense', amount: 10000 },
    { source: 'card', date: '2026-12-03', merchant: '쿠팡', type: 'cancel', amount: 10000 }
  ]));
  const expenses = items.filter((i) => i.type === 'expense');
  assert.equal(expenses[0].remaining, 0);
  assert.equal(expenses[1].remaining, 10000);
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 10000);
});

test('부분 취소는 남은 금액만 지출로 계산한다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-12', merchant: '올리브영', type: 'expense', amount: 50000, approvalNo: 'B1' },
    { source: 'card', date: '2026-12-13', merchant: '올리브영', type: 'cancel', amount: 12000, approvalNo: 'B1' }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 38000);
});

test('12월 승인 1월 취소는 12월 지출에서 소급 차감된다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-28', merchant: '다이소', type: 'expense', amount: 15000, approvalNo: 'C1' },
    { source: 'card', date: '2027-01-03', merchant: '다이소', type: 'cancel', amount: 15000, approvalNo: 'C1' }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 0);
  assert.equal(core.summarizeMonth(items, '2027-01').expense, 0);
  const cancel = items.find((i) => i.type === 'cancel');
  assert.equal(cancel.allocations[0].month, '2026-12');
  assert.equal(cancel.unmatched, 0);
});

test('미매칭 취소는 별도로 표시된다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2027-01-05', merchant: '알수없는가게', type: 'cancel', amount: 9900 }
  ]));
  assert.equal(items[0].unmatched, 9900);
});

test('같은 파일 재가져오기 시 중복 0건 추가', () => {
  const rows = [
    ['거래일자', '적요', '출금액', '입금액', '잔액'],
    ['2026-12-01', '월세', '550,000', '', '1,000,000'],
    ['2026-12-25', '급여', '', '2,800,000', '3,800,000'],
    ['2026-12-15', 'GS25', '7,800', '', '3,792,200'],
    ['2026-12-15', 'GS25', '7,800', '', '3,784,400']
  ];
  const first = core.rowsToTransactions(rows);
  assert.equal(first.transactions.length, 4);
  const merged1 = core.mergeTransactions([], first.transactions);
  assert.equal(merged1.addedCount, 4);

  const second = core.rowsToTransactions(rows);
  const merged2 = core.mergeTransactions(merged1.merged, second.transactions);
  assert.equal(merged2.addedCount, 0);
  assert.equal(merged2.duplicateCount, 4);
});

test('계좌의 카드대금 출금은 지출에서 제외된다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-14', merchant: 'KB국민카드 결제대금', type: 'expense', amount: 412300 },
    { source: 'bank', date: '2026-12-05', merchant: '월세', type: 'expense', amount: 550000 }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 550000);
  assert.equal(items[0].excluded, '카드대금');
});

test('체크카드처럼 계좌+카드 양쪽에 있는 결제는 1건만 계산한다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-15', merchant: 'GS25 잠실본동점', type: 'expense', amount: 7800 },
    { source: 'bank', date: '2026-12-15', merchant: 'GS25 잠실본동점', type: 'expense', amount: 7800 }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 7800);
  assert.equal(items[1].excluded, '계좌·카드 중복');
});

test('본인 이체 키워드는 제외하되 일반 이체 지출은 남긴다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-03', merchant: '내계좌이체', type: 'expense', amount: 200000 },
    { source: 'bank', date: '2026-12-04', merchant: '홍길동 이체', type: 'expense', amount: 50000 }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 50000);
});

test('CSV 파싱: 따옴표 안 쉼표와 이스케이프 따옴표를 처리한다', () => {
  const csv = '거래일자,적요,출금액,입금액\n2026-12-01,"식당, 본점","12,000",\n2026-12-02,"카페 ""별""","6,100",\n';
  const rows = core.parseCSV(csv);
  assert.equal(rows[1][1], '식당, 본점');
  assert.equal(rows[2][1], '카페 "별"');
  const result = core.rowsToTransactions(rows);
  assert.equal(result.transactions.length, 2);
  assert.equal(result.transactions[0].amount, 12000);
});

test('헤더 탐지: 상단 안내 행을 건너뛰고 헤더를 찾는다', () => {
  const rows = [
    ['KB국민은행 거래내역 조회 결과'],
    ['조회기간: 2026-12-01 ~ 2026-12-31', '', '', ''],
    ['거래일자', '적요', '출금액', '입금액', '잔액'],
    ['2026.12.05', '월세', '550,000', '', '900,000'],
    ['2026.12.25', '급여', '', '2,800,000', '3,700,000'],
    ['합계', '', '550,000', '2,800,000', '']
  ];
  const result = core.rowsToTransactions(rows);
  assert.equal(result.headerIndex, 2);
  assert.equal(result.source, 'bank');
  assert.equal(result.transactions.length, 2);
  assert.equal(result.transactions[0].date, '2026-12-05');
  assert.equal(result.transactions[1].type, 'income');
});

test('카드 파일: 취소 구분과 음수 금액을 취소로 인식한다', () => {
  const rows = [
    ['이용일자', '이용가맹점', '이용금액', '승인번호', '거래구분'],
    ['2026-12-06', '무신사', '30,000', 'A1', '승인'],
    ['2026-12-06', '무신사', '30,000', 'A1', '승인취소'],
    ['2026-12-07', '쿠팡', '-5,000', 'A2', '']
  ];
  const result = core.rowsToTransactions(rows);
  assert.equal(result.source, 'card');
  assert.deepEqual(result.transactions.map((t) => t.type), ['expense', 'cancel', 'cancel']);
  const items = core.analyze(result.transactions);
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 0);
});

test('EUC-KR CSV 디코딩', () => {
  // "거래일자" in EUC-KR
  const eucKr = new Uint8Array([0xb0, 0xc5, 0xb7, 0xa1, 0xc0, 0xcf, 0xc0, 0xda]);
  assert.equal(core.decodeTextBuffer(eucKr), '거래일자');
});

test('취소 소급으로 지난달 합계가 바뀌면 변경 알림을 만든다', () => {
  const before = tx([
    { source: 'card', date: '2026-12-28', merchant: '다이소', type: 'expense', amount: 15000, approvalNo: 'C1' }
  ]);
  const after = before.concat(tx([
    { source: 'card', date: '2027-01-03', merchant: '다이소', type: 'cancel', amount: 15000, approvalNo: 'C1' }
  ]));
  const notices = core.monthlyChangeNotices(before, after);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].month, '2026-12');
  assert.equal(notices[0].diff, 15000);
});

test('카테고리 자동 분류와 사용자 규칙 우선 적용', () => {
  assert.equal(core.classifyMerchant('스타벅스 잠실점'), '카페');
  assert.equal(core.classifyMerchant('넷플릭스'), '구독');
  assert.equal(core.classifyMerchant('처음보는가게'), '미분류');
  const rules = { [core.normalizeMerchant('처음보는가게')]: '여가' };
  assert.equal(core.classifyMerchant('처음보는가게', rules), '여가');
});

test('고정비 후보: 같은 가맹점·비슷한 금액이 여러 달 반복되면 탐지', () => {
  const items = core.analyze(core.sampleTransactions());
  const fixed = core.fixedCostCandidates(items);
  const names = fixed.map((f) => f.merchant);
  assert.ok(names.includes('넷플릭스'));
  assert.ok(names.includes('월세'));
});

test('샘플 데이터 전체 분석이 오류 없이 동작한다', () => {
  const items = core.analyze(core.sampleTransactions());
  const dec = core.summarizeMonth(items, '2026-12');
  assert.equal(dec.income, 2800000);
  // 카드대금·본인 이체·체크카드 중복·취소 상쇄가 반영되어 있어야 한다
  const excludedReasons = items.filter((i) => i.excluded).map((i) => i.excluded);
  assert.ok(excludedReasons.includes('카드대금'));
  assert.ok(excludedReasons.includes('본인 이체'));
  assert.ok(excludedReasons.includes('계좌·카드 중복'));
  // 다이소 12월 승인분은 1월 취소로 12월에서 차감
  const daiso = items.find((i) => i.merchant === '다이소' && i.type === 'expense');
  assert.equal(daiso.remaining, 0);
});

test('계좌 양식: 적요보다 보낸분/받는분을 가맹점으로 잡고 분류한다', () => {
  const rows = [
    ['거래일시', '적요', '보낸분/받는분', '출금액', '입금액', '잔액', '송금메모', '거래점'],
    ['2026-12-03 12:30', '체크카드', '스타벅스 잠실점', '6,100', '', '900,000', '', '잠실'],
    ['2026-12-05 09:00', '자동이체', 'SK텔레콤', '55,000', '', '845,000', '통신요금', ''],
    ['2026-12-25 09:00', '급여', '회사', '', '2,800,000', '3,645,000', '', '']
  ];
  const result = core.rowsToTransactions(rows);
  assert.equal(result.source, 'bank');
  assert.equal(result.transactions[0].merchant, '스타벅스 잠실점');
  const items = core.analyze(result.transactions);
  assert.equal(items[0].category, '카페');
  assert.equal(items[1].category, '주거·통신');
  assert.equal(items[2].type, 'income');
});

test('카드 양식: 이용하신곳과 업종으로 분류한다', () => {
  const rows = [
    ['이용일자', '이용하신곳', '업종', '이용금액', '승인번호', '거래구분'],
    ['2026-12-06', '처음보는상호', '한식 음식점', '18,000', 'D1', '승인'],
    ['2026-12-07', '또다른상호', '온라인쇼핑', '42,000', 'D2', '승인'],
    ['2026-12-08', '세번째상호', '커피전문점', '5,500', 'D3', '승인']
  ];
  const result = core.rowsToTransactions(rows);
  assert.equal(result.source, 'card');
  assert.equal(result.transactions[0].merchant, '처음보는상호');
  assert.equal(result.transactions[0].industry, '한식 음식점');
  const items = core.analyze(result.transactions);
  assert.deepEqual(items.map((i) => i.category), ['식비', '쇼핑', '카페']);
});

test('재가져오기: 적요성 가맹점을 구체적인 상대방으로 교체 병합한다', () => {
  const oldRows = [
    ['거래일자', '적요', '출금액', '입금액', '잔액'],
    ['2026-12-03', '체크카드', '6,100', '', '900,000']
  ];
  const newRows = [
    ['거래일시', '적요', '보낸분/받는분', '출금액', '입금액', '잔액'],
    ['2026-12-03 12:30', '체크카드', '스타벅스 잠실점', '6,100', '', '900,000']
  ];
  const first = core.mergeTransactions([], core.rowsToTransactions(oldRows).transactions);
  assert.equal(first.merged[0].merchant, '체크카드');

  const second = core.mergeTransactions(first.merged, core.rowsToTransactions(newRows).transactions);
  assert.equal(second.addedCount, 0);
  assert.equal(second.updatedCount, 1);
  assert.equal(second.merged.length, 1);
  assert.equal(second.merged[0].merchant, '스타벅스 잠실점');
  assert.equal(core.analyze(second.merged)[0].category, '카페');

  // 새 파일을 또 넣어도 중복이 생기지 않는다
  const third = core.mergeTransactions(second.merged, core.rowsToTransactions(newRows).transactions);
  assert.equal(third.addedCount, 0);
  assert.equal(third.merged.length, 1);
});

test('계좌 양식: 입금액(원) 헤더와 빈 출금액 셀에서 수입을 잡는다', () => {
  const rows = [
    ['거래일시', '적요', '보낸분/받는분', '출금액(원)', '입금액(원)', '잔액(원)', '송금메모'],
    ['2026-12-25 09:00', '전자금융이체', '회사', '', '2,800,000', '3,700,000', '급여'],
    ['2026-12-05 09:00', '자동이체', '집주인', '550,000', '', '900,000', '월세']
  ];
  const result = core.rowsToTransactions(rows);
  assert.equal(result.source, 'bank');
  assert.equal(result.transactions.length, 2);
  assert.equal(result.transactions[0].type, 'income');
  assert.equal(result.transactions[0].amount, 2800000);
  const items = core.analyze(result.transactions);
  assert.equal(items[0].excluded, null);
  assert.equal(core.summarizeMonth(items, '2026-12').income, 2800000);
});

test('급여 입금은 같은 날 같은 금액 이체 지출이 있어도 제외되지 않는다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-25', merchant: '회사', type: 'income', amount: 2800000, classifyText: '회사 전자금융이체 급여' },
    { source: 'bank', date: '2026-12-25', merchant: '홍길동 이체', type: 'expense', amount: 2800000 }
  ]));
  assert.equal(items[0].excluded, null);
  assert.equal(core.summarizeMonth(items, '2026-12').income, 2800000);
});

test('본인 이체 쌍은 양쪽 모두 본인 표기가 명확할 때만 제외한다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-03', merchant: '내계좌이체', type: 'income', amount: 200000 },
    { source: 'bank', date: '2026-12-03', merchant: '내계좌이체', type: 'expense', amount: 200000 }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').income, 0);
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 0);
});

test('입금 메모에 환불 단어가 있어도 승인번호 근거 없으면 수입이다', () => {
  const rows = [
    ['거래일시', '적요', '보낸분/받는분', '출금액', '입금액', '잔액', '송금메모'],
    ['2026-12-10', '전자금융', '쇼핑몰', '', '30,000', '930,000', '환불'],
    ['2026-12-11', '전자금융', '회사', '', '100,000', '1,030,000', '취소 정산금']
  ];
  const result = core.rowsToTransactions(rows);
  assert.deepEqual(result.transactions.map((t) => t.type), ['income', 'income']);
  assert.equal(core.summarizeMonth(core.analyze(result.transactions), '2026-12').income, 130000);
});

test('입금에 승인번호와 취소 표기가 있으면 취소로 상쇄한다', () => {
  const rows = [
    ['거래일시', '적요', '보낸분/받는분', '출금액', '입금액', '잔액', '승인번호', '거래구분'],
    ['2026-12-10', '체크카드', '다이소', '15,000', '', '900,000', 'E1', '승인'],
    ['2026-12-12', '체크카드', '다이소', '', '15,000', '915,000', 'E1', '승인취소']
  ];
  const result = core.rowsToTransactions(rows);
  assert.deepEqual(result.transactions.map((t) => t.type), ['expense', 'cancel']);
  assert.equal(core.summarizeMonth(core.analyze(result.transactions), '2026-12').expense, 0);
});

test('같은 날짜·상대·금액 입금이 여러 건이어도 사라지지 않는다', () => {
  const rows = [
    ['거래일시', '적요', '보낸분/받는분', '출금액', '입금액', '잔액'],
    ['2026-12-20', '전자금융', '홍길동', '', '50,000', '950,000'],
    ['2026-12-20', '전자금융', '홍길동', '', '50,000', '1,000,000'],
    ['2026-12-20', '전자금융', '홍길동', '', '50,000', '1,050,000']
  ];
  const first = core.mergeTransactions([], core.rowsToTransactions(rows).transactions);
  assert.equal(first.addedCount, 3);
  assert.equal(core.summarizeMonth(core.analyze(first.merged), '2026-12').income, 150000);
  const second = core.mergeTransactions(first.merged, core.rowsToTransactions(rows).transactions);
  assert.equal(second.addedCount, 0);
  assert.equal(second.merged.length, 3);
});

test('오픈뱅킹 이체 입금은 본인 이체로 제외하지 않는다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-25', merchant: '오픈뱅킹이체', type: 'income', amount: 2800000 }
  ]));
  assert.equal(items[0].excluded, null);
  assert.equal(core.summarizeMonth(items, '2026-12').income, 2800000);
});

test('월급 계좌에서 생활비 계좌로 옮긴 돈은 양쪽 모두 본인 이체로 제외한다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-25', merchant: '회사명', classifyText: '급여', type: 'income', amount: 2800000 },
    { source: 'bank', date: '2026-12-26', merchant: '홍길동', classifyText: '타행이체', type: 'expense', amount: 1000000 },
    { source: 'bank', date: '2026-12-26', merchant: '홍길동', classifyText: '전자금융 입금', type: 'income', amount: 1000000 },
    { source: 'bank', date: '2026-12-27', merchant: '월세', type: 'expense', amount: 550000 }
  ]));
  const summary = core.summarizeMonth(items, '2026-12');
  assert.equal(summary.income, 2800000);
  assert.equal(summary.expense, 550000);
});

test('월급 직접 설정: 매달 수입에 가산되어 잔액·저축률에 반영된다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-05', merchant: '월세', type: 'expense', amount: 550000 },
    { source: 'bank', date: '2026-12-10', merchant: '이자', type: 'income', amount: 10000 }
  ]));
  const withSalary = core.summarizeMonth(items, '2026-12', { salary: 2500000 });
  assert.equal(withSalary.income, 2510000);
  assert.equal(withSalary.salary, 2500000);
  assert.equal(withSalary.balance, 2510000 - 550000);
  assert.ok(Math.abs(withSalary.savingsRate - (2510000 - 550000) / 2510000) < 1e-9);
  const noSalary = core.summarizeMonth(items, '2026-12');
  assert.equal(noSalary.income, 10000);
  assert.equal(noSalary.salary, 0);
  assert.equal(core.summarizeMonth(items, '2026-12', { salary: 0 }).income, 10000);
});

test('본인 이체 제외 상대방: 같은 상대방 입금은 전부 수입에서 빠진다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-01', merchant: '홍길동', classifyText: '전자금융 입금', type: 'income', amount: 1000000 },
    { source: 'bank', date: '2026-12-15', merchant: '홍길동', classifyText: '전자금융 입금', type: 'income', amount: 300000 },
    { source: 'bank', date: '2026-12-20', merchant: '친구', type: 'income', amount: 50000 },
    { source: 'bank', date: '2026-12-21', merchant: '홍길동', type: 'expense', amount: 20000 }
  ]), { excludeIncomeFrom: { [core.normalizeMerchant('홍길동')]: true } });
  const summary = core.summarizeMonth(items, '2026-12', { salary: 2500000 });
  assert.equal(summary.income, 2550000);
  assert.equal(summary.expense, 20000);
  const excluded = items.filter((i) => i.excludedByUser);
  assert.equal(excluded.length, 2);
  assert.ok(excluded.every((i) => i.excluded === '본인 이체'));
  // 해제하면 다시 수입에 잡힌다
  const restored = core.analyze(tx([
    { source: 'bank', date: '2026-12-01', merchant: '홍길동', type: 'income', amount: 1000000 }
  ]), { excludeIncomeFrom: {} });
  assert.equal(restored[0].excluded, null);
});

test('본인 이름 입금 자동 제외: 이름 뒤에 은행명이 붙어도 부분 일치로 잡는다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-11-01', merchant: '홍길동', classifyText: '전자금융 입금', type: 'income', amount: 1000000 },
    { source: 'bank', date: '2026-12-01', merchant: '홍길동 KB국민은행', classifyText: '타행이체', type: 'income', amount: 800000 },
    { source: 'bank', date: '2026-12-10', merchant: '김철수', type: 'income', amount: 50000 },
    { source: 'bank', date: '2026-12-11', merchant: '홍길동', type: 'expense', amount: 20000 }
  ]), { selfName: '홍길동' });
  // 과거·미래 거래 모두 제외되고, 타인 입금과 본인 이름 지출은 건드리지 않는다
  assert.equal(core.summarizeMonth(items, '2026-11').income, 0);
  assert.equal(core.summarizeMonth(items, '2026-12').income, 50000);
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 20000);
  const auto = items.filter((i) => i.excludedBySelfName);
  assert.equal(auto.length, 2);
  assert.ok(auto.every((i) => i.excluded === '본인 이체'));
});

test('본인 이름이 있어도 급여 표기 입금은 제외하지 않는다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-25', merchant: '홍길동', classifyText: '급여', type: 'income', amount: 2500000 },
    { source: 'bank', date: '2026-12-26', merchant: '회사명 홍길동', classifyText: '월급', type: 'income', amount: 100000 }
  ]), { selfName: '홍길동' });
  assert.ok(items.every((i) => i.excluded === null));
  assert.equal(core.summarizeMonth(items, '2026-12').income, 2600000);
  // 이름 미입력·한 글자면 자동 제외를 적용하지 않는다
  const noName = core.analyze(tx([
    { source: 'bank', date: '2026-12-01', merchant: '홍길동', type: 'income', amount: 1000000 }
  ]), { selfName: '' });
  assert.equal(noName[0].excluded, null);
  const shortName = core.analyze(tx([
    { source: 'bank', date: '2026-12-01', merchant: '홍길동', type: 'income', amount: 1000000 }
  ]), { selfName: '홍' });
  assert.equal(shortName[0].excluded, null);
});

test('가맹점 빈 셀 폴백: 다른 텍스트 열에서 구체적인 이름을 가져온다', () => {
  const rows = [
    ['거래일시', '적요', '보낸분/받는분', '송금메모', '출금액', '입금액', '잔액'],
    ['2026-12-22', '체크카드', '', '스타벅스 잠실점', '12,500', '', '900,000'],
    ['2026-12-22', '오픈뱅킹출금', '', '', '15,000', '', '885,000'],
    ['2026-12-23', '', '', '', '9,000', '', '876,000']
  ];
  const result = core.rowsToTransactions(rows);
  assert.equal(result.transactions[0].merchant, '스타벅스 잠실점');
  assert.equal(result.transactions[1].merchant, '오픈뱅킹출금');
  assert.equal(result.transactions[2].merchant, '(내용 없음)');
  assert.deepEqual(result.headers, ['거래일시', '적요', '보낸분/받는분', '송금메모', '출금액', '입금액', '잔액']);
});

test('헤더 변형: 거래처명·입금자명 열을 가맹점으로 인식한다', () => {
  const card = core.rowsToTransactions([
    ['이용일자', '거래처명', '이용금액', '승인번호'],
    ['2026-12-20', '다이소', '5,100', 'A9']
  ]);
  assert.equal(card.transactions[0].merchant, '다이소');
  const bank = core.rowsToTransactions([
    ['거래일시', '적요', '입금자명', '출금액', '입금액', '잔액'],
    ['2026-12-20', '전자금융', '김철수', '', '50,000', '950,000']
  ]);
  assert.equal(bank.transactions[0].merchant, '김철수');
  assert.equal(bank.transactions[0].type, 'income');
});

test('generic 가맹점 계좌·카드 중복 제외: 이름이 달라도 건수만큼만 짝짓는다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-22', merchant: '스타벅스 잠실점', type: 'expense', amount: 12500 },
    { source: 'bank', date: '2026-12-22', merchant: '체크카드', type: 'expense', amount: 12500 },
    { source: 'bank', date: '2026-12-22', merchant: '(내용 없음)', type: 'expense', amount: 12500 },
    { source: 'bank', date: '2026-12-23', merchant: '오픈뱅킹출금', type: 'expense', amount: 15000 },
    { source: 'card', date: '2026-12-23', merchant: '다이소', type: 'expense', amount: 15000 }
  ]));
  const summary = core.summarizeMonth(items, '2026-12');
  // 카드 2건만 지출로 남고, 짝 없는 계좌 1건은 그대로 남는다
  assert.equal(summary.expense, 12500 + 12500 + 15000);
  const excluded = items.filter((i) => i.excluded === '계좌·카드 중복');
  assert.equal(excluded.length, 2);
  assert.ok(excluded.every((i) => i.source === 'bank'));
});

test('같은 계좌 거래가 내용 없음+적요 코드 쌍으로 중복되면 내용 없는 쪽만 제외한다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-12-22', merchant: '(내용 없음)', type: 'expense', amount: 9000 },
    { source: 'bank', date: '2026-12-22', merchant: '체크카드', type: 'expense', amount: 9000 },
    { source: 'bank', date: '2026-12-22', merchant: '체크카드', type: 'expense', amount: 9000 }
  ]));
  assert.equal(core.summarizeMonth(items, '2026-12').expense, 18000);
});

const KB_BANK_ROWS = [
  ['조회기간', '2025.12.24 ~ 2026.12.23'],
  ['계좌번호', '000000-00-000000', '총잔액', '', '0'],
  ['예금종류', 'KB국민ONE통장', '출금가능금액', '', '0'],
  [],
  ['거래일시', '적요', '보낸분/받는분', '송금메모', '출금액', '입금액', '잔액', '거래점', '구분'],
  ['2026-12-22 12:30', '체크카드', '', '', '12,500', '', '900,000', '잠실', '출금'],
  ['2026-12-25 09:00', '급여', '회사명', '', '', '2,800,000', '3,700,000', '본점', '입금']
];

const KB_CARD_ROWS = [
  ['카드이용내역'],
  ['조회기간', '2025-12-23 ~ 2026-12-23'],
  ['카드번호', '전체', '', '', '', '', '', '이용구분', '일시불/할부'],
  ['정상/취소(건)', '국내', '0 / 0', '', '', '', '', '정상/취소(금액)', '국내', '0 / 0'],
  ['해외', '0 / 0', '', '', '', '', '', '', '해외', '0.00 / 0.00'],
  [],
  ['이용일', '이용시간', '이용고객명', '이용카드명', '이용하신곳', '국내이용금액(원)', '해외이용금액($)', '결제방법', '가맹점정보', '할인금액', '적립(예상)포인트리', '상태', '결제예정일', '승인번호'],
  ['2026-12-22', '12:30', '홍길동', 'KB체크카드', '스타벅스 잠실점', '12,500', '', '일시불', '커피전문점', '0', '10', '정상', '2027-01-14', 'A100'],
  ['2026-12-20', '18:00', '홍길동', 'KB체크카드', '무신사', '30,000', '', '일시불', '의류', '0', '0', '취소', '2027-01-14', 'A200'],
  ['2026-12-21', '10:00', '홍길동', 'KB체크카드', '해외상점', '', '25.50', '일시불', '쇼핑', '0', '0', '정상', '2027-01-14', 'A300']
];

test('KB 계좌 실제 열 구조: 안내 행을 건너뛰고 보낸분/받는분 빈 체크카드 행도 파싱한다', () => {
  const result = core.rowsToTransactions(KB_BANK_ROWS);
  assert.equal(result.source, 'bank');
  assert.equal(result.headerIndex, 4);
  assert.equal(result.transactions.length, 2);
  assert.equal(result.transactions[0].type, 'expense');
  assert.equal(result.transactions[0].merchant, '체크카드');
  assert.equal(result.transactions[1].type, 'income');
  assert.equal(result.transactions[1].merchant, '회사명');
});

test('KB 카드 실제 열 구조: 이용하신곳 가맹점, 상태 취소는 cancel, 해외 금액만 있는 행은 제외', () => {
  const result = core.rowsToTransactions(KB_CARD_ROWS);
  assert.equal(result.source, 'card');
  assert.equal(result.headerIndex, 6);
  assert.equal(result.transactions.length, 2);
  const [expense, cancel] = result.transactions;
  assert.equal(expense.merchant, '스타벅스 잠실점');
  assert.equal(expense.type, 'expense');
  assert.equal(expense.amount, 12500);
  assert.equal(expense.approvalNo, 'A100');
  assert.equal(expense.industry, '커피전문점');
  assert.equal(cancel.type, 'cancel');
  assert.equal(cancel.approvalNo, 'A200');
  assert.ok(!result.transactions.some((t) => t.merchant === '홍길동' || t.merchant === 'KB체크카드'));
});

test('KB 계좌+카드 합본: 계좌 generic 중복은 제외되고 카드 가맹점 기준으로 분류된다', () => {
  const bank = core.rowsToTransactions(KB_BANK_ROWS).transactions;
  const card = core.rowsToTransactions(KB_CARD_ROWS).transactions;
  const items = core.analyze(bank.concat(card));
  const summary = core.summarizeMonth(items, '2026-12');
  assert.equal(summary.income, 2800000);
  assert.equal(summary.expense, 12500);
  assert.equal(summary.categories[0].name, '카페');
  assert.equal(summary.categories[0].amount, 12500);
});

test('카테고리 집계에 결제 횟수가 포함된다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-02', merchant: '스타벅스', type: 'expense', amount: 6000 },
    { source: 'card', date: '2026-12-09', merchant: '스타벅스', type: 'expense', amount: 4000 },
    { source: 'card', date: '2026-12-10', merchant: '쿠팡', type: 'expense', amount: 30000 }
  ]));
  const summary = core.summarizeMonth(items, '2026-12');
  const cafe = summary.categories.find((c) => c.name === '카페');
  assert.equal(cafe.amount, 10000);
  assert.equal(cafe.count, 2);
  assert.equal(summary.expenseCount, 3);
});

test('전월 대비 증감: 금액·비율과 카테고리별 증감, 사라진 카테고리 포함', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-11-05', merchant: '스타벅스', type: 'expense', amount: 10000 },
    { source: 'card', date: '2026-11-06', merchant: '쿠팡', type: 'expense', amount: 20000 },
    { source: 'card', date: '2026-12-05', merchant: '스타벅스', type: 'expense', amount: 15000 },
    { source: 'card', date: '2026-12-07', merchant: '스타벅스', type: 'expense', amount: 5000 }
  ]));
  const cmp = core.compareMonths(items, '2026-12');
  assert.equal(cmp.prevMonth, '2026-11');
  assert.equal(cmp.expenseDiff, -10000);
  assert.equal(cmp.expenseDiffRatio, -1 / 3);
  const cafe = cmp.categories.find((c) => c.name === '카페');
  assert.equal(cafe.diff, 10000);
  assert.equal(cafe.diffRatio, 1);
  assert.equal(cafe.count, 2);
  assert.equal(cafe.prevCount, 1);
  const shopping = cmp.categories.find((c) => c.name === '쇼핑');
  assert.equal(shopping.amount, 0);
  assert.equal(shopping.diff, -20000);
  assert.equal(shopping.diffRatio, -1);
});

test('전월 지출이 없으면 증감 비율은 null이다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-05', merchant: '스타벅스', type: 'expense', amount: 6000 }
  ]));
  const cmp = core.compareMonths(items, '2026-12');
  assert.equal(cmp.expenseDiff, 6000);
  assert.equal(cmp.expenseDiffRatio, null);
  assert.equal(cmp.categories[0].diffRatio, null);
});

test('월별 추이는 최근 6개월을 오래된 순으로, 연도 경계를 넘어 계산한다', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-11-25', merchant: '급여', type: 'income', amount: 1000000 },
    { source: 'card', date: '2026-12-05', merchant: '쿠팡', type: 'expense', amount: 50000 },
    { source: 'card', date: '2027-01-05', merchant: '쿠팡', type: 'expense', amount: 30000 }
  ]));
  const trend = core.monthlyTrend(items, '2027-01', 6, { salary: 2000000 });
  assert.equal(trend.length, 6);
  assert.equal(trend[0].month, '2026-08');
  assert.equal(trend[5].month, '2027-01');
  assert.equal(trend[3].month, '2026-11');
  assert.equal(trend[3].income, 3000000); // 설정 월급 + 급여 입금
  assert.equal(trend[4].expense, 50000);
  assert.equal(trend[5].balance, 2000000 - 30000);
});

test('하루 평균 지출: 이번 달은 지난 일수, 지난 달은 전체 일수로 나눈다', () => {
  const current = core.dailyAverageExpense(230000, '2026-12', '2026-12-23');
  assert.equal(current.days, 23);
  assert.equal(current.average, 10000);
  const past = core.dailyAverageExpense(310000, '2026-10', '2026-12-23');
  assert.equal(past.days, 31);
  assert.equal(past.average, 10000);
  const feb = core.dailyAverageExpense(280000, '2027-02', '2027-03-01');
  assert.equal(feb.totalDays, 28);
  assert.equal(feb.average, 10000);
  const future = core.dailyAverageExpense(10000, '2027-05', '2026-12-23');
  assert.equal(future.average, 0);
});

test('예산 진행률: 남은 예산·초과 판정, 미설정이면 null', () => {
  const ok = core.budgetProgress(750000, 1000000);
  assert.equal(ok.remaining, 250000);
  assert.equal(ok.ratio, 0.75);
  assert.equal(ok.over, false);
  const over = core.budgetProgress(1200000, 1000000);
  assert.equal(over.remaining, -200000);
  assert.equal(over.over, true);
  assert.equal(core.budgetProgress(10000, 0), null);
});

test('고정비 요약: 반복 가맹점 월 평균 합계', () => {
  const items = core.analyze(tx([
    { source: 'bank', date: '2026-11-05', merchant: '월세', type: 'expense', amount: 550000 },
    { source: 'bank', date: '2026-12-05', merchant: '월세', type: 'expense', amount: 550000 },
    { source: 'card', date: '2026-11-10', merchant: '넷플릭스', type: 'expense', amount: 13500 },
    { source: 'card', date: '2026-12-10', merchant: '넷플릭스', type: 'expense', amount: 13500 },
    { source: 'card', date: '2026-12-11', merchant: '쿠팡', type: 'expense', amount: 99000 }
  ]));
  const fixed = core.fixedCostSummary(items);
  assert.equal(fixed.count, 2);
  assert.equal(fixed.totalMonthly, 563500);
});

test('가맹점 검색은 공백·대소문자를 무시한 부분 일치다', () => {
  assert.equal(core.matchesMerchantSearch('스타벅스 잠실점', '스타 벅스'), true);
  assert.equal(core.matchesMerchantSearch('GS25 잠실본동점', 'gs25'), true);
  assert.equal(core.matchesMerchantSearch('쿠팡', '배민'), false);
  assert.equal(core.matchesMerchantSearch('쿠팡', ''), true);
});

test('월별 추이에서 거래 없는 달은 설정 월급이 있어도 수입 0으로 표시한다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-05', merchant: '쿠팡', type: 'expense', amount: 50000 }
  ]));
  const trend = core.monthlyTrend(items, '2026-12', 6, { salary: 2000000 });
  assert.equal(trend[0].income, 0);
  assert.equal(trend[5].income, 2000000);
});

test('편의점 한글 브랜드와 음식 키워드는 식비로 자동 분류된다', () => {
  for (const m of ['씨유잠실무지개점', '지에스25논현점', '세븐일레븐역삼점', '미니스톱서초점',
    '가츠엔소바', '논현동빨간떡볶이', '할매국밥', '스시로초밥', '마라탕집', '동네돈가스',
    '족발야시장', '감자탕전문점', '수제비집', '닭갈비명가']) {
    assert.equal(core.classifyMerchant(m), '식비', m);
  }
});

test('노래연습장·피씨방 등 여가 키워드는 여가로 자동 분류된다', () => {
  for (const m of ['슈퍼스타코인노래연습장논현점', '동네노래방', '피씨방천국', '만화카페놀숲',
    '클라이밍짐', '스크린골프존', '방탈출카페', '보드게임카페', '헬스장']) {
    assert.equal(core.classifyMerchant(m), '여가', m);
  }
});

test('마스킹된 사람 이름 이체는 기타로 자동 분류된다', () => {
  for (const m of ['토스 김*수', '토스박*연', '카카오페이 이*희', '네이버페이 최*민', '김*수', '토스 홍길동']) {
    assert.equal(core.classifyMerchant(m), '기타', m);
    assert.equal(core.isPersonTransfer(m), true, m);
  }
  // 결제 사업자 표기는 사람 이체가 아니며 기존 규칙을 따른다
  assert.equal(core.isPersonTransfer('토스페이먼츠'), false);
  assert.equal(core.classifyMerchant('토스페이먼츠'), '기타');
  assert.equal(core.isPersonTransfer('토스페이'), false);
  // 기존 분류 우선순위 유지
  assert.equal(core.classifyMerchant('스타벅스 잠실점'), '카페');
  assert.equal(core.classifyMerchant('쿠팡'), '쇼핑');
  assert.equal(core.classifyMerchant('처음보는가게'), '미분류');
});

test('계좌이체 사람 이름은 여가가 아니라 기타로 분류된다', () => {
  const tx = (merchant, source) => ({ merchant, source, industry: '', classifyText: '' });
  assert.equal(core.classifyTransaction(tx('홍길동', 'bank')), '기타');
  assert.equal(core.classifyTransaction(tx('김철수', 'bank')), '기타');
  // 카드 가맹점의 짧은 이름은 기존처럼 미분류로 남는다
  assert.equal(core.classifyTransaction(tx('홍길동', 'card')), '미분류');
  // 규칙에 걸리는 계좌 거래는 기존 카테고리 유지
  assert.equal(core.classifyTransaction(tx('교보문고', 'bank')), '여가');
});

test('미분류 키워드 후보: 빈도 2건 이상, 제외 토큰은 빼고 빈도순', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-01', merchant: '논현동 빨간떡볶이', type: 'expense', amount: 12000 },
    { source: 'card', date: '2026-12-03', merchant: '신사동 매운떡볶이', type: 'expense', amount: 11000 },
    { source: 'card', date: '2026-12-05', merchant: '주식회사 행복상회 잠실점', type: 'expense', amount: 9000 },
    { source: 'card', date: '2026-12-06', merchant: '행복상회 (강남점) 2호점', type: 'expense', amount: 8000 },
    { source: 'card', date: '2026-12-07', merchant: '한번만나오는가게', type: 'expense', amount: 7000 }
  ]));
  // 떡볶이는 기본 규칙으로 식비 분류되므로, 규칙 없는 키워드로 후보를 확인한다
  const candidates = core.keywordCandidates(items, {});
  const keywords = candidates.map((c) => c.keyword);
  assert.ok(keywords.includes('행복상회'), keywords.join(','));
  assert.ok(!keywords.includes('주식회사'));
  assert.ok(!keywords.includes('잠실'));
  assert.ok(!keywords.includes('한번만나오는가게'));
  const happy = candidates.find((c) => c.keyword === '행복상회');
  assert.equal(happy.count, 2);
  assert.equal(happy.merchantCount, 2);
});

test('키워드 후보 토큰화: 괄호·숫자·지점 접미사·지역 토큰 제외', () => {
  assert.deepEqual(core.tokenizeMerchantKeywords('주식회사 행복상회 (잠실점)'), ['행복상회']);
  assert.deepEqual(core.tokenizeMerchantKeywords('논현동 빨간떡볶이 2호점'), ['빨간떡볶이']);
  assert.deepEqual(core.tokenizeMerchantKeywords('가게 123'), ['가게']);
  assert.deepEqual(core.tokenizeMerchantKeywords('서울 강남지점'), []);
});

test('키워드 규칙 우선순위: 가맹점 정확 규칙 > 키워드 규칙 > 기본 규칙', () => {
  const keywordRules = { '행복': '여가', '스타벅스': '쇼핑' };
  // 키워드 규칙이 기본 규칙(카페)보다 우선
  assert.equal(core.classifyMerchant('스타벅스 잠실점', {}, '', keywordRules), '쇼핑');
  // 가맹점 정확 규칙이 키워드 규칙보다 우선
  const exact = {};
  exact[core.normalizeMerchant('스타벅스 잠실점')] = '식비';
  assert.equal(core.classifyMerchant('스타벅스 잠실점', exact, '', keywordRules), '식비');
  // 키워드 포함 가맹점 자동 분류 (analyze 경유)
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-01', merchant: '행복상회 본점', type: 'expense', amount: 9000 },
    { source: 'card', date: '2026-12-02', merchant: '행복마트', type: 'expense', amount: 8000 }
  ]), { keywordRules });
  assert.equal(items[0].category, '여가');
  assert.equal(items[1].category, '여가');
  // 긴 키워드가 먼저 적용된다
  assert.equal(core.matchKeywordRules('행복상회', { '행복': '여가', '행복상회': '쇼핑' }), '쇼핑');
});

test('건너뛴 키워드와 이미 규칙 있는 키워드는 후보에서 제외된다', () => {
  const items = core.analyze(tx([
    { source: 'card', date: '2026-12-01', merchant: '행복상회', type: 'expense', amount: 9000 },
    { source: 'card', date: '2026-12-02', merchant: '행복상회', type: 'expense', amount: 8000 },
    { source: 'card', date: '2026-12-03', merchant: '즐거운상회', type: 'expense', amount: 7000 },
    { source: 'card', date: '2026-12-04', merchant: '즐거운상회', type: 'expense', amount: 6000 }
  ]));
  const all = core.keywordCandidates(items, {}).map((c) => c.keyword);
  assert.ok(all.includes('행복상회') && all.includes('즐거운상회'));
  const afterDismiss = core.keywordCandidates(items, { dismissed: ['행복상회'] }).map((c) => c.keyword);
  assert.ok(!afterDismiss.includes('행복상회'));
  assert.ok(afterDismiss.includes('즐거운상회'));
  const afterRule = core.keywordCandidates(items, { keywordRules: { '즐거운상회': '쇼핑' } }).map((c) => c.keyword);
  assert.ok(!afterRule.includes('즐거운상회'));
});
