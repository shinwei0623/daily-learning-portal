import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_ATTEMPTS,
  TRANSIENT_BACKOFF_MS,
  SkipModelError,
  isContentValidationError,
  isRetryableRequestError,
  retryContent,
  retryTransient,
} from './llm-retry.mjs';

describe('暫時性錯誤', () => {
  it('503、429、逾時與斷線要重試，400 與模型不存在不要', () => {
    assert.equal(isRetryableRequestError(new Error('Gemini 503 (gemini-3.8-flash): unavailable')), true);
    assert.equal(isRetryableRequestError(new Error('Gemini 429 (gemini-3.8-flash): slow down')), true);
    assert.equal(isRetryableRequestError(new Error('OpenAI 504: gateway')), true);
    assert.equal(isRetryableRequestError(new Error('Gemini 400 (gemini-3.8-flash): bad request')), false);
    const timeout = new Error('The operation was aborted due to timeout');
    timeout.name = 'TimeoutError';
    assert.equal(isRetryableRequestError(timeout), true);
    const aborted = new Error('The operation was aborted');
    aborted.name = 'AbortError';
    assert.equal(isRetryableRequestError(aborted), true);
    const fetchFailed = new TypeError('fetch failed');
    fetchFailed.cause = Object.assign(new Error('connect timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' });
    assert.equal(isRetryableRequestError(fetchFailed), true);
    assert.equal(isRetryableRequestError(new SkipModelError('Gemini 404 (missing): not found')), false);
  });

  it('退避至少四次，而且一次比一次久', () => {
    assert.ok(TRANSIENT_BACKOFF_MS.length >= 4);
    assert.equal(TRANSIENT_BACKOFF_MS[0], 0);
    for (let i = 1; i < TRANSIENT_BACKOFF_MS.length; i++) {
      assert.ok(TRANSIENT_BACKOFF_MS[i] > TRANSIENT_BACKOFF_MS[i - 1]);
    }
  });

  it('503 會依退避重打，400 立刻停止，第二次成功就回來', async () => {
    const slept = [];
    let calls = 0;
    await assert.rejects(
      () => retryTransient(async () => {
        calls += 1;
        throw new Error('Gemini 503 (m): unavailable');
      }, { sleep: async (ms) => { slept.push(ms); }, label: 'Gemini m' }),
      /Gemini 503/,
    );
    assert.equal(calls, TRANSIENT_BACKOFF_MS.length);
    assert.deepEqual(slept, TRANSIENT_BACKOFF_MS.filter((ms) => ms > 0));

    let badCalls = 0;
    await assert.rejects(
      () => retryTransient(async () => {
        badCalls += 1;
        throw new Error('Gemini 400 (m): bad');
      }, { sleep: async () => { throw new Error('不該等待'); }, label: 'Gemini m' }),
      /Gemini 400/,
    );
    assert.equal(badCalls, 1);

    let tries = 0;
    const value = await retryTransient(async () => {
      tries += 1;
      if (tries === 1) {
        const err = new Error('Gemini 429 (m): slow');
        err.retryAfterMs = 20_000;
        throw err;
      }
      return 'ok';
    }, { sleep: async () => {}, label: 'Gemini m' });
    assert.equal(value, 'ok');
    assert.equal(tries, 2);
  });

  it('Retry-After 比排程更久時，下一次至少等那麼久', async () => {
    const slept = [];
    let tries = 0;
    await retryTransient(async () => {
      tries += 1;
      if (tries === 1) {
        const err = new Error('Gemini 429 (m): slow');
        err.retryAfterMs = 30_000;
        throw err;
      }
      return 'ok';
    }, {
      delays: [0, 15_000],
      sleep: async (ms) => { slept.push(ms); },
      label: 'Gemini m',
    });
    assert.deepEqual(slept, [30_000]);
  });
});

describe('內容檢查失敗後重寫', () => {
  it('字數不足會重寫，503 不會在這一層再乘一輪', async () => {
    assert.equal(isContentValidationError(new Error('senior #1 字數 67，應介於 80–130')), true);
    assert.equal(isContentValidationError(new Error('宜蘭正文 340 字，超過 300')), true);
    assert.equal(isContentValidationError(new SyntaxError('Unexpected token')), true);
    assert.equal(isContentValidationError(new Error('Gemini 503 (m): unavailable')), false);
    assert.equal(isContentValidationError(new Error('Gemini 沒有回傳文字（m）')), true);
    assert.equal(CONTENT_ATTEMPTS >= 4, true);

    let calls = 0;
    const text = await retryContent(async () => {
      calls += 1;
      if (calls < 3) throw new Error('senior #1 字數 67，應介於 80–130');
      return 'story';
    }, { attempts: CONTENT_ATTEMPTS, label: 'senior 英語' });
    assert.equal(text, 'story');
    assert.equal(calls, 3);

    let httpCalls = 0;
    await assert.rejects(
      () => retryContent(async () => {
        httpCalls += 1;
        throw new Error('Gemini 503 (m): unavailable');
      }, { attempts: CONTENT_ATTEMPTS, label: 'senior 英語' }),
      /Gemini 503/,
    );
    assert.equal(httpCalls, 1);
  });

  it('每次都不合格時，到上限才失敗', async () => {
    let calls = 0;
    await assert.rejects(
      () => retryContent(async () => {
        calls += 1;
        throw new Error('junior #2 字數 140，應介於 80–130');
      }, { attempts: 4, label: 'junior 英語' }),
      /字數 140/,
    );
    assert.equal(calls, 4);
  });
});
