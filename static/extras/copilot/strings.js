// The case copilot panel's words, and the helpers that turn contract values into words. Plain text only: the element shows every line with textContent.
// The tables up to DOC, and the lines marked "reused", are word for word the ones in the what-if panel and the counter sheet, which the project owner,
// a first-language Hindi speaker, reviewed on 25 November 2026 (that is not an independent review); a test pins them to the what-if panel and to the contract.
// The lines marked "new" were reviewed by the owner on 28 November 2026 (also not an independent review), and the ones marked "2 Dec" (the tick box's
// sentence) and "3 Dec" (the heading of the list of days the sources were checked), which were written after that, on 4 December 2026. The panel says
// in Hindi that the Hindi is a draft while HINDI_REVIEWED is false.

const TRI = {
  yes: { en: 'Yes', hi: 'हाँ' },
  no: { en: 'No', hi: 'नहीं' },
  unknown: { en: "Don't know", hi: 'पता नहीं' },
};

export const FIELD_LABEL = {
  claimant_role: { en: 'Who is making the claim?', hi: 'दावा कौन कर रहा है?' },
  will: { en: 'Did the person leave a Will?', hi: 'जिनका निधन हुआ है, क्या उन्होंने वसीयत छोड़ी थी?' },
  will_probated: { en: 'Has a court granted probate of the Will?', hi: 'क्या न्यायालय ने वसीयत का प्रोबेट दिया है?' },
  dispute: { en: 'Is anyone contesting the claim?', hi: 'क्या कोई इस दावे का विरोध कर रहा है?' },
  restraining_order: { en: 'Is there a court order restraining payment?', hi: 'क्या न्यायालय ने भुगतान पर रोक का कोई आदेश दिया है?' },
  holders: { en: 'Account holders', hi: 'खाताधारक' },
  survivorship: {
    en: 'Does the account say the survivor takes it ("either or survivor" and the like)?',
    hi: 'क्या खाते में लिखा है कि जीवित खाताधारक को राशि मिलेगी (जैसे "Either or Survivor")?',
  },
  other_holder_alive: { en: 'Is the other account holder alive?', hi: 'क्या दूसरा खाताधारक जीवित है?' },
  nominee: { en: 'Is a nominee registered on this account?', hi: 'क्या इस खाते में नॉमिनी दर्ज है?' },
  balance: { en: 'What is the balance in this account?', hi: 'इस खाते में कितनी राशि है?' }, // new: the what-if panel does not ask it
};

export const VALUE_LABEL = {
  claimant_role: {
    nominee: { en: 'A nominee', hi: 'नॉमिनी' },
    surviving_holder: { en: 'A surviving joint holder', hi: 'जीवित संयुक्त खाताधारक' },
    legal_heir: { en: 'A legal heir', hi: 'कानूनी वारिस' },
    unknown: TRI.unknown,
  },
  will: TRI,
  will_probated: TRI,
  dispute: TRI,
  restraining_order: TRI,
  holders: {
    single: { en: 'One holder', hi: 'एक खाताधारक' },
    joint: { en: 'Joint holders', hi: 'संयुक्त खाताधारक' },
    unknown: TRI.unknown,
  },
  survivorship: TRI,
  other_holder_alive: TRI,
  nominee: TRI,
};

export const BANK = { sbi: 'State Bank of India', hdfc: 'HDFC Bank', icici: 'ICICI Bank' };

export const KIND = {
  savings: { en: 'Savings account', hi: 'बचत खाता' },
  term_deposit: { en: 'Term deposit', hi: 'सावधि जमा' },
  recurring_deposit: { en: 'Recurring deposit', hi: 'आवर्ती जमा' },
};

export const ROUTE = {
  nominee_or_survivor: { en: 'Nominee or surviving holder', hi: 'नॉमिनी या जीवित खाताधारक' },
  legal_heir_up_to_limit: { en: "Legal heirs, amount up to the bank's limit", hi: 'कानूनी वारिस, राशि बैंक की सीमा तक' },
  legal_heir_above_limit: { en: "Legal heirs, amount above the bank's limit", hi: 'कानूनी वारिस, राशि बैंक की सीमा से अधिक' },
  will_with_probate: { en: 'Will, with probate or Letter of Administration', hi: 'वसीयत, प्रोबेट या प्रशासन पत्र सहित' },
  will_without_probate: { en: "Will, without probate (at the bank's discretion)", hi: 'वसीयत, बिना प्रोबेट के (बैंक के विवेक पर)' },
  disputed_or_restrained: { en: 'Contested claim or court order', hi: 'विवादित दावा या न्यायालय का आदेश' },
};

export const NEED = {
  required: { en: 'Required', hi: 'आवश्यक' },
  if_applicable: { en: 'If it applies to you', hi: 'यदि आप पर लागू हो' },
  bank_may_ask: { en: 'The bank may ask for this', hi: 'बैंक यह माँग सकता है' },
};

