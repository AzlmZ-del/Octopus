import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
// The client is a bundled script; load only its pure formatter, without booting the UI.
const formatter = client.match(/function formatOctopusError\([\s\S]*?\n?\}(?=function |var )/)?.[0];
assert.ok(formatter, 'Expected the Octopus error formatter in the client bundle');
const format = runInNewContext(`(${formatter})`);

const lengthError = `OpenAI Responses bad request: Invalid 'input[308].call_id': string too long. Expected a string with maximum length 64.`;
const endpointError = '模型 gpt-6.2-sol 不支持 /v1/chat/completions 接口，请改用 /v1/responses（OpenAI Responses API）。';
const asHttpError = (message, status = 400) => `HTTP ${status}: ${JSON.stringify({ error: { message } })}`;

test('shortens the two known upstream HTTP 400 errors in Chinese without losing raw details', () => {
  for (const [raw, title] of [
    [asHttpError(lengthError), '工具调用 ID 过长'],
    [asHttpError(endpointError), '此模型需使用 Responses 接口'],
    [`HTTP 400: ${lengthError}`, '工具调用 ID 过长'],
  ]) {
    assert.equal(format(raw, 'zh').title, title);
    assert.equal(format(raw, 'zh').raw, raw);
  }
  assert.equal(format(asHttpError(lengthError), 'zh_hant').title, '工具呼叫 ID 過長');
  assert.equal(format(asHttpError(endpointError), 'zh_hant').title, '此模型需使用 Responses 介面');
});

test('localizes terminated like other broken upstream connections while preserving raw details', () => {
  for (const [locale, title] of [
    ['zh', '与上游的连接意外断开'],
    ['zh_hant', '與上游的連線意外中斷'],
  ]) {
    for (const raw of ['terminated', 'Terminated', 'ECONNRESET', 'socket hang up', 'premature close']) {
      assert.equal(format(raw, locale).title, title);
      assert.equal(format(raw, locale).raw, raw);
    }
    assert.equal(format('request canceled', locale).title, locale === 'zh' ? '请求已取消' : '請求已取消');
    assert.equal(format('aborted', locale).title, locale === 'zh' ? '请求已取消' : '請求已取消');
    assert.equal(format('not terminated', locale).title, 'not terminated');
  }
  assert.equal(format('terminated', 'en').title, 'terminated');
});

test('localizes the first meaningful output timeout while preserving the raw error', () => {
  const raw = 'upstream first output timeout after 30000ms (no meaningful output)';
  for (const [locale, title, detail] of [
    ['zh', '等待上游有效输出超时（30 秒内未收到有效内容）', '本次尝试未收到非空白正文、推理内容或工具调用；是否继续重试取决于分组设置和剩余尝试次数。'],
    ['zh_hant', '等待上游有效輸出逾時（30 秒內未收到有效內容）', '本次嘗試未收到非空白正文、推理內容或工具呼叫；是否繼續重試取決於分組設定和剩餘嘗試次數。'],
  ]) {
    assert.equal(format(raw, locale).title, title);
    assert.equal(format(raw, locale).detail, detail);
    assert.equal(format(raw, locale).raw, raw);
  }
  assert.equal(format(raw, 'en').title, raw);
  const exhausted = `${raw}；已尝试 5 次，均未收到有效输出。可切换模型或渠道，或压缩当前会话上下文后重试。`;
  assert.equal(format(exhausted, 'zh').title, '等待上游有效输出超时（30 秒内未收到有效内容）；共尝试 5 次，仍未收到有效输出');
  assert.equal(format(exhausted, 'zh').detail, '本次请求的重试次数已用尽。可切换模型或渠道，或压缩当前会话上下文后重试。');
  assert.equal(format(exhausted, 'zh_hant').title, '等待上游有效輸出逾時（30 秒內未收到有效內容）；共嘗試 5 次，仍未收到有效輸出');
  assert.equal(format(exhausted, 'zh_hant').raw, exhausted);
});

test('explains upstream stream forwarding failure in Chinese and preserves the raw error', () => {
  const raw = 'Unable to forward upstream stream';
  for (const [locale, title, detail] of [
    ['zh', '上游转发流式响应失败', '渠道在转发模型响应时报告异常，本次响应未能正常完成。可稍后重试或切换渠道；若反复出现，请联系渠道服务方并提供请求 ID。'],
    ['zh_hant', '上游轉發串流回應失敗', '管道在轉發模型回應時回報異常，本次回應未能正常完成。可稍後重試或切換管道；若反覆出現，請聯絡管道服務方並提供請求 ID。'],
  ]) {
    for (const message of [raw, raw.toUpperCase()]) {
      assert.equal(format(message, locale).title, title);
      assert.equal(format(message, locale).detail, detail);
      assert.equal(format(message, locale).raw, message);
    }
  }
  assert.equal(format(raw, 'en').title, raw);
  assert.equal(format('not Unable to forward upstream stream', 'zh').title, 'not Unable to forward upstream stream');
});

test('localizes interrupted upstream response streams without changing raw diagnostics', () => {
  const raw = 'Upstream response stream was interrupted';
  for (const [locale, title, detail] of [
    ['zh', '上游流式响应中断', '模型响应未能正常接收完成。可稍后重试或切换渠道；若反复出现，请联系渠道服务方并提供请求 ID。'],
    ['zh_hant', '上游串流回應中斷', '模型回應未能正常接收完成。可稍後重試或切換管道；若反覆出現，請聯絡管道服務方並提供請求 ID。'],
  ]) {
    for (const message of [raw, raw.toUpperCase()]) {
      assert.equal(format(message, locale).title, title);
      assert.equal(format(message, locale).detail, detail);
      assert.equal(format(message, locale).raw, message);
    }
  }
  assert.equal(format(raw, 'en').title, raw);
  assert.equal(format(raw, 'en').detail, '');
  const unrelated = 'not Upstream response stream was interrupted';
  assert.equal(format(unrelated, 'zh').title, unrelated);
});

test('leaves other error types and the English locale on their existing paths', () => {
  const unrelated = asHttpError('parameter string too long');
  // Non-Chinese upstream text stays out of the card title (raw text is still preserved for the detail view).
  assert.equal(format(unrelated, 'zh').title, '请求参数有误 (400)');
  assert.equal(format(unrelated, 'zh').raw, unrelated);
  assert.match(format(asHttpError(lengthError, 500), 'zh').title, /500/);
  assert.equal(format(asHttpError(endpointError), 'en').title, asHttpError(endpointError));
});
