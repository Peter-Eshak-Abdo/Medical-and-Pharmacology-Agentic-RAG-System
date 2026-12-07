// Token counting with tiktoken's o200k_base encoding (GPT-4o family). For Gemini/Llama models the
// count is an approximation (typically within ~10%), which is acceptable for budget enforcement
// because RESPONSE_TOKEN_RESERVE leaves head-room.
import { getEncoding } from 'js-tiktoken';

let encoder;
function enc() {
  if (!encoder) encoder = getEncoding('o200k_base');
  return encoder;
}

export function countTokens(text) {
  if (!text) return 0;
  return enc().encode(String(text)).length;
}

// Per-message overhead used by OpenAI chat formatting (role + separators).
const MESSAGE_OVERHEAD = 4;

export function messageText(message) {
  const c = message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('');
  }
  return '';
}

export function countMessageTokens(message) {
  let total = MESSAGE_OVERHEAD + countTokens(messageText(message));
  const toolCalls = message?.tool_calls;
  if (Array.isArray(toolCalls)) {
    for (const call of toolCalls) total += countTokens(call.name) + countTokens(JSON.stringify(call.args ?? {})) + 3;
  }
  return total;
}

export function countMessagesTokens(messages) {
  return messages.reduce((sum, m) => sum + countMessageTokens(m), 0);
}

export function truncateToTokens(text, maxTokens) {
  const tokens = enc().encode(String(text ?? ''));
  if (tokens.length <= maxTokens) return String(text ?? '');
  return enc().decode(tokens.slice(0, maxTokens));
}