// The contract's own labels (contract/doc_info.json), which a test compares with this table.
export const DOC = {
  claim_form: { en: 'Claim form', hi: 'दावा फॉर्म' },
  death_proof: { en: 'Death certificate', hi: 'मृत्यु प्रमाण पत्र' },
  ovd: { en: 'Identity and address proof (Officially Valid Document)', hi: 'पहचान और पते का प्रमाण (आधिकारिक रूप से वैध दस्तावेज़)' },
  indemnity_bond: { en: 'Bond of indemnity', hi: 'क्षतिपूर्ति बंधपत्र' },
  surety_bond: { en: 'Bond of surety from a third party', hi: 'किसी तीसरे व्यक्ति का ज़मानती बंधपत्र' },
  disclaimer: { en: 'Letter of disclaimer / no objection from other legal heirs', hi: 'अन्य कानूनी वारिसों का दावा छोड़ने का पत्र या अनापत्ति पत्र' },
  legal_heir_certificate: { en: 'Legal Heir Certificate', hi: 'कानूनी वारिस प्रमाण पत्र' },
  independent_declaration: {
    en: 'Declaration or affidavit about the legal heirs by an independent person',
    hi: 'कानूनी वारिसों के बारे में किसी स्वतंत्र व्यक्ति का घोषणा पत्र या शपथ पत्र',
  },
  succession_certificate: { en: 'Succession Certificate', hi: 'उत्तराधिकार प्रमाण पत्र' },
  probate: { en: 'Probate of the Will', hi: 'वसीयत का प्रोबेट' },
  letter_of_administration: { en: 'Letter of Administration', hi: 'प्रशासन पत्र (लेटर ऑफ एडमिनिस्ट्रेशन)' },
  court_order: { en: 'Court order or decree', hi: 'न्यायालय का आदेश या डिक्री' },
  will_copy: { en: 'Copy of the Will', hi: 'वसीयत की प्रति' },
  acknowledgement_receipt: { en: 'Acknowledgement receipt for deposit accounts', hi: 'जमा खातों की पावती रसीद' },
};

