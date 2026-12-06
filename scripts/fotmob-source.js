import { load } from 'cheerio';
import { chromium } from 'playwright';

const ORIGIN = 'https://www.fotmob.com';
const TIMEOUT = 20000;
let browserPromise;
let activePages = 0;

export async function fetchFotmobSchedule(dateStr) {
  const date = dateStr.replace(/-/g, '');
  activePages += 1;
  let page;
  try {
    browserPromise ??= chromium.launch({ channel: process.env.FOTMOB_BROWSER_CHANNEL, timeout: TIMEOUT });
    const browser = await browserPromise;
    page = await browser.newPage({ locale: 'en-US', timezoneId: 'Asia/Seoul' });

    // 공개 일정 페이지가 날짜별로 요청하는 응답을 사용한다.
    const [response] = await Promise.all([
      page.waitForResponse(res => {
        const url = new URL(res.url());
        return url.origin === ORIGIN && url.pathname === '/api/data/matches'
          && url.searchParams.get('date') === date
          && url.searchParams.get('timezone') === 'Asia/Seoul';
      }, { timeout: TIMEOUT }),
      page.goto(`${ORIGIN}/?date=${date}`, { waitUntil: 'domcontentloaded', timeout: TIMEOUT }),
    ]);
    if (!response.ok()) throw new Error(`일정 응답 HTTP ${response.status()}`);
    const data = await response.json();
    if (!Array.isArray(data?.leagues)) throw new Error('일정 응답에서 leagues 배열을 찾을 수 없습니다.');
    return data.leagues;
  } finally {
    await page?.close().catch(() => {});
    activePages -= 1;
    if (activePages === 0) {
      const closingBrowser = browserPromise;
      browserPromise = undefined;
      await closingBrowser?.then(browser => browser.close()).catch(() => {});
    }
  }
}

export async function fetchFotmobMatchPage(matchId) {
  const response = await fetch(`${ORIGIN}/match/${encodeURIComponent(matchId)}`, {
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw new Error(`경기 페이지 HTTP ${response.status}`);

  const $ = load(await response.text());
  const raw = $('#__NEXT_DATA__').text();
  if (!raw) throw new Error('공개 경기 페이지에서 경기 데이터를 찾을 수 없습니다.');
  const props = JSON.parse(raw).props?.pageProps;
  if (String(props?.general?.matchId) !== String(matchId) || !props?.content) {
    throw new Error('공개 경기 페이지의 경기 ID 또는 상세 데이터가 올바르지 않습니다.');
  }
  return props;
}
