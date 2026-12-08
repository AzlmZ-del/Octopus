import assert from 'node:assert/strict';
import test from 'node:test';
import { PROTOCOL } from '../lib/constants.js';
import { buildUpstreamRequest } from '../lib/upstream.js';

const channel = { base_url: 'https://example.invalid' };
const toolSchemas = [
  {
    name: 'subagent',
    description: 'Start a child with an optional model route.',
    parameters: {
      type: 'object',
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoning_effort: { type: 'string' },
      },
      required: ['description', 'prompt'],
    },
  },
  {
    name: 'list_subagent_models',
    parameters: {
      type: 'object',
      properties: {
        provider: { type: 'string' },
        model: { type: 'string' },
      },
    },
  },
  {
    name: 'working_directory',
    parameters: {
      type: 'object',
      properties: { cd: { type: 'string' } },
    },
  },
  {
    name: 'ask_user_question',
    parameters: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              question: { type: 'string' },
              header: { type: 'string' },
            },
            required: ['id', 'question'],
          },
        },
      },
      required: ['questions'],
    },
  },
];

function request(protocol, tools = structuredClone(toolSchemas)) {
  return buildUpstreamRequest(channel, 'test-key', protocol, { messages: [], tools }, 'test-model');
}

test('Responses opts out of strict normalization and preserves optional tool arguments', () => {
  const tools = structuredClone(toolSchemas);
  const before = structuredClone(tools);
  const { body } = request(PROTOCOL.OpenAIResponse, tools);

  assert.equal(body.tools.length, tools.length);
  for (const [index, tool] of body.tools.entries()) {
    assert.equal(tool.strict, false, `${tool.name} must preserve omission semantics`);
    assert.deepEqual(tool.parameters, before[index].parameters);
  }
  assert.deepEqual(body.tools[0].parameters.required, ['description', 'prompt']);
  assert.equal(Object.hasOwn(body.tools[1].parameters, 'required'), false);
  assert.equal(Object.hasOwn(body.tools[2].parameters, 'required'), false);
  assert.deepEqual(
    body.tools[3].parameters.properties.questions.items.required,
    ['id', 'question'],
  );
  assert.deepEqual(tools, before, 'request conversion must not mutate registered schemas');
});

test('Responses preserves empty tool lists and tools without parameter schemas', () => {
  assert.equal(Object.hasOwn(request(PROTOCOL.OpenAIResponse, []).body, 'tools'), false);
  const { body } = request(PROTOCOL.OpenAIResponse, [{ name: 'ping' }]);
  assert.equal(body.tools[0].strict, false);
  assert.deepEqual(body.tools[0].parameters, { type: 'object', properties: {} });
});

test('Chat Completions and Anthropic retain their existing schema representation', () => {
  const chat = request(PROTOCOL.OpenAIChatCompletion).body.tools;
  const anthropic = request(PROTOCOL.AnthropicMessage).body.tools;
  for (const [index, original] of toolSchemas.entries()) {
    assert.deepEqual(chat[index].function.parameters, original.parameters);
    assert.equal(Object.hasOwn(chat[index].function, 'strict'), false);
    assert.deepEqual(anthropic[index].input_schema, original.parameters);
    assert.equal(Object.hasOwn(anthropic[index], 'strict'), false);
  }
});