export const TEXT = {
  // reused: the what-if panel's lines
  caseGroup: { en: 'About the case', hi: 'मामले के बारे में' },
  changesTitle: { en: 'What changed', hi: 'क्या बदला' },
  nothingChanged: { en: 'No routes or documents were added or dropped.', hi: 'कोई भी रास्ता या दस्तावेज़ न जुड़ा, न हटा।' },
  routesAdded: { en: 'Routes added', hi: 'जोड़े गए रास्ते' },
  routesDropped: { en: 'Routes dropped', hi: 'हटाए गए रास्ते' },
  docsAdded: { en: 'Documents added', hi: 'जोड़े गए दस्तावेज़' },
  docsDropped: { en: 'Documents dropped', hi: 'हटाए गए दस्तावेज़' },
  // reused: the counter sheet's "as of" line
  asOf: { en: 'as of {date}', hi: '{date} की स्थिति के अनुसार' },
  // new
  title: { en: 'Ask about your case', hi: 'अपने मामले के बारे में पूछें' },
  intro: {
    en: 'Ask what would change if one of your answers were different. The rules check the new answers and show what changes.',
    hi: 'पूछें कि आपका कोई जवाब अलग होता तो क्या बदलता। नियम नए जवाबों को जाँचते हैं और दिखाते हैं कि क्या बदलता है।',
  },
  ai: {
    en: 'Your question and your answers about the case are sent to a third-party AI service. It picks which answers to change and writes a short summary. The rules decide what changes.',
    hi: 'आपका सवाल और मामले के बारे में आपके जवाब एक बाहरी AI सेवा को भेजे जाते हैं। वह चुनती है कि कौन-से जवाब बदलने हैं और एक छोटा सारांश लिखती है। क्या बदलता है, यह नियम तय करते हैं।',
  },
  privacy: {
    en: 'Please do not write names, account numbers, Aadhaar, PAN or phone numbers.',
    hi: 'कृपया नाम, खाता संख्या, आधार, PAN या फोन नंबर न लिखें।',
  },
  label: { en: 'Your question', hi: 'आपका सवाल' },
  // 2 Dec: the tick box before the question goes to the AI service
  agree: {
    en: 'I agree that my question and my answers about the case are sent to a third-party AI service.',
    hi: 'मैं सहमत हूँ कि मेरा सवाल और मामले के बारे में मेरे जवाब एक बाहरी AI सेवा को भेजे जाएँ।',
  },
  ask: { en: 'Ask', hi: 'पूछें' },
  again: { en: 'Start again', hi: 'फिर से शुरू करें' },
  waiting: { en: 'Checking the rules for your question…', hi: 'आपके सवाल के लिए नियम जाँचे जा रहे हैं…' },
  answered: { en: 'The reply is shown below.', hi: 'उत्तर नीचे दिखाया गया है।' },
  tooLong: {
    en: 'The question is longer than 400 characters. Please make it shorter.',
    hi: 'सवाल 400 अक्षरों से लंबा है। कृपया उसे छोटा करें।',
  },
  retryIn: { en: 'Try again in {n} seconds.', hi: '{n} सेकंड बाद फिर कोशिश करें।' },
  retryInOne: { en: 'Try again in 1 second.', hi: '1 सेकंड बाद फिर कोशिश करें।' },
  youAsked: { en: 'You asked', hi: 'आपने पूछा' },
  notAnswered: {
    en: 'No change to your answers was checked for this question. Try asking what would change if one of your answers were different.',
    hi: 'इस सवाल के लिए आपके जवाबों में कोई बदलाव नहीं जाँचा गया। पूछकर देखें कि आपका कोई जवाब अलग होता तो क्या बदलता।',
  },
  scenario: { en: 'Change {n}', hi: 'बदलाव {n}' },
  assumedTitle: { en: 'Answers changed for this question', hi: 'इस सवाल के लिए बदले गए जवाब' },
  fact: { en: '{scope}: {question} Was: {was}. Now: {now}.', hi: '{scope}: {question} पहले: {was}। अब: {now}।' },
  sourcesTitle: { en: 'Sources', hi: 'स्रोत' },
  automated: {
    en: 'This summary was written automatically and has not been reviewed. What the rules found is shown above.',
    hi: 'यह सारांश अपने आप तैयार किया गया है और इसकी समीक्षा नहीं हुई है। नियमों ने जो पाया वह ऊपर दिखाया गया है।',
  },
  draft: { en: 'Draft: the Hindi of this assistant has not been reviewed yet.', hi: 'मसौदा: इस सहायक की हिंदी की अभी समीक्षा नहीं हुई है।' },
  balUnknown: { en: 'Not known', hi: 'पता नहीं' },
  balAtLeast: { en: '{amount} or more', hi: '{amount} या उससे अधिक' },
  balUpTo: { en: 'Up to {amount}', hi: '{amount} तक' },
  balRange: { en: '{low} to {high}', hi: '{low} से {high} तक' },
  // 3 Dec: the list of days the sources were last checked (the tool that answers "is this current?"). The heading is new; the limit is word for word the
  // page's checks.limit (static/sources.js), which the owner reviewed on 3 Dec 2026, and a test pins it there.
  freshTitle: { en: 'When the sources were last checked', hi: 'स्रोतों की पिछली जाँच कब हुई' },
  freshLimit: {
    en: 'A check shows the quoted words were in the file that day. It does not show that nothing else changed.',
    hi: 'जाँच बस इतना दिखाती है कि उस दिन ये शब्द फ़ाइल में थे। इससे यह नहीं पता चलता कि और कुछ नहीं बदला।',
  },
};

// What the page says for each failure. no_route and timeout are the what-if panel's reviewed lines; the rest are new.
export const ERROR = {
  bad_request: { en: 'The question is not valid. Please check it and try again.', hi: 'सवाल सही रूप में नहीं है। कृपया उसे जाँचकर फिर कोशिश करें।' },
  personal_data: {
    en: 'Please remove names and account, Aadhaar, PAN and phone numbers, then ask again.',
    hi: 'कृपया नाम, खाता संख्या, आधार, PAN और फोन नंबर हटाकर फिर पूछें।',
  },
  too_large: {
    en: 'What was sent is too large. Please shorten the question or start again.',
    hi: 'भेजी गई जानकारी बहुत अधिक है। कृपया सवाल छोटा करें या फिर से शुरू करें।',
  },
  rate_limited: {
    en: 'Too many questions. Please wait a little before asking again.',
    hi: 'बहुत अधिक सवाल पूछे गए। कृपया कुछ देर रुककर फिर पूछें।',
  },
  no_route: {
    en: 'The rules do not cover this change yet, so there is nothing to compare. The page is as it was.',
    hi: 'नियम अभी इस बदलाव को कवर नहीं करते, इसलिए तुलना के लिए कुछ नहीं है। पेज वैसा ही है जैसा था।',
  },
  copilot_failed: { en: 'The question could not be answered. Please try again.', hi: 'सवाल का उत्तर नहीं मिल सका। कृपया फिर कोशिश करें।' },
  copilot_unavailable: {
    en: 'The assistant is not available now. Please try again shortly.',
    hi: 'सहायक अभी उपलब्ध नहीं है। कृपया कुछ देर बाद फिर कोशिश करें।',
  },
  // 2 Dec: a question asked before the tick box was ticked (word for word the page's consent.needed, which the owner reviewed on 3 Dec 2026)
  consent: { en: 'Tick the box first. Until you do, nothing is sent.', hi: 'पहले बॉक्स में टिक करें। जब तक आप टिक नहीं करते, कुछ नहीं भेजा जाता।' },
  timeout: { en: 'No result arrived in time. The page is as it was.', hi: 'जाँच का नतीजा समय पर नहीं आया। पेज वैसा ही है जैसा था।' },
  unexpected: { en: 'Something went wrong. Please try again.', hi: 'कुछ गड़बड़ हो गई। कृपया फिर कोशिश करें।' },
};

