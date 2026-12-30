import { config } from '../config.js';

export class LLMError extends Error {
  constructor(message, code = 'LLM_ERROR') {
    super(message);
    this.code = code;
  }
}

function endpoint() {
  return `${config.llm.baseUrl}/chat/completions`;
}

export function llmEnabled() {
  return Boolean(config.llm.enabled && config.llm.apiKey);
}

async function rawChat({ messages, model, temperature = 0.2, maxTokens = 3000, json = false }) {
  if (!llmEnabled()) throw new LLMError('未配置 LLM_API_KEY', 'NO_KEY');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.llm.timeoutMs);
  try {
    const body = {
      model: model || config.llm.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    };
    if (json) body.response_format = { type: 'json_object' };
    const res = await fetch(endpoint(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llm.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      // 部分 OpenAI-compatible 服务不支持 response_format，去掉再试一次
      if (json && res.status === 400 && /response_format/i.test(text)) {
        return rawChat({ messages, model, temperature, maxTokens, json: false });
      }
      throw new LLMError(`模型接口返回 ${res.status}: ${text.slice(0, 300)}`, `HTTP_${res.status}`);
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new LLMError('模型返回为空', 'EMPTY');
    return { content, usage: data.usage || null, model: data.model || body.model };
  } catch (err) {
    if (err.name === 'AbortError') throw new LLMError('模型调用超时', 'TIMEOUT');
    if (err instanceof LLMError) throw err;
    throw new LLMError(err.message, 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
}

export function plainText(text) {
  return String(text || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '· ')
    .trim();
}

export function stripFences(text) {
  return String(text).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
}

export async function chatJSON({ system, user, model, temperature = 0, maxTokens = 4000 }) {
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await rawChat({ messages, model, temperature, maxTokens, json: true });
      const text = stripFences(out.content);
      return { json: JSON.parse(text), usage: out.usage, model: out.model, raw: text };
    } catch (err) {
      lastErr = err;
      if (err.code === 'NO_KEY' || err.code === 'TIMEOUT') break;
      if (attempt === 0) {
        messages.push({ role: 'assistant', content: String(err.message).slice(0, 200) });
        messages.push({ role: 'user', content: '上一次输出不是合法 JSON。请只输出一个 JSON 对象，不要加解释、不要加代码块。' });
      }
    }
  }
  throw lastErr;
}

export async function chatText({ system, user, model, temperature = 0.3, maxTokens = 1200 }) {
  const out = await rawChat({
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    model, temperature, maxTokens, json: false,
  });
  return out;
}

export async function testConnection() {
  const started = Date.now();
  const out = await chatText({
    system: '你是连接测试助手。',
    user: '请只回复：OK',
    temperature: 0,
    maxTokens: 10,
  });
  return { ok: true, latencyMs: Date.now() - started, model: out.model, reply: out.content.trim().slice(0, 20) };
}
