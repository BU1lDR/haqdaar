// The words the what-if panel shows, in English and Hindi, and the two functions that find them.
// The Hindi was reviewed by the project owner, a first-language Hindi speaker, on 25 November 2026; that is not an independent
// review. The names of banks, kinds, routes, needs and documents are the contract's own and the answers are the ones the
// contract lists; strings.test.mjs pins every table to the contract's published schemas, so a value the contract adds fails
// there instead of showing up here as a bare key.
// Plain text only: the panel puts every word on the page with textContent, never as markup.

const TRI = {
  yes: { en: 'Yes', hi: 'हाँ' },
  no: { en: 'No', hi: 'नहीं' },
  unknown: { en: "Don't know", hi: 'पता नहीं' },
};

export const TEXT = {
  title: { en: 'What if an answer were different?', hi: 'अगर कोई जवाब अलग होता तो?' },
  intro: {
    en: 'Change an answer to see which routes and documents would be added or dropped. Until you go back to your own answers, the plan on this page follows your change.',
    hi: 'कोई जवाब बदलकर देखें कि कौन-से रास्ते और दस्तावेज़ जुड़ते या हटते हैं। जब तक आप अपने जवाबों पर वापस नहीं जाते, इस पेज पर दिख रही योजना आपके बदलाव पर आधारित रहेगी।',
  },
  caseGroup: { en: 'About the case', hi: 'मामले के बारे में' },
  banner: {
    en: 'You are viewing a what-if. The plan on this page follows the changed answers below, not your own.',
    hi: 'आप देख रहे हैं कि जवाब बदलने पर क्या होगा। इस पेज पर दिख रही योजना नीचे बदले हुए जवाबों पर आधारित है, आपके अपने जवाबों पर नहीं।',
  },
  back: { en: 'Back to my answers', hi: 'अपने जवाबों पर वापस जाएँ' },
  waiting: { en: 'Checking the rules for this change…', hi: 'इस बदलाव के लिए नियम जाँचे जा रहे हैं…' },
  noRoute: {
    en: 'The rules do not cover this change yet, so there is nothing to compare. The page is as it was.',
    hi: 'नियम अभी इस बदलाव को कवर नहीं करते, इसलिए तुलना के लिए कुछ नहीं है। पेज वैसा ही है जैसा था।',
  },
  timeout: { en: 'No result arrived in time. The page is as it was.', hi: 'जाँच का नतीजा समय पर नहीं आया। पेज वैसा ही है जैसा था।' },
  returned: { en: 'Your own answers are shown again.', hi: 'फिर से आपके अपने जवाब दिख रहे हैं।' },
  changesTitle: { en: 'What changed', hi: 'क्या बदला' },
  nothingChanged: { en: 'No routes or documents were added or dropped.', hi: 'कोई भी रास्ता या दस्तावेज़ न जुड़ा, न हटा।' },
  cannotCompare: { en: 'The two results could not be compared.', hi: 'दोनों नतीजों की तुलना नहीं हो सकी।' },
  // the sentence that counts the changes: compared, then each count that is not zero (summaryText below)
  compared: { en: 'Compared with your answers.', hi: 'यह तुलना आपके अपने जवाबों से है।' },
  stop: { en: '.', hi: '।' },
  accountsAdded: { en: 'Accounts added', hi: 'जोड़े गए खाते' },
  accountsDropped: { en: 'Accounts dropped', hi: 'हटाए गए खाते' },
  routesAdded: { en: 'Routes added', hi: 'जोड़े गए रास्ते' },
  routesDropped: { en: 'Routes dropped', hi: 'हटाए गए रास्ते' },
  docsAdded: { en: 'Documents added', hi: 'जोड़े गए दस्तावेज़' },
  docsDropped: { en: 'Documents dropped', hi: 'हटाए गए दस्तावेज़' },
  planAdded: { en: 'Plan added', hi: 'योजना जोड़ी गई' },
  planDropped: { en: 'Plan dropped', hi: 'योजना हटाई गई' },
  planChanged: { en: 'Plan changed', hi: 'योजना बदली गई' },
};

