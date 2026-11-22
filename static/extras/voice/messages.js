// Every string the voice control shows. English only on purpose: Hindi text needs the owner's review.
// The notice is a draft and has to match the privacy page before the control goes live.

// Codes the server sends are shown from this table, never from the server's own text.
export const MESSAGES = {
  bad_request: 'The request was not valid. Please try again or type instead.',
  consent_required: 'Consent is required before audio is sent. Please type instead.',
  bad_audio: 'The recording could not be used. Please try again or type instead.',
  too_long: 'The recording is longer than 60 seconds. Please record a shorter one.',
  too_large: 'The recording is too large. Please record a shorter one.',
  rate_limited: 'Too many requests. Please wait a moment and try again, or type instead.',
  voice_off: 'Voice input is unavailable. Please type instead.',
  upstream_error: 'The speech service gave no usable result. Please try again or type instead.',
  // found by the control itself
  network: 'The connection failed. Check it and try again, or type instead.',
  timeout: 'The speech service took too long. Please try again or type instead.',
  server_error: 'Something went wrong. Please try again or type instead.',
  too_short: 'That recording was too short. Press Record, speak, then press Stop.',
  empty: 'No speech was heard. Check the microphone and try again, or type instead.',
  mic_denied: 'The microphone is blocked. Allow it in the browser settings, or type instead.',
  mic_missing: 'No microphone was found. Please type instead.',
  mic_failed: 'The microphone could not be started. Please type instead.',
  unsupported: 'This browser cannot record audio. Please type instead.',
  decode_failed: 'The recording could not be read. Please try again or type instead.',
  // not a problem
  used: 'The text was added.',
};

export const PHASE_TEXT = {
  checking: 'Checking whether voice input is available…',
  off: 'Voice input is unavailable. Please type instead.',
  consent: 'Please read the notice below before recording.',
  idle: 'Ready. Press Record and speak.',
  starting: 'Starting the microphone…',
  recording: 'Recording. Press Stop when you are done.',
  processing: 'Turning your speech into text…',
  review: 'Check the text, correct any mistakes, then press Use this text.',
};

export const LABELS = {
  title: 'Speak instead of typing',
  notice: 'Your recording is sent to a third-party speech-to-text service to turn it into text. Do not say names, account numbers, Aadhaar, PAN or phone numbers.',
  agree: 'I understand, continue',
  language: 'Language you will speak',
  hindi: 'Hindi',
  english: 'English',
  record: 'Record',
  stop: 'Stop',
  cancel: 'Cancel',
  timer: 'Recording time',
  text: 'Transcript (you can correct it)',
  use: 'Use this text',
  discard: 'Discard',
};
