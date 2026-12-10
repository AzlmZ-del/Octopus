import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function load() {
  const code = ts.transpileModule(readFileSync(new URL('../src/components/modules/log/format-error.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = createContext({});
  const module = new SourceTextModule(code, { context });
  await module.link(() => new SyntheticModule([], function () { }, { context }));
  await module.evaluate();
  return module.namespace.formatOctopusError;
}

test('error formatting keeps the reference wording for HTTP failures', async () => {
  const format = await load();
  const unauthorized = format('HTTP 401: {"error":{"message":"invalid_api_key"}}', 'zh_hans');
  assert.match(unauthorized.title, /密钥无效或未授权 \(401\)/);
  assert.equal(unauthorized.detail, '请检查渠道 API Key 是否填写正确或已失效');
  assert.equal(unauthorized.raw, 'HTTP 401: {"error":{"message":"invalid_api_key"}}');

  const traditional = format('HTTP 429: too many requests', 'zh_hant');
  assert.match(traditional.title, /請求過於頻繁或觸發限流 \(429\)/);
});

test('error formatting covers timeouts, groups and network failures', async () => {
  const format = await load();
  assert.match(format('upstream first event timeout after 30000ms', 'zh_hans').title, /首字响应超时（超过 30 秒未返回数据）/);
  assert.match(format('no available member in group "默认"', 'zh_hans').title, /分组「默认」暂无可用成员/);
  assert.match(format('group 7 not found', 'zh_hans').title, /未找到对应分组 \(ID: 7\)/);
  assert.match(format('connect ECONNREFUSED 127.0.0.1:8080', 'zh_hans').title, /连接被拒绝/);
  assert.match(format('request canceled by user', 'zh_hans').title, /请求已由用户手动取消/);
});

test('english and empty input pass through untouched', async () => {
  const format = await load();
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(format('HTTP 500: boom', 'en')), { title: 'HTTP 500: boom', detail: '', raw: 'HTTP 500: boom' });
  assert.deepEqual(plain(format('', 'zh_hans')), { title: '', detail: '', raw: '' });
  assert.equal(format('unmapped failure', 'zh_hans').title, 'unmapped failure');
});
