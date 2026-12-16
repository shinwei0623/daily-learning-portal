import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { isStillOpen, taipeiISODate, visibleEvents } from '../src/lib/recent-events.mjs';

const root = path.resolve(import.meta.dirname, '..');
const eventsDoc = JSON.parse(readFileSync(path.join(root, 'src/data/events.json'), 'utf8'));
const topicsDoc = JSON.parse(readFileSync(path.join(root, 'src/data/yilan-topics.json'), 'utf8'));
const page = readFileSync(path.join(root, 'src/pages/yilan/[date]/index.astro'), 'utf8');
const printPage = readFileSync(path.join(root, 'src/pages/yilan/[date]/print.astro'), 'utf8');
const component = readFileSync(path.join(root, 'src/components/RecentEvents.astro'), 'utf8');
const css = readFileSync(path.join(root, 'src/styles/global.css'), 'utf8');
const pdf = readFileSync(path.join(root, 'scripts/make-pdf.py'), 'utf8');
const schoolMarks = /宜蘭高中|員生合作社|ylsh|shinwei0623/i;

const toucheng = {
  id: 'toucheng-touwei',
  title_hint: '頭城與頭圍',
  used_on: ['2026-12-11'],
};

function show(today, pageDate, events = eventsDoc.events, topics = topicsDoc.topics) {
  return visibleEvents({ events, topics, pageDate, today });
}

function plainText(value) {
  return JSON.stringify(value);
}

describe('近期活動', () => {
  it('李望洋特展寫明日期、地點與縣史館連結，而且沒有掛到頭城篇', () => {
    const event = eventsDoc.events.find((item) => item.id === 'li-wangyang-wanminyi');
    assert.ok(event);
    assert.equal(event.title, '《知州大人李望洋與萬民衣》特展');
    assert.match(event.location, /宜蘭縣史館/);
    assert.match(event.schedule, /週二至週日/);
    assert.match(event.schedule, /9:00–17:00/);
    assert.match(event.schedule, /不用預約/);
    assert.equal(event.endDate, '2027-12-31');
    assert.equal(event.url, 'https://yihistory.e-land.gov.tw/cp.aspx?n=15051');
    assert.equal(event.relatedTopic, null);
    assert.equal(event.lines[0].endDate, '2027-01-17');
    assert.match(event.lines[0].text, /萬民衣原件/);
    assert.doesNotMatch(plainText(eventsDoc), /誥命原件/);
    assert.equal(schoolMarks.test(plainText(eventsDoc)), false);
    assert.equal(schoolMarks.test(component), false);

    const onToucheng = show('2026-12-16', '2026-12-11');
    const onCity = show('2026-12-16', '2026-12-14');
    const onToday = show('2026-12-16', '2026-12-16');
    assert.equal(onToucheng.length, 1);
    assert.equal(onCity.length, 1);
    assert.equal(onToday.length, 1);
    assert.equal(onToday[0].topicLink, null);
    assert.equal(onToucheng[0].topicLink, null);
  });

  it('超過結束日期就整筆隱藏；萬民衣原件那一行在 2027-01-18 以後消失', () => {
    assert.equal(isStillOpen('2027-01-17', '2027-01-17'), true);
    assert.equal(isStillOpen('2027-01-18', '2027-01-17'), false);

    const lastGarmentDay = show('2027-01-17', '2026-12-16');
    assert.equal(lastGarmentDay.length, 1);
    assert.equal(lastGarmentDay[0].lines.length, 1);
    assert.match(lastGarmentDay[0].lines[0].text, /萬民衣原件/);

    const afterGarment = show('2027-01-18', '2026-12-16');
    assert.equal(afterGarment.length, 1);
    assert.equal(afterGarment[0].title, '《知州大人李望洋與萬民衣》特展');
    assert.equal(afterGarment[0].lines.length, 0);
    assert.equal(afterGarment[0].url, 'https://yihistory.e-land.gov.tw/cp.aspx?n=15051');

    assert.equal(show('2027-12-31', '2027-12-31').length, 1);
    assert.equal(show('2028-01-01', '2026-12-16').length, 0);
    assert.equal(show('2028-01-01', '2028-01-01').length, 0);
  });

  it('有指定主題時只出現在該主題的見聞頁，並連回最相關的那一天', () => {
    const events = [
      {
        id: 'sample-topic-event',
        title: '範例活動',
        location: '宜蘭縣史館',
        schedule: '展期至 2027 年 12 月。',
        endDate: '2027-12-31',
        url: 'https://yihistory.e-land.gov.tw/cp.aspx?n=15051',
        sourceLabel: '宜蘭縣史館特展介紹',
        relatedTopic: { id: 'toucheng-touwei', date: '2026-12-11' },
        lines: [{ text: '範例句子。', endDate: '2027-01-17' }],
      },
    ];
    const topics = [toucheng];
    const matched = show('2026-12-16', '2026-12-11', events, topics);
    const otherDay = show('2026-12-16', '2026-12-16', events, topics);
    assert.equal(matched.length, 1);
    assert.deepEqual(matched[0].topicLink, {
      id: 'toucheng-touwei',
      date: '2026-12-11',
      label: '頭城與頭圍',
    });
    assert.equal(otherDay.length, 0);
    assert.throws(
      () => show('2026-12-16', '2026-12-11', [
        { ...events[0], relatedTopic: { id: 'missing-topic', date: '2026-12-11' } },
      ], topics),
      /找不到主題/,
    );
  });

  it('見聞頁底部會顯示，列印版與 PDF 不收入，Charming 建置不會多出學校字樣', () => {
    assert.match(page, /RecentEvents/);
    assert.match(page, /pageDate=\{data\.date\}/);
    assert.match(component, /近期活動/);
    assert.match(component, /class="recent-events no-print"/);
    assert.match(component, /Asia\/Taipei/);
    assert.match(component, /data-event-end/);
    assert.match(css, /\.recent-events/);
    assert.match(css, /@media print[\s\S]*\.recent-events/);
    assert.doesNotMatch(printPage, /RecentEvents|近期活動|events\.json/);
    assert.doesNotMatch(pdf, /events\.json|近期活動/);
    assert.equal(schoolMarks.test(plainText(eventsDoc) + component + readFileSync(path.join(root, 'src/lib/recent-events.mjs'), 'utf8')), false);
    assert.equal(taipeiISODate(new Date('2027-01-17T16:30:00.000Z')), '2027-01-18');
    assert.equal(taipeiISODate(new Date('2027-01-17T15:30:00.000Z')), '2027-01-17');
  });
});
