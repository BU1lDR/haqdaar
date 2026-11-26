// The two requests the control makes. A failure becomes a code only: text sent by the server is never shown.
export const CODES = new Set(['bad_request', 'consent_required', 'bad_audio', 'too_long', 'too_large', 'rate_limited', 'voice_off', 'upstream_error']);

export class VoiceApiError extends Error {
  constructor(code) {
    super(code);
    this.name = 'VoiceApiError';
    this.code = code;
  }
}

// The server accepts hi or en. Anything else is sent as hi.
export const langOf = (value) => (String(value).trim().toLowerCase() === 'en' ? 'en' : 'hi');

const read = async (response) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

export function createApi({ base = '/api/voice', fetch = globalThis.fetch.bind(globalThis) } = {}) {
  const root = base.replace(/\/+$/, '');
  return {
    // True only for a clear yes. The routes do not exist while the feature is off, so a 404 is a no.
    async enabled() {
      try {
        const response = await fetch(`${root}/status`, { credentials: 'omit', cache: 'no-store' });
        return response.ok && (await read(response))?.enabled === true;
      } catch {
        return false;
      }
    },

    // Sends the consent header: the caller must have shown the notice and been agreed to first.
    async transcribe(wav, { lang, signal } = {}) {
      let response;
      try {
        response = await fetch(`${root}/transcribe?lang=${langOf(lang)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav', 'X-Consent': '1' },
          body: wav,
          signal,
          credentials: 'omit',
          cache: 'no-store',
        });
      } catch {
        throw new VoiceApiError('network');
      }
      const body = await read(response);
      if (!response.ok) throw new VoiceApiError(CODES.has(body?.error?.code) ? body.error.code : 'server_error');
      if (typeof body?.transcript !== 'string') throw new VoiceApiError('server_error');
      return body.transcript;
    },
  };
}
