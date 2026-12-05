// The words the gathering list shows, in English and Hindi, and the two functions that find them.
// The Hindi of the list's own lines was reviewed by the project owner on 28 November 2026, 3 December 2026 and 5 December 2026 (not an independent review);
// a line added or changed later goes in UNREVIEWED below until they have seen it. The names of banks,
// kinds of account and documents are the same words the what-if panel uses (reviewed on 25 November 2026), and the document names are the
// contract's own (contract/doc_info.json); strings.test.mjs pins every table to the contract's published schemas and to the
// what-if panel's tables, so a value the contract adds fails there instead of showing up here as a bare key.
// Plain text only: the list puts every word on the page with textContent, never as markup.

// The lines whose Hindi has not been reviewed yet: none now (the three of the share button, new on 4 December 2026, were read on 5 December 2026). The page keeps Listen off for
// Hindi until this list (and the page's own, and the rule engine's lines named in web_tests/strings.test.mjs) is empty; that test ties the page's flag to them.
export const UNREVIEWED = [];

export const TEXT = {
  title: { en: 'Documents to gather', hi: 'जुटाने के लिए दस्तावेज़' },
  note: {
    en: 'This list is built from the plan on this page. Each document is listed once, with the name and form each bank uses for it.',
    hi: 'यह सूची इस पेज की योजना से बनी है। हर दस्तावेज़ एक बार दिया गया है, साथ में वह नाम और फॉर्म जो हर बैंक उसके लिए इस्तेमाल करता है।',
  },
  // The same closing sentence as the counter sheet's notice.
  policy: {
    en: "This is guidance, not legal advice, and the bank's current policy governs.",
    hi: 'यह मार्गदर्शन है, कानूनी सलाह नहीं। बैंक की मौजूदा नीति ही मान्य है।',
  },
  common: { en: 'Listed for every account', hi: 'हर खाते की सूची में' },
  some: { en: 'Listed for only some accounts', hi: 'केवल कुछ खातों की सूची में' },
  empty: {
    en: 'No documents are listed for this account. That does not mean none are needed; confirm with the branch.',
    hi: 'इस खाते की सूची में कोई दस्तावेज़ नहीं है। इसका मतलब यह नहीं कि कोई दस्तावेज़ ज़रूरी नहीं है; शाखा से पुष्टि कर लें।',
  },
  // The two ways to read the list when it has drawings, and the button that hands the phone to someone who can read.
  pictures: { en: 'Pictures', hi: 'तस्वीरें' },
  fulltext: { en: 'Full text', hi: 'पूरा पाठ' },
  helper: { en: 'Give this phone to someone who can read', hi: 'यह फोन किसी ऐसे व्यक्ति को दें जो पढ़ सकता हो' },
  // The button that hands the list, as plain text, to the phone's share sheet; what the list says when it could only copy it; and what
  // it says when it could do neither.
  share: { en: 'Share the list', hi: 'सूची शेयर करें' },
  copied: { en: 'The list is copied. Paste it into a message.', hi: 'सूची कॉपी हो गई है। इसे किसी मैसेज में चिपकाएँ।' },
  failed: { en: 'The list could not be shared or copied. Read it here, or take a screenshot.', hi: 'सूची शेयर या कॉपी नहीं हो सकी। इसे यहीं पढ़ें, या स्क्रीनशॉट ले लें।' },
};

// What the list says about a document at one account, by the names gather.js gives (TAGS there).
export const TAG = {
  needed: { en: 'Required on every route', hi: 'हर रास्ते में आवश्यक' },
  some_routes: { en: 'Required on some routes only', hi: 'केवल कुछ रास्तों में आवश्यक' },
  choice: { en: 'Part of a choice; see your plan', hi: 'विकल्प का हिस्सा; अपनी योजना देखें' },
  if_applicable: { en: 'If it applies to you', hi: 'यदि आप पर लागू हो' },
  may_ask: { en: 'The bank may ask for this', hi: 'बैंक यह माँग सकता है' },
};

// A bank is named in full, the same in both languages.
export const BANK = { sbi: 'State Bank of India', hdfc: 'HDFC Bank', icici: 'ICICI Bank' };

export const KIND = {
  savings: { en: 'Savings account', hi: 'बचत खाता' },
  term_deposit: { en: 'Term deposit', hi: 'सावधि जमा' },
  recurring_deposit: { en: 'Recurring deposit', hi: 'आवर्ती जमा' },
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

// The word for a key in one of the tables, in the language asked. A key the list does not know (the contract is newer
// than the list) is shown as it is, so the person still sees something; the caller writes it as text, never as markup.
export function say(table, key, lang) {
  const entry = Object.hasOwn(table, key) ? table[key] : undefined;
  if (typeof entry === 'string') return entry;
  const word = entry?.[language(lang)];
  return typeof word === 'string' ? word : String(key);
}

// How an account is named above its documents: its bank, its kind and its id. A part the result leaves out is left out here.
export function accountHeading(account, lang) {
  const parts = [say(BANK, account.bank, lang), say(KIND, account.kind, lang)].filter(Boolean);
  return parts.length ? `${parts.join(', ')} (${account.account_id})` : account.account_id;
}