// True since 4 Dec 2026: the project owner has read the tick box's sentence (agree, marked "2 Dec") and the heading freshTitle (marked "3 Dec") on that day, everything else on 28 Nov 2026,
// and the message for a press without the tick and the limit freshLimit on 3 Dec 2026. Set it to false whenever a Hindi line changes without a review: the panel then shows its draft notice in Hindi again.
export const HINDI_REVIEWED = true;

const language = (lang) => (lang === 'hi' ? 'hi' : 'en');
const jsonText = (value) => {
  try {
    return String(JSON.stringify(value));
  } catch {
    return String(value);
  }
};

/** The word for `key` in `table`, in the language asked (English for any other); a key the table does not have is shown as it is. */
export function say(table, key, lang) {
  const entry = Object.hasOwn(table, key) ? table[key] : undefined;
  if (typeof entry === 'string') return entry;
  const word = entry?.[language(lang)];
  return typeof word === 'string' ? word : String(key);
}

/** Puts `values` into the {blanks} of a template in one pass; a blank with no value stays as written. */
export const fill = (text, values) => text.replace(/\{([a-z]+)\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));

const whole = (n) => Number.isSafeInteger(n) && n >= 0;
// Indian grouping: the last three digits, then pairs (₹1,23,456).
const group = (n) => {
  const digits = String(n);
  return digits.length <= 3 ? digits : `${digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',')},${digits.slice(-3)}`;
};
const money = (n) => `₹${group(n)}`;

/** A balance, { low, high }, as an amount in rupees; anything that is not a balance is shown as the text it is. */
export function amount(balance, lang) {
  const l = language(lang);
  const { low, high } = balance ?? {};
  if (!(whole(low) && (high === null || (whole(high) && high >= low)))) return jsonText(balance);
  if (high === null) return low === 0 ? TEXT.balUnknown[l] : fill(TEXT.balAtLeast[l], { amount: money(low) });
  if (low === high) return money(low);
  return low === 0 ? fill(TEXT.balUpTo[l], { amount: money(high) }) : fill(TEXT.balRange[l], { low: money(low), high: money(high) });
}

/** One value of one answer, in words; a balance as an amount. A field or value the page does not know is shown as it is. */
export function valueText(field, value, lang) {
  if (field === 'balance') return amount(value, lang);
  if (typeof value !== 'string') return jsonText(value);
  return Object.hasOwn(VALUE_LABEL, field) ? say(VALUE_LABEL[field], value, lang) : value;
}

/** What went wrong, and after a rate limit when to try again. `failed` is the reducer's { code, retryAfter }. */
export function failureText({ code, retryAfter }, lang) {
  const base = say(ERROR, code, lang);
  if (!Number.isInteger(retryAfter) || retryAfter < 1) return base;
  const l = language(lang);
  return `${base} ${retryAfter === 1 ? TEXT.retryInOne[l] : fill(TEXT.retryIn[l], { n: retryAfter })}`;
}

export const draftNotice = (lang, reviewed = HINDI_REVIEWED) => (lang === 'hi' && !reviewed ? TEXT.draft.hi : null);

export const accountName = (bank, kind, lang) => `${say(BANK, bank, lang)}, ${say(KIND, kind, lang)}`;

/** A document by its name and what the checklist needs of it: "Probate of the Will (Required)". */
export function docLine({ key, needs }, lang) {
  const name = say(DOC, key, lang);
  return needs.length === 0 ? name : `${name} (${needs.map((need) => say(NEED, need, lang)).join(', ')})`;
}

/** A source's title and place: the document's own words, in English whatever language is asked. The internal passage id is never shown. */
export const sourceName = (citation) => [citation.source_title, citation.locator].join(', ');

/** The day a source holds as of, in the language asked; empty when it has none. */
export const sourceDate = (citation, lang) => (citation.as_of ? fill(TEXT.asOf[language(lang)], { date: citation.as_of }) : '');

/** A source by its title and place, with its date when it has one. */
export const sourceLine = (citation, lang) => [sourceName(citation), sourceDate(citation, lang)].filter(Boolean).join(', ');
