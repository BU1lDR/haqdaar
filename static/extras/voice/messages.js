// Every string the voice control shows, in English and in Hindi. The owner reviewed the Hindi on 28 Nov 2026 (not an independent review),
// so HINDI_REVIEWED is true. While it is false the control shows a draft notice with the Hindi (draftNotice).
// The notice is a draft in both languages and has to match the privacy page before the control goes live.

// Codes the server sends are shown from this table, never from the server's own text.
export const MESSAGES = {
  bad_request: 'The request was not valid. Please try again or type instead.',
  consent_required: 'Consent is required before audio is sent. Please type instead.',
  bad_audio: 'The recording could not be used. Please try again or type instead.',
  too_long: 'The recording is longer than 60 seconds. Please record a shorter one.',
  too_large: 'The recording is too large. Please record a shorter one.',
  rate_limited: 'Too many requests, or the limit for today has been reached. Please try again later, or type instead.',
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
  notice:
    'Your recording is sent to a third-party speech-to-text service (the Meta Model API) to turn it into text. ' +
    'That service may keep the recording and may use it to improve its products, including AI models. This site cannot see, control or delete that. ' +
    'Voice input is for people aged 18 or over. ' +
    'The speech service does not allow voice input from some countries, among them China, Pakistan and Russia. If you are in one of them, please type instead. ' +
    'Do not say names, account numbers, Aadhaar, PAN or phone numbers.',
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

// The same keys in Hindi. Where a sentence tells the user to press a button, it names the button exactly as it is labelled.
export const MESSAGES_HI = {
  bad_request: 'अनुरोध मान्य नहीं था। कृपया दोबारा कोशिश करें या टाइप करें।',
  consent_required: 'आपकी रिकॉर्डिंग भेजने से पहले सहमति ज़रूरी है। कृपया टाइप करें।',
  bad_audio: 'रिकॉर्डिंग का इस्तेमाल नहीं हो सका। कृपया दोबारा कोशिश करें या टाइप करें।',
  too_long: 'रिकॉर्डिंग 60 सेकंड से लंबी है। कृपया छोटी रिकॉर्डिंग करें।',
  too_large: 'रिकॉर्डिंग बहुत बड़ी है। कृपया छोटी रिकॉर्डिंग करें।',
  rate_limited: 'बहुत ज़्यादा अनुरोध आए हैं, या आज की सीमा पूरी हो गई है। कृपया बाद में फिर कोशिश करें, या टाइप करें।',
  voice_off: 'बोलकर लिखने की सुविधा अभी उपलब्ध नहीं है। कृपया टाइप करें।',
  upstream_error: 'स्पीच-टू-टेक्स्ट सेवा से कोई काम का नतीजा नहीं मिला। कृपया दोबारा कोशिश करें या टाइप करें।',
  // found by the control itself
  network: 'कनेक्शन नहीं हो सका। उसे जाँचें और दोबारा कोशिश करें, या टाइप करें।',
  timeout: 'स्पीच-टू-टेक्स्ट सेवा में बहुत समय लग गया। कृपया दोबारा कोशिश करें या टाइप करें।',
  server_error: 'कुछ गड़बड़ हो गई। कृपया दोबारा कोशिश करें या टाइप करें।',
  too_short: 'रिकॉर्डिंग बहुत छोटी थी। रिकॉर्ड करें बटन दबाएँ, बोलें, फिर रोकें बटन दबाएँ।',
  empty: 'कोई आवाज़ सुनाई नहीं दी। माइक्रोफोन जाँचें और दोबारा कोशिश करें, या टाइप करें।',
  mic_denied: 'माइक्रोफोन की अनुमति नहीं है। ब्राउज़र की सेटिंग में अनुमति दें, या टाइप करें।',
  mic_missing: 'कोई माइक्रोफोन नहीं मिला। कृपया टाइप करें।',
  mic_failed: 'माइक्रोफोन चालू नहीं हो सका। कृपया टाइप करें।',
  unsupported: 'यह ब्राउज़र आवाज़ रिकॉर्ड नहीं कर सकता। कृपया टाइप करें।',
  decode_failed: 'रिकॉर्डिंग पढ़ी नहीं जा सकी। कृपया दोबारा कोशिश करें या टाइप करें।',
  // not a problem
  used: 'पाठ जोड़ दिया गया।',
};

export const PHASE_TEXT_HI = {
  checking: 'देखा जा रहा है कि बोलकर लिखने की सुविधा उपलब्ध है या नहीं…',
  off: 'बोलकर लिखने की सुविधा अभी उपलब्ध नहीं है। कृपया टाइप करें।',
  consent: 'रिकॉर्ड करने से पहले कृपया नीचे दी गई सूचना पढ़ें।',
  idle: 'तैयार। रिकॉर्ड करें बटन दबाएँ और बोलें।',
  starting: 'माइक्रोफोन चालू किया जा रहा है…',
  recording: 'रिकॉर्डिंग हो रही है। बात पूरी होने पर रोकें बटन दबाएँ।',
  processing: 'आपकी बात को पाठ में बदला जा रहा है…',
  review: 'पाठ जाँचें, कोई गलती हो तो सुधारें, फिर इस पाठ का इस्तेमाल करें बटन दबाएँ।',
};

export const LABELS_HI = {
  title: 'टाइप करने के बजाय बोलें',
  notice: 'आपकी आवाज़ की रिकॉर्डिंग पाठ में बदलने के लिए एक बाहरी स्पीच-टू-टेक्स्ट सेवा (Meta Model API) को भेजी जाती है। ' +
    'वह सेवा रिकॉर्डिंग को रख सकती है और अपने उत्पादों को बेहतर बनाने में, जिनमें AI मॉडल भी शामिल हैं, उसका इस्तेमाल कर सकती है। ' +
    'इसे यह साइट न देख सकती है, न नियंत्रित कर सकती है और न मिटा सकती है। ' +
    'बोलकर लिखने की सुविधा 18 साल या उससे अधिक उम्र के लोगों के लिए है। ' +
    'वह सेवा कुछ देशों से बोलकर लिखने की अनुमति नहीं देती, जैसे चीन, पाकिस्तान और रूस। अगर आप इनमें से किसी देश में हैं, तो कृपया टाइप करें। ' +
    'रिकॉर्डिंग में नाम, खाता संख्या, आधार, PAN या फोन नंबर न बोलें।',
  agree: 'मैंने समझ लिया, आगे बढ़ें',
  language: 'बोलने की भाषा',
  hindi: 'हिंदी',
  english: 'अंग्रेज़ी',
  record: 'रिकॉर्ड करें',
  stop: 'रोकें',
  cancel: 'रद्द करें',
  timer: 'रिकॉर्डिंग का समय',
  text: 'आपकी बात का पाठ (आप इसे सुधार सकते हैं)',
  use: 'इस पाठ का इस्तेमाल करें',
  discard: 'हटाएँ',
};

// True since the owner reviewed the Hindi above on 28 Nov 2026. Set it to false when a Hindi line changes without a review: the control then says so on screen.
export const HINDI_REVIEWED = true;
export const DRAFT_HI = 'मसौदा: इस सुविधा की हिंदी की अभी समीक्षा नहीं हुई है।';

export const draftNotice = (lang, reviewed = HINDI_REVIEWED) => (lang === 'hi' && !reviewed ? DRAFT_HI : null);

// The three tables for one language: Hindi for 'hi', English for anything else.
export const tables = (lang) => (lang === 'hi' ? { MESSAGES: MESSAGES_HI, PHASE_TEXT: PHASE_TEXT_HI, LABELS: LABELS_HI } : { MESSAGES, PHASE_TEXT, LABELS });