// The question each answer asks, by the contract's field name.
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
};

// The name of each value an answer can take, by field and then by the contract's value.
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

// A bank is named in full, the same in both languages.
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

// The contract's own plain names for the documents, in both languages (contract/doc_info.json).
export const DOC = {
  claim_form: { en: 'Claim form', hi: 'दावा फॉर्म' },
  death_proof: { en: 'Death certificate', hi: 'मृत्यु प्रमाण पत्र' },
  ovd: { en: 'Identity and address proof (Officially Valid Document)', hi: 'पहचान और पते का प्रमाण (आधिकारिक रूप से वैध दस्तावेज़)' },
  indemnity_bond: { en: 'Bond of indemnity', hi: 'क्षतिपूर्ति बंधपत्र' },
  surety_bond: { en: 'Bond of surety from a third party', hi: 'किसी तीसरे व्यक्ति का ज़मानती बंधपत्र' },
  disclaimer: { en: 'Letter of disclaimer / no objection from other legal heirs', hi: 'अन्य कानूनी वारिसों का दावा छोड़ने का पत्र या अनापत्ति पत्र' },
  legal_heir_certificate: { en: 'Legal Heir Certificate', hi: 'कानूनी वारिस प्रमाण पत्र' },
  independent_declaration: { en: 'Declaration or affidavit about the legal heirs by an independent person', hi: 'कानूनी वारिसों के बारे में किसी स्वतंत्र व्यक्ति का घोषणा पत्र या शपथ पत्र' },
  succession_certificate: { en: 'Succession Certificate', hi: 'उत्तराधिकार प्रमाण पत्र' },
  probate: { en: 'Probate of the Will', hi: 'वसीयत का प्रोबेट' },
  letter_of_administration: { en: 'Letter of Administration', hi: 'प्रशासन पत्र (लेटर ऑफ एडमिनिस्ट्रेशन)' },
  court_order: { en: 'Court order or decree', hi: 'न्यायालय का आदेश या डिक्री' },
  will_copy: { en: 'Copy of the Will', hi: 'वसीयत की प्रति' },
  acknowledgement_receipt: { en: 'Acknowledgement receipt for deposit accounts', hi: 'जमा खातों की पावती रसीद' },
};

const language = (lang) => (lang === 'hi' ? 'hi' : 'en');

// The word for a key in one of the tables, in the language asked. A key the panel does not know (the contract is newer
// than the panel) is shown as it is, so the person still sees something; the caller writes it as text, never as markup.
export function say(table, key, lang) {
  const entry = Object.hasOwn(table, key) ? table[key] : undefined;
  if (typeof entry === 'string') return entry;
  const word = entry?.[language(lang)];
  return typeof word === 'string' ? word : String(key);
}

const total = (accounts, count) => accounts.reduce((sum, account) => sum + count(account), 0);

// The one sentence that says how many things changed, from what diffResults gave. Each count that is zero is left out.
export function summaryText(diff, lang) {
  const l = language(lang);
  if (!diff?.ok) return TEXT.cannotCompare[l];
  const { accounts } = diff;
  const counts = [
    ['accountsAdded', accounts.filter((a) => a.state === 'added').length],
    ['accountsDropped', accounts.filter((a) => a.state === 'removed').length],
    ['routesAdded', total(accounts, (a) => a.routes.added.length)],
    ['routesDropped', total(accounts, (a) => a.routes.removed.length)],
    ['docsAdded', total(accounts, (a) => a.docs.added.length)],
    ['docsDropped', total(accounts, (a) => a.docs.removed.length)],
  ].filter(([, n]) => n > 0);
  if (counts.length === 0) return TEXT.nothingChanged[l];
  return [TEXT.compared[l], ...counts.map(([name, n]) => `${TEXT[name][l]}: ${n}${TEXT.stop[l]}`)].join(' ');
}
