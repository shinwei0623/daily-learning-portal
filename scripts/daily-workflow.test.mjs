import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(path.join(root, '.github/workflows/daily.yml'), 'utf8');

describe('每日工作流程排程', () => {
  it('主跑與兩次備援避開整點，並保留手動與 push', () => {
    assert.match(workflow, /cron:\s*"17 21 \* \* \*"/);
    assert.match(workflow, /cron:\s*"47 22 \* \* \*"/);
    assert.match(workflow, /cron:\s*"37 23 \* \* \*"/);
    assert.doesNotMatch(workflow, /cron:\s*"0 22 \* \* \*"/);
    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /push:\s*\n\s*branches:\s*\[main\]/);
  });

  it('沒有差異就不提交；通知 Charming 失敗或沒有權杖也不讓學校站失敗', () => {
    assert.match(workflow, /git diff --staged --quiet/);
    assert.match(workflow, /notify_charming=false/);
    assert.match(workflow, /event_name != 'push'/);
    assert.match(workflow, /CHARMING_DISPATCH_TOKEN/);
    assert.match(workflow, /daily-learning-ready/);
    assert.match(workflow, /Charming-share\/Charming-share\.github\.io\/dispatches/);
    assert.match(workflow, /未設定 secret CHARMING_DISPATCH_TOKEN/);
    assert.match(workflow, /exit 0/);
    const notify = workflow.slice(workflow.indexOf('notify-charming:'));
    assert.match(notify, /outputs\.notify_charming == 'true'/);
  });
});

describe('PDF 重跑', () => {
  it('把建立時間固定在該則日期，避免備援排程因為時間戳再提交', () => {
    const source = readFileSync(path.join(root, 'scripts/make-pdf.py'), 'utf8');
    assert.match(source, /creationDate/);
    assert.match(source, /modDate/);
    assert.match(source, /strptime/);
  });
});
