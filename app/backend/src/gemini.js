// The few calls this app makes to Google's Gemini API (REST, generateContent).
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiError extends Error {
  constructor(status, detail) {
    super(status === 429 ? 'The tutor has reached Gemini\'s usage limit. Please try again in a minute.'
      : [400, 401, 403].includes(status) && /api.?key|permission/i.test(detail) ? 'Gemini did not accept the API key on this server.'
        : 'The tutor could not answer just now. Please try again.');
    this.status = status;
    this.detail = detail;
  }
}

export function geminiClient({ key, url = BASE }) {
  async function post(model, method, body, signal) {
    const res = await fetch(`${url}/${model}:${method}`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new GeminiError(res.status, (await res.text()).slice(0, 500));
    return res;
  }

  return {
    /** Yields the parts of the answer as they arrive, unchanged: Gemini wants its signatures back exactly. */
    async* stream(model, body, signal) {
      const res = await post(model, 'streamGenerateContent?alt=sse', body, signal);
      const decoder = new TextDecoder();
      let buffer = '';
      let finish = '';
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();
        for (const line of lines) {
          if (line.startsWith('data:')) {
            const data = JSON.parse(line.slice(5));
            if (data.error) throw new GeminiError(data.error.code, data.error.message || '');
            if (data.promptFeedback?.blockReason) throw new GeminiError(422, `blocked: ${data.promptFeedback.blockReason}`);
            const [candidate] = data.candidates || [];
            finish = candidate?.finishReason || finish;
            yield* candidate?.content?.parts || [];
          }
        }
      }
      if (finish && !['STOP', 'MAX_TOKENS'].includes(finish)) throw new GeminiError(422, `finish: ${finish}`);
    },
    async json(model, prompt, schema, signal) {
      const res = await post(model, 'generateContent', {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, thinkingConfig: { thinkingLevel: 'minimal' } },
      }, signal);
      const data = await res.json();
      return JSON.parse(data.candidates[0].content.parts.filter((p) => !p.thought).map((p) => p.text || '').join(''));
    },
  };
}
