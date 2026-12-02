// Every sentence the page says, in English and in Hindi, as plain data. No DOM, so node can test it (web_tests/strings.test.mjs).
// Names are dotted ("card.account"); the test checks the table against the card, the contract and the server's own error names,
// so a text the page can be asked for but does not have fails there and not in front of a reader.

export const LANGS = ["en", "hi"];
export const LANG_NAMES = {en: "English", hi: "हिंदी"}; // each in its own script, so a Hindi reader finds it

// The author, who reads Hindi, reviewed every Hindi line below on 28 Nov 2026 and, for the lines added since, on 30 Nov 2026 (not an
// independent review, and a language review does not check a bank's rule), apart from the lines in UNREVIEWED: written on 1 and 2 Dec 2026 and
// not yet seen by the author. While one waits the flag is false, the page says so, and "Listen" stays silent in Hindi. When the author has
// seen them, empty the list and set the flag to true. The gathering list keeps its own UNREVIEWED (static/extras/gather/strings.js); the flag
// waits for both lists (web_tests/strings.test.mjs ties them).
export const UNREVIEWED = ["flow.start", "flow.progress", "flow.another", "flow.back", "flow.next", "bar.chat",
  "bar.letter", "error.decode_unavailable", "error.decode_failed", "reject.no_bank", "letter.heading", "letter.hint",
  "letter.bank", "letter.label", "letter.ai", "letter.hides", "letter.send", "letter.working",
  "letter.asks", "letter.says", "letter.doc", "letter.nopassage", "letter.empty", "letter.hidden", "letter.reply", "letter.reply.hint",
  "privacy.send.letter", "fresh.ok", "fresh.changed", "privacy.send.watch", "consent.label", "consent.needed"];
export const HINDI_REVIEWED = false;

// A Hindi line keeps SBI, HDFC, ICICI, Bank, RBI, PAN and AI in Latin, plus the passbook's own words "Either or Survivor",
// and nothing else (the test enforces it).
// {name} is filled by t(); a text and its Hindi form ask for the same names.
export const STRINGS = {
  // --- the page and what it always says ---
  "app.title": {en: "Claim Navigator", hi: "क्लेम नेविगेटर"},
  "app.purpose": {
    en: "Find out how to make a claim on a savings account or deposit after the holder has died. See which documents each bank needs.",
    hi: "बचत खाते या जमा के धारक की मृत्यु के बाद दावा कैसे करें, यह जानिए। देखिए कि हर बैंक को कौन-से दस्तावेज़ चाहिए।",
  },
  "app.scope": {
    en: "Covers savings accounts and deposits at SBI, HDFC Bank and ICICI Bank. It does not cover lockers, loans, insurance or other assets.",
    hi: "यह पेज SBI, HDFC Bank और ICICI Bank के बचत खातों और जमा को शामिल करता है। लॉकर, ऋण, बीमा या दूसरी संपत्तियाँ इसमें शामिल नहीं हैं।",
  },
  "app.how": {
    en: "Routes and document lists come from fixed rules based on RBI and bank documents. An AI model never decides them.",
    hi: "रास्ते और दस्तावेज़ों की सूचियाँ RBI और बैंकों के दस्तावेज़ों पर आधारित तय नियमों से बनती हैं। इन्हें कोई AI मॉडल तय नहीं करता।",
  },
  "app.nosave": {
    en: "This page does not save your answers in your browser.",
    hi: "यह पेज आपके जवाब आपके ब्राउज़र में सहेजता नहीं है।",
  },
  "app.notice.guide": {
    en: "This is a guide, not legal advice. The bank's current policy governs.",
    hi: "यह एक मार्गदर्शिका है, कानूनी सलाह नहीं। बैंक की मौजूदा नीति ही मान्य है।",
  },
  "app.notice.affiliation": {
    en: "Not affiliated with any bank or the RBI. Bank names are used only to say which documents apply.",
    hi: "इसका किसी बैंक या RBI से कोई संबंध नहीं है। बैंकों के नाम केवल यह बताने के लिए हैं कि कौन-से दस्तावेज़ लागू होते हैं।",
  },
  "app.notice.privacy": {
    en: "Do not type names, account numbers, Aadhaar, PAN or phone numbers. You do not need them here.",
    hi: "नाम, खाता संख्या, आधार, PAN या फोन नंबर न लिखें। यहाँ इनकी ज़रूरत नहीं है।",
  },
  "app.privacy_link": {en: "Privacy and terms (opens in a new tab)", hi: "गोपनीयता और शर्तें (नए टैब में खुलता है)"},
  "lang.label": {en: "Language", hi: "भाषा"},
  "nav.skip": {en: "Skip to the main content", hi: "मुख्य सामग्री पर जाएँ"},
  "bar.label": {en: "Start again and help", hi: "फिर से शुरू करें और मदद"},
  "bar.home": {en: "Start again", hi: "फिर से शुरू करें"},
  "bar.help": {en: "Help", hi: "मदद"},
  "bar.listen": {en: "Listen", hi: "सुनें"},
  "bar.stop": {en: "Stop", hi: "रोकें"},
  "bar.chat": {en: "Chat", hi: "चैट"},
  "bar.letter": {en: "Letter", hi: "पत्र"},
  "help.title": {en: "Help", hi: "मदद"},
  "help.steps": {en: "The page has four steps, one under the other:", hi: "इस पेज में चार चरण हैं, एक के नीचे एक:"},
  "help.circles": {en: "To go to a step, press its circle at the top.", hi: "किसी चरण पर जाने के लिए ऊपर उसका गोल बटन दबाएँ।"},
  "help.again": {en: "To clear everything and begin again, press “{button}”.", hi: "सब कुछ मिटाकर फिर से शुरू करने के लिए “{button}” दबाएँ।"},
  "help.close": {en: "Close", hi: "बंद करें"},
  "steps.label": {en: "Steps", hi: "चरण"},
  "ticks.hint": {
    en: "Tick a document when you have it ready. The ticks stay on this page only: if you open the page again, they are gone.",
    hi: "जब कोई दस्तावेज़ आपके पास तैयार हो, तो उसे टिक करें। टिक सिर्फ़ इसी पेज पर रहते हैं: पेज दोबारा खोलने पर वे मिट जाते हैं।",
  },
  "hindi.unreviewed": {
    en: "The Hindi text on this page has not been reviewed yet. If in doubt, read the English.",
    hi: "इस पेज का हिंदी पाठ अभी जाँचा नहीं गया है। शंका हो तो अंग्रेज़ी देखें।",
  },
  "hindi.fallback": {
    en: "Some of the text below is only available in English.",
    hi: "नीचे का कुछ पाठ केवल अंग्रेज़ी में उपलब्ध है।",
  },
  "text.counter": {en: "{n} of {max} characters", hi: "{max} में से {n} अक्षर"},

  // --- describing the situation ---
  "intake.heading": {en: "Describe your situation", hi: "अपनी स्थिति बताइए"},
  "intake.label": {en: "Write what happened in your own words", hi: "जो हुआ, उसे अपने शब्दों में लिखें"},
  "intake.hint": {
    en: "English, Hindi or Hinglish. Say which banks, what kind of accounts, and whether there is a nominee or a will.",
    hi: "अंग्रेज़ी, हिंदी या हिंग्लिश में लिखें। बताएँ कि कौन-से बैंक हैं, खाते किस तरह के हैं, और नॉमिनी या वसीयत है या नहीं।",
  },
  "intake.read": {en: "Fill in the details from my text", hi: "मेरे लिखे से विवरण भरें"},
  "intake.sample": {en: "Try an example", hi: "एक उदाहरण आज़माएँ"},
  "intake.manual": {en: "Fill in the answers myself", hi: "जवाब खुद भरें"},
  "flow.start": {en: "Answer with pictures", hi: "तस्वीरों से जवाब दें"},
  "flow.progress": {en: "Question {n} of {total}", hi: "{total} में से सवाल {n}"},
  "flow.another": {en: "Is there another account?", hi: "क्या कोई और खाता है?"},
  "flow.back": {en: "Back", hi: "पीछे"},
  "flow.next": {en: "Next", hi: "आगे"},
  "intake.ai": {
    en: "Your text is sent to a third-party AI service to be read. Leave out names, account numbers, Aadhaar, PAN and phone numbers.",
    hi: "आपका लिखा पाठ पढ़ने के लिए एक बाहरी AI सेवा को भेजा जाता है। नाम, खाता संख्या, आधार, PAN और फोन नंबर न लिखें।",
  },
  // The box under each notice that words go to an AI service, and what is said when a press comes before the tick (static/consent.js).
  "consent.label": {
    en: "I agree that what I write here is sent to a third-party AI service.",
    hi: "मैं सहमत हूँ कि मैं यहाँ जो लिखूँ वह एक बाहरी AI सेवा को भेजा जाए।",
  },
  "consent.needed": {
    en: "Tick the box first. Until you do, nothing is sent.",
    hi: "पहले बॉक्स में टिक करें। जब तक आप टिक नहीं करते, कुछ नहीं भेजा जाता।",
  },
  "intake.off": {
    en: "Reading text is switched off on this site. Fill in the answers yourself.",
    hi: "इस साइट पर लिखा पाठ पढ़ना बंद है। जवाब खुद भरें।",
  },
  "intake.working": {en: "Reading your text", hi: "आपका पाठ पढ़ा जा रहा है"},
  "sample.note": {
    en: "This is an invented example, not a real family's case. Change the answers to match your own.",
    hi: "यह एक काल्पनिक उदाहरण है, किसी असली परिवार का मामला नहीं। जवाब अपनी स्थिति के अनुसार बदलें।",
  },
  "notices.heading": {en: "Please check", hi: "कृपया जाँच लें"},
  "notice.quote_not_found": {
    en: "One answer could not be matched to your words. Check it.",
    hi: "एक जवाब आपके शब्दों से मिलाया नहीं जा सका। उसे जाँच लें।",
  },
  "notice.bank_not_covered": {
    en: "This page covers only SBI, HDFC Bank and ICICI Bank, so that account was left out.",
    hi: "यह पेज केवल SBI, HDFC Bank और ICICI Bank को शामिल करता है, इसलिए वह खाता छोड़ दिया गया।",
  },
  "notice.balance_unreadable": {
    en: "The amount could not be read. Enter it yourself or leave it empty.",
    hi: "राशि पढ़ी नहीं जा सकी। उसे खुद भरें या खाली छोड़ दें।",
  },
  "notice.balance_approximate": {
    en: "You gave an approximate amount, so a range around it was filled in. Check it.",
    hi: "आपने अनुमानित राशि बताई थी, इसलिए उसके आसपास का एक दायरा भर दिया गया है। उसे जाँच लें।",
  },

  // --- the details card ---
  "card.heading": {en: "Check the details", hi: "विवरण जाँचें"},
  "card.hint": {
    en: "Correct anything that is wrong and answer what is left. If you are not sure, choose “Not sure”. If a plan cannot be worked out from your answers, this page says so.",
    hi: "जो गलत है उसे सुधारें और बाकी सवालों के जवाब दें। पक्का न हो तो “पक्का नहीं” चुनें। अगर आपके जवाबों से योजना नहीं बन पाती, तो यह पेज आपको बता देगा।",
  },
  "card.case": {en: "About the claim", hi: "दावे के बारे में"},
  "card.account": {en: "Account {n}", hi: "खाता {n}"},
  "card.add": {en: "Add another account", hi: "एक और खाता जोड़ें"},
  "card.remove": {en: "Remove account {n}", hi: "खाता {n} हटाएँ"},
  "card.balance": {en: "Amount in the account, in rupees", hi: "खाते में जमा राशि, रुपये में"},
  "card.balance.from": {en: "At least", hi: "कम से कम"},
  "card.balance.to": {en: "At most", hi: "अधिक से अधिक"},
  "card.balance.hint": {
    en: "Leave both empty if you do not know. For an exact amount, write the same number in both.",
    hi: "पता न हो तो दोनों खाली छोड़ें। ठीक-ठीक राशि पता हो तो दोनों में वही संख्या लिखें।",
  },
  "card.quote": {en: "You wrote:", hi: "आपने लिखा:"},
  "card.missing": {en: "Needs an answer", hi: "जवाब चाहिए"},
  "card.missing.accounts": {en: "Add at least one account.", hi: "कम से कम एक खाता जोड़ें।"},
  "card.submit": {en: "Show my claim plan", hi: "मेरी दावा योजना दिखाएँ"},
  "card.working": {en: "Working out your plan", hi: "योजना बनाई जा रही है"},
  "card.reset": {en: "Clear everything and start again", hi: "सब कुछ मिटाकर फिर से शुरू करें"},
  // Asked before a button fills the card in again over answers the reader changed, or clears the page: a statement, then what each button does.
  "confirm.replace": {en: "The answers you changed will be replaced.", hi: "आपके बदले हुए जवाब हटा दिए जाएँगे।"},
  "confirm.keep": {en: "Keep my answers", hi: "मेरे जवाब रहने दें"},
  "confirm.yes": {en: "Replace my answers", hi: "मेरे जवाब बदल दें"},
  "confirm.clear": {en: "Everything you wrote or chose will be cleared.", hi: "आपका लिखा या चुना हुआ सब कुछ मिटा दिया जाएगा।"},
  "choose.bank": {en: "Choose a bank", hi: "बैंक चुनें"},
  "choose.kind": {en: "Choose the type of account", hi: "खाते का प्रकार चुनें"},

  // --- the questions and their answers ---
  "q.claimant_role": {en: "Who is making the claim?", hi: "दावा कौन कर रहा है?"},
  "q.will": {en: "Did the person leave a will?", hi: "जिनका निधन हुआ है, क्या उन्होंने वसीयत छोड़ी थी?"},
  "q.will_probated": {
    en: "Has a court granted probate (formal approval) of the will?",
    hi: "क्या न्यायालय ने वसीयत का प्रोबेट (औपचारिक मान्यता) दे दिया है?",
  },
  "q.dispute": {en: "Does anyone object to or dispute the claim?", hi: "क्या किसी को इस दावे पर आपत्ति है, या इस पर कोई विवाद है?"},
  "q.restraining_order": {
    en: "Is there a court order that stops the bank from paying?",
    hi: "क्या न्यायालय का कोई आदेश बैंक को भुगतान करने से रोकता है?",
  },
  "q.out_of_scope": {
    en: "Did the person also have any of these at the bank? This page does not cover them.",
    hi: "जिनका निधन हुआ है, क्या उनका बैंक में इनमें से कुछ और भी था? यह पेज इन्हें शामिल नहीं करता।",
  },
  "q.bank": {en: "Bank", hi: "बैंक"},
  "q.kind": {en: "Type of account", hi: "खाते का प्रकार"},
  "q.holders": {en: "Was the account in one name or in joint names?", hi: "खाता एक नाम पर था या संयुक्त नाम पर?"},
  "q.nominee": {en: "Is a nominee registered on the account?", hi: "क्या खाते में कोई नॉमिनी दर्ज है?"},
  "q.survivorship": {
    en: "Does the joint account have a survivor clause, such as “either or survivor”?",
    hi: "क्या संयुक्त खाते में लिखा है कि जीवित खाताधारक को राशि मिलेगी (जैसे “Either or Survivor”)?",
  },
  "q.other_holder_alive": {en: "Is another holder of the account still alive?", hi: "क्या कोई और खाताधारक जीवित है?"},
  "opt.yes": {en: "Yes", hi: "हाँ"},
  "opt.no": {en: "No", hi: "नहीं"},
  "opt.unknown": {en: "Not sure", hi: "पक्का नहीं"},
  "opt.nominee": {en: "A nominee of the account", hi: "खाते का नॉमिनी"},
  "opt.surviving_holder": {en: "A surviving holder of the account", hi: "जीवित खाताधारक"},
  "opt.legal_heir": {en: "A legal heir", hi: "कानूनी वारिस"},
  "opt.current_account": {en: "Current account", hi: "चालू खाता"},
  "opt.locker": {en: "Locker", hi: "लॉकर"},
  "opt.safe_custody": {en: "Articles in safe custody", hi: "सुरक्षित अभिरक्षा में रखी वस्तुएँ"},
  "opt.loan": {en: "Loan", hi: "ऋण"},
  "opt.other": {en: "Something else", hi: "कुछ और"},
  "opt.sbi": {en: "SBI", hi: "SBI"},
  "opt.hdfc": {en: "HDFC Bank", hi: "HDFC Bank"},
  "opt.icici": {en: "ICICI Bank", hi: "ICICI Bank"},
  "opt.savings": {en: "Savings account", hi: "बचत खाता"},
  "opt.term_deposit": {en: "Term deposit", hi: "सावधि जमा"},
  "opt.recurring_deposit": {en: "Recurring deposit", hi: "आवर्ती जमा"},
  "opt.single": {en: "One name", hi: "एक नाम"},
  "opt.joint": {en: "Joint names", hi: "संयुक्त नाम"},
  "kind.savings": {en: "savings account", hi: "बचत खाता"},
  "kind.term_deposit": {en: "term deposit", hi: "सावधि जमा"},
  "kind.recurring_deposit": {en: "recurring deposit", hi: "आवर्ती जमा"},

  // --- the plan ---
  "result.heading": {en: "Your claim plan", hi: "आपकी दावा योजना"},
  "result.retrieved": {en: "Based on documents retrieved on {date}.", hi: "{date} को प्राप्त दस्तावेज़ों पर आधारित।"},
  "fresh.ok": {
    en: "Once a day, the pages where the bank lists the documents this plan is built from are checked. Last checked {date}. No change seen since {since}.",
    hi: "दिन में एक बार बैंक के उन पेजों की जाँच होती है जिन पर वह उन दस्तावेज़ों की सूची रखता है जिनसे यह योजना बनी है। पिछली जाँच {date} को हुई। {since} से कोई बदलाव नहीं दिखा।",
  },
  "fresh.changed": {
    en: "A page where the bank lists the documents this plan is built from changed on {date}. This plan may be out of date. Before you go, check the current forms with the branch.",
    hi: "बैंक का एक पेज, जिस पर वह उन दस्तावेज़ों की सूची रखता है जिनसे यह योजना बनी है, {date} को बदला। यह योजना पुरानी हो सकती है। जाने से पहले शाखा से मौजूदा फॉर्म पूछ लें।",
  },
  "result.several": {
    en: "Where an answer is still open, more than one route is shown. Answer it in the details above to narrow it down.",
    hi: "जहाँ कोई जवाब बाकी है, वहाँ एक से अधिक रास्ते दिखते हैं। ऊपर के विवरण में उसका जवाब भरें, ताकि दिखाए गए रास्ते कम हो सकें।",
  },
  "plan.title": {en: "Account {n}: {bank}, {kind}", hi: "खाता {n}: {bank}, {kind}"},
  "threshold.label": {en: "Limit for the simplified procedure", hi: "सरल प्रक्रिया की सीमा"},
  "basis.bank_stated": {en: "Stated by the bank", hi: "बैंक ने बताई है"},
  "basis.rbi_floor": {
    en: "The lowest limit the RBI allows, not the bank's own figure",
    hi: "RBI द्वारा अनुमत न्यूनतम सीमा, बैंक की अपनी राशि नहीं",
  },
  "route.nominee_or_survivor": {en: "Claim by the nominee or the surviving holder", hi: "नॉमिनी या जीवित खाताधारक द्वारा दावा"},
  "route.legal_heir_up_to_limit": {en: "Claim by a legal heir, amount within the limit", hi: "कानूनी वारिस द्वारा दावा, राशि सीमा के भीतर"},
  "route.legal_heir_above_limit": {en: "Claim by a legal heir, amount above the limit", hi: "कानूनी वारिस द्वारा दावा, राशि सीमा से अधिक"},
  "route.will_with_probate": {en: "Claim under a will, with probate", hi: "वसीयत के तहत दावा, प्रोबेट के साथ"},
  "route.will_without_probate": {en: "Claim under a will, without probate", hi: "वसीयत के तहत दावा, बिना प्रोबेट के"},
  "route.disputed_or_restrained": {
    en: "Claim that is disputed or held by a court order",
    hi: "विवादित दावा या न्यायालय के आदेश से रुका हुआ दावा",
  },
  "branch.conditions": {en: "Conditions for this route", hi: "इस रास्ते की शर्तें"},
  "branch.packages": {en: "Plus one of these sets of documents", hi: "इसके साथ इनमें से कोई एक दस्तावेज़ सेट"},
  "branch.package": {en: "Set {n}", hi: "सेट {n}"},
  "status.met": {en: "Matches your answers", hi: "आपके जवाबों से मेल खाता है"},
  "status.unknown": {en: "Not known yet", hi: "अभी पता नहीं"},
  "need.required": {en: "Documents you need", hi: "आवश्यक दस्तावेज़"},
  "need.if_applicable": {en: "Documents needed only in some situations", hi: "कुछ स्थितियों में ही आवश्यक दस्तावेज़"},
  "need.bank_may_ask": {en: "Documents the bank may also ask for", hi: "बैंक ये दस्तावेज़ भी माँग सकता है"},
  "checklist.any_one": {en: "Any one of these:", hi: "इनमें से कोई एक:"},
  "doc.name": {en: "Its name at the bank:", hi: "बैंक में इसका नाम:"},
  "doc.form": {en: "Form:", hi: "फॉर्म:"},
  "group.check": {en: "Check with the bank", hi: "बैंक से पूछ लें"},
  "group.know": {en: "Good to know", hi: "जानने लायक"},
  "group.policy": {en: "Bank policy", hi: "बैंक की नीति"},
  "sources.heading": {en: "Sources", hi: "स्रोत"},
  "ref.label": {en: "Source {n}", hi: "स्रोत {n}"},
  "dated.as_of": {en: "as of {date}", hi: "{date} की स्थिति के अनुसार"},
  "dated.retrieved": {en: "retrieved {date}", hi: "{date} को प्राप्त"},

  // --- questions about the documents ---
  "ask.heading": {en: "Ask about the documents", hi: "दस्तावेज़ों के बारे में पूछें"},
  "ask.label": {en: "Your question", hi: "आपका सवाल"},
  "ask.hint": {
    en: "The answer is the passage from the RBI or bank document that matches your question, with its source. If the documents do not cover it, you are told so.",
    hi: "उत्तर में RBI या बैंक के दस्तावेज़ का वह अंश दिखाया जाता है जो आपके सवाल से मेल खाता है, स्रोत के साथ। दस्तावेज़ों में वह न हो तो यही बताया जाता है।",
  },
  "ask.send": {en: "Find the passage", hi: "अंश खोजें"},
  "ask.working": {en: "Looking in the documents", hi: "दस्तावेज़ों में खोजा जा रहा है"},
  "ask.found": {en: "From the documents:", hi: "दस्तावेज़ों से:"},
  "ask.none": {
    en: "The documents held here do not answer this. Ask the bank branch.",
    hi: "यहाँ रखे दस्तावेज़ों में इसका उत्तर नहीं है। बैंक की शाखा से पूछें।",
  },
  "ask.source": {en: "Source:", hi: "स्रोत:"},
  "ask.ai": {
    en: "Your question is sent to a third-party AI service to find the matching passage. Leave out names, account numbers, Aadhaar, PAN and phone numbers.",
    hi: "मेल खाने वाला अंश खोजने के लिए आपका सवाल एक बाहरी AI सेवा को भेजा जाता है। नाम, खाता संख्या, आधार, PAN और फोन नंबर न लिखें।",
  },

  // --- the letter page (letter-view.js): a bank's letter read for what it asks for ---
  "letter.heading": {en: "Read a letter from the bank", hi: "बैंक का पत्र पढ़ें"},
  "letter.hint": {
    en: "Type or paste the part of the bank's letter that asks for something. The page lists what is asked. Under each item it shows what the bank's own documents and the RBI say.",
    hi: "पत्र का वह हिस्सा लिखें या चिपकाएँ जिसमें बैंक कुछ माँग रहा है। पेज बताएगा कि क्या माँगा गया है। हर बात के नीचे दिखाया जाएगा कि बैंक के अपने दस्तावेज़ और RBI क्या कहते हैं।",
  },
  "letter.bank": {en: "Which bank sent the letter?", hi: "यह पत्र किस बैंक ने भेजा है?"},
  "letter.label": {en: "Words of the letter", hi: "पत्र के शब्द"},
  "letter.ai": {
    en: "Your letter is sent to a third-party AI service to find what it asks for. Leave out names, account numbers, Aadhaar, PAN and phone numbers.",
    hi: "आपका पत्र यह खोजने के लिए एक बाहरी AI सेवा को भेजा जाता है कि उसमें क्या माँगा गया है। नाम, खाता संख्या, आधार, PAN और फोन नंबर न लिखें।",
  },
  "letter.hides": {
    en: "The site hides long numbers, PANs and email addresses before the letter goes to the AI service. Names and short numbers are not hidden.",
    hi: "साइट पत्र को AI सेवा के पास भेजने से पहले उसमें लंबी संख्याएँ, PAN और ईमेल पते छिपा देती है। नाम और छोटी संख्याएँ नहीं छिपाई जातीं।",
  },
  "letter.send": {en: "Read the letter", hi: "पत्र पढ़ें"},
  "letter.working": {en: "Reading the letter", hi: "पत्र पढ़ा जा रहा है"},
  "letter.asks": {en: "What the letter asks for", hi: "पत्र में क्या माँगा गया है"},
  "letter.says": {en: "The letter says:", hi: "पत्र में लिखा है:"},
  "letter.doc": {en: "Document:", hi: "दस्तावेज़:"},
  "letter.nopassage": {
    en: "The documents held here do not mention this. The bank may still ask for it. Ask the bank branch.",
    hi: "यहाँ रखे दस्तावेज़ों में इसका ज़िक्र नहीं है। बैंक फिर भी इसे माँग सकता है। बैंक की शाखा से पूछें।",
  },
  "letter.empty": {
    en: "Nothing in this letter could be picked out as a request. Read it yourself, or ask the bank branch.",
    hi: "इस पत्र में से कोई माँग नहीं छाँटी जा सकी। खुद पढ़ें, या बैंक की शाखा से पूछें।",
  },
  "letter.hidden": {
    en: "Long numbers, PANs and email addresses hidden before reading: {n}",
    hi: "पढ़ने से पहले छिपाई गई लंबी संख्याएँ, PAN और ईमेल पते: {n}",
  },
  "letter.reply": {en: "A draft reply", hi: "जवाब का मसौदा"},
  "letter.reply.hint": {
    en: "Copy this draft. Fill in the parts inside [ ] before you send it. It is in English. It is not legal advice, and the bank's current policy governs.",
    hi: "इस मसौदे को कॉपी करें। भेजने से पहले [ ] के अंदर के हिस्से भरें। यह अंग्रेज़ी में है। यह कानूनी सलाह नहीं है, और बैंक की मौजूदा नीति ही मान्य है।",
  },

  // --- when the text is refused or something goes wrong ---
  "reject.empty": {en: "There is nothing to read yet. Write something first.", hi: "अभी पढ़ने के लिए कुछ नहीं है। पहले कुछ लिखें।"},
  "reject.too_long": {en: "That is too long. Use {max} characters or fewer.", hi: "यह बहुत लंबा है। {max} या उससे कम अक्षर लिखें।"},
  "reject.long_number": {
    en: "The text has a long number. Remove account numbers, Aadhaar and phone numbers, then try again.",
    hi: "पाठ में लंबी संख्या है। खाता संख्या, आधार और फोन नंबर हटाकर फिर कोशिश करें।",
  },
  "reject.pan": {en: "The text looks like it has a PAN. Remove it, then try again.", hi: "पाठ में PAN जैसा कुछ दिख रहा है। उसे हटाकर फिर कोशिश करें।"},
  "reject.email": {en: "The text has an email address. Remove it, then try again.", hi: "पाठ में ईमेल पता है। उसे हटाकर फिर कोशिश करें।"},
  "reject.no_bank": {en: "Choose the bank that sent the letter.", hi: "चुनें कि पत्र किस बैंक ने भेजा है।"},
  "error.heading": {en: "These items need your attention", hi: "इन बातों पर ध्यान दें"},
  "error.amounts": {en: "Some amounts are not valid. Fix the items listed.", hi: "कुछ राशियाँ सही नहीं हैं। बताई गई बातें ठीक करें।"},
  "amount.number": {
    en: "Use digits only, for example 250000 or 2,50,000.",
    hi: "केवल अंक लिखें, जैसे 250000 या 2,50,000।",
  },
  "amount.too_big": {en: "That amount is too large. Check the number of zeros.", hi: "यह राशि बहुत बड़ी है। शून्य की संख्या जाँचें।"},
  "amount.order": {
    en: "“At most” must not be less than “At least”.",
    hi: "“अधिक से अधिक” राशि “कम से कम” राशि से कम नहीं होनी चाहिए।",
  },
  "error.reason": {en: "Reason, in English:", hi: "कारण, अंग्रेज़ी में:"},
  "error.not_covered": {en: "This situation is not covered yet.", hi: "यह स्थिति अभी शामिल नहीं है।"},
  "error.invalid_request": {
    en: "The request was not in the expected form. Reload the page and try again.",
    hi: "अनुरोध अपेक्षित रूप में नहीं था। पेज फिर से खोलकर कोशिश करें।",
  },
  "error.too_large": {en: "The request was too large. Shorten your text and try again.", hi: "अनुरोध बहुत बड़ा था। पाठ छोटा करके फिर कोशिश करें।"},
  "error.not_found": {en: "That page does not exist.", hi: "यह पेज मौजूद नहीं है।"},
  "error.method_not_allowed": {en: "That action is not allowed here.", hi: "यह कार्रवाई यहाँ मान्य नहीं है।"},
  "error.incomplete": {
    en: "Some details are still missing. Answer each item listed.",
    hi: "कुछ विवरण अभी बाकी हैं। बताई गई हर बात का जवाब दें।",
  },
  "error.rejected": {en: "That text could not be used.", hi: "यह पाठ इस्तेमाल नहीं किया जा सका।"},
  "error.intake_unavailable": {
    en: "Reading text is switched off on this site. Fill in the answers yourself.",
    hi: "इस साइट पर लिखा पाठ पढ़ना बंद है। जवाब खुद भरें।",
  },
  "error.intake_failed": {
    en: "Your text could not be read this time. Try again, or fill in the answers yourself.",
    hi: "आपका पाठ इस बार पढ़ा नहीं जा सका। फिर कोशिश करें, या जवाब खुद भरें।",
  },
  "error.ask_unavailable": {en: "Questions about the documents are switched off on this site.", hi: "इस साइट पर दस्तावेज़ों के बारे में सवाल पूछना बंद है।"},
  "error.ask_failed": {en: "Your question could not be answered this time. Try again.", hi: "आपके सवाल का उत्तर इस बार नहीं मिल सका। फिर कोशिश करें।"},
  "error.decode_unavailable": {en: "Reading a bank letter is switched off on this site.", hi: "इस साइट पर बैंक का पत्र पढ़ना बंद है।"},
  "error.decode_failed": {en: "The letter could not be read this time. Try again.", hi: "पत्र इस बार पढ़ा नहीं जा सका। फिर कोशिश करें।"},
  "error.rate_limited": {
    en: "Too many requests from your connection. Wait a minute, then try again.",
    hi: "आपके कनेक्शन से बहुत ज़्यादा अनुरोध आए हैं। एक मिनट रुककर फिर कोशिश करें।",
  },
  "error.daily_limit": {
    en: "The limit for reading text and answering questions has been reached for today. Try again tomorrow.",
    hi: "आज के लिए पाठ पढ़ने और सवालों के उत्तर देने की सीमा पूरी हो गई है। कल फिर कोशिश करें।",
  },
  "error.server_error": {en: "Something went wrong on the server. Try again in a moment.", hi: "सर्वर पर कुछ गड़बड़ हो गई। थोड़ी देर बाद फिर कोशिश करें।"},
  "error.network": {
    en: "The site could not be reached. Check your connection and try again.",
    hi: "साइट से संपर्क नहीं हो सका। अपना कनेक्शन जाँचकर फिर कोशिश करें।",
  },
  "error.generic": {en: "Something went wrong. Try again.", hi: "कुछ गड़बड़ हो गई। फिर कोशिश करें।"},

  // The privacy and terms page (privacy.js). Each paragraph is a claim about the code: web_tests/strings.test.mjs pins the words it rests on, and a test elsewhere shows it.
  "privacy.title": {en: "Privacy and terms", hi: "गोपनीयता और शर्तें"},
  "privacy.home": {en: "Back to Claim Navigator", hi: "क्लेम नेविगेटर पर वापस जाएँ"},
  "privacy.what.heading": {en: "What this is", hi: "यह क्या है"},
  "privacy.what.body": {
    en: "Claim Navigator is a free guide for families. It shows the claim route and the documents that SBI, HDFC Bank and ICICI Bank ask for when the holder of a savings account or deposit has died. There is no login and there are no adverts, and it takes no payment.",
    hi: "क्लेम नेविगेटर परिवारों के लिए एक मुफ़्त मार्गदर्शिका है। यह बताती है कि बचत खाते या जमा के धारक की मृत्यु होने पर SBI, HDFC Bank और ICICI Bank में दावे का कौन-सा रास्ता है और कौन-से दस्तावेज़ माँगे जाते हैं। इसमें न लॉगिन है, न विज्ञापन, और यह कोई भुगतान नहीं लेती।",
  },
  "privacy.what.operator": {
    en: "It is run by {operator}, an individual. It is planned to stay up until 31 December 2026 and may change or stop before then.",
    hi: "इसका संचालन एक व्यक्ति, {operator}, द्वारा किया जाता है। इसे 31 दिसंबर 2026 तक चालू रखने का इरादा है; उससे पहले यह बदल सकता है या बंद हो सकता है।",
  },
  "privacy.what.age": {
    en: "It is written for adults. It is not meant for children to use.",
    hi: "यह वयस्कों के लिए लिखी गई है। इसे बच्चों के उपयोग के लिए नहीं बनाया गया है।",
  },
  "privacy.send.heading": {en: "What you type, and where it goes", hi: "आप जो लिखते हैं और वह कहाँ जाता है"},
  "privacy.send.body": {
    en: "The text you write about your situation, and any question you ask, are sent from your browser to this site's server, and from there through a gateway to a language model on Amazon Bedrock (part of Amazon Web Services). The reply comes back the same way. The assistant that answers questions about your case, where this page offers one, works the same way and also sends the answers on your card and what the rules worked out from them. Working out the plan from the card is done on this site's server by fixed rules and sends nothing to a model.",
    hi: "अपनी स्थिति के बारे में आप जो लिखते हैं और जो सवाल पूछते हैं, वे आपके ब्राउज़र से इस साइट के सर्वर को भेजे जाते हैं, और वहाँ से एक गेटवे के ज़रिए Amazon Bedrock (Amazon Web Services का हिस्सा) पर एक भाषा मॉडल को। जवाब उसी रास्ते से लौटता है। आपके मामले पर सवालों के जवाब देने वाला सहायक, जहाँ यह पेज उसे देता है, इसी तरह काम करता है और आपके कार्ड के जवाब और उनसे नियमों के निकाले नतीजे भी भेजता है। कार्ड से योजना बनाने का काम इस साइट का सर्वर तय नियमों से करता है, और उसमें कुछ भी किसी मॉडल को नहीं भेजा जाता।",
  },
  "privacy.send.screen": {
    en: "Text that looks like a long number or a PAN is turned back before anything is sent. This cannot catch names, so leave those out yourself.",
    hi: "लंबी संख्या या PAN जैसा दिखने वाला पाठ भेजे जाने से पहले लौटा दिया जाता है। यह नाम नहीं पहचान सकता, इसलिए नाम आप खुद न लिखें।",
  },
  "privacy.send.letter": {
    en: "A bank's letter, where this page lets you read one, goes the same way. Before it is sent, this site's server hides long numbers, PANs and email addresses in it, and the page tells you how many it hid. Names and short numbers are not hidden, so leave those out yourself. This site holds the letter only while it is read. The draft reply is put together on this site's server from fixed wording, the letter's own words and the documents' sources. No model writes it, and nothing is stored.",
    hi: "बैंक का पत्र, जहाँ यह पेज उसे पढ़ने की सुविधा देता है, इसी तरह भेजा जाता है। भेजे जाने से पहले इस साइट का सर्वर उसमें से लंबी संख्याएँ, PAN और ईमेल पते छिपा देता है, और पेज बताता है कि कितने छिपाए गए। नाम और छोटी संख्याएँ नहीं छिपाई जातीं, इसलिए उन्हें आप खुद न लिखें। यह साइट पत्र को केवल पढ़े जाने तक रखती है। जवाब का मसौदा इस साइट के सर्वर पर तय शब्दों, पत्र के अपने शब्दों और दस्तावेज़ों के स्रोतों से बनता है। उसे कोई मॉडल नहीं लिखता, और कुछ भी रखा नहीं जाता।",
  },
  "privacy.send.theirs": {
    en: "This site cannot see or control what the gateway or Amazon keeps, or where in the world your text is processed, which may be outside India. Their own terms apply.",
    hi: "गेटवे या Amazon क्या रखता है, और आपका लिखा पाठ दुनिया में कहाँ प्रोसेस होता है, जो भारत के बाहर भी हो सकता है, इसे यह साइट न देख सकती है और न नियंत्रित कर सकती है। उन पर उनकी अपनी शर्तें लागू होती हैं।",
  },
  "privacy.send.voice": {
    en: "Where this page offers voice input, your recording is sent from your browser to this site's server, and from there to a third-party speech-to-text service, the Meta Model API, which turns it into text. This site holds the recording only while the request is handled and does not keep it or the text that comes back. The text is put in the box on the page for you to check, and goes anywhere else only as text you typed would. The speech service may keep the recording and may use it to improve its products, including AI models. This site cannot see, control or delete that, and the service's own terms apply. A recording is not screened before it is sent, so do not say names, account numbers, Aadhaar, PAN or phone numbers. Voice input is for people aged 18 or over. The speech service does not allow voice input from some countries, among them China, Pakistan and Russia. You can type instead.",
    hi: "जहाँ यह पेज बोलकर लिखने की सुविधा देता है, वहाँ आपकी रिकॉर्डिंग आपके ब्राउज़र से इस साइट के सर्वर को भेजी जाती है, और फिर सर्वर से एक बाहरी स्पीच-टू-टेक्स्ट सेवा (Meta Model API) को, जो उसे पाठ में बदलती है। यह साइट रिकॉर्डिंग को केवल अनुरोध पूरा होने तक रखती है; उसके बाद न रिकॉर्डिंग रखती है, न उससे बना पाठ। वह पाठ पेज के बॉक्स में आपके जाँचने के लिए रखा जाता है, और आगे केवल उसी तरह जाता है जैसे आपका टाइप किया हुआ पाठ जाता है। वह स्पीच-टू-टेक्स्ट सेवा रिकॉर्डिंग को रख सकती है और अपने उत्पादों को बेहतर बनाने में, जिनमें AI मॉडल भी शामिल हैं, उसका इस्तेमाल कर सकती है। इसे यह साइट न देख सकती है, न नियंत्रित कर सकती है और न मिटा सकती है, और उस सेवा की अपनी शर्तें लागू होती हैं। भेजे जाने से पहले रिकॉर्डिंग की जाँच नहीं होती, इसलिए नाम, खाता संख्या, आधार, PAN या फोन नंबर न बोलें। बोलकर लिखने की सुविधा 18 साल या उससे अधिक उम्र के लोगों के लिए है। वह स्पीच-टू-टेक्स्ट सेवा कुछ देशों से बोलकर लिखने की अनुमति नहीं देती, जैसे चीन, पाकिस्तान और रूस। आप चाहें तो इसकी जगह टाइप कर सकते हैं।",
  },
  "privacy.send.listen": {
    en: "This page shows a “Listen” button only when your browser has a voice for the page's language. The button reads out the page's own fixed text. It never reads out what you typed, a plan or an answer. The voice is your browser's, not this site's, and this site sends nothing to any speech service for it. If your browser uses an online voice, the browser sends the text being read to its maker's text-to-speech service. This site cannot see or control that, and the browser maker's own terms apply.",
    hi: "“सुनें” बटन तभी दिखता है जब आपके ब्राउज़र में पेज की भाषा के लिए आवाज़ हो। यह बटन पेज का अपना तय पाठ पढ़कर सुनाता है। आपका टाइप किया हुआ पाठ, कोई योजना या कोई उत्तर इससे कभी नहीं पढ़ा जाता। आवाज़ आपके ब्राउज़र की है, इस साइट की नहीं, और इसके लिए यह साइट किसी स्पीच सेवा को कुछ नहीं भेजती। अगर आपका ब्राउज़र ऑनलाइन आवाज़ इस्तेमाल करता है, तो पढ़ा जा रहा पाठ ब्राउज़र की ओर से उसके निर्माता की उस सेवा को भेजा जाता है जो पाठ को आवाज़ में बदलती है। इसे यह साइट न देख सकती है और न नियंत्रित कर सकती है, और ब्राउज़र के निर्माता की अपनी शर्तें लागू होती हैं।",
  },
  "privacy.send.watch": {
    en: "Where this page shows when a bank's pages were last checked, a web-page checking service, Olostep, looks once a day at some public pages of the banks, the ones where they list the documents this plan is built from, and records whether each page changed. This site's server may ask Olostep for that record when the page is opened. The page shows only dates and whether a page changed. Nothing you write or choose is sent to Olostep, and Olostep does not see your browser. The check covers only the listing page, so a file replaced at the same address may not show up as a change. Olostep's own terms apply.",
    hi: "जहाँ यह पेज बताता है कि बैंक के पेज पिछली बार कब जाँचे गए, वहाँ एक वेब-पेज जाँचने वाली सेवा, Olostep, दिन में एक बार बैंकों के कुछ सार्वजनिक पेज देखती है, यानी वे पेज जिन पर बैंक उन दस्तावेज़ों की सूची रखते हैं जिनसे यह योजना बनी है, और दर्ज करती है कि हर पेज बदला या नहीं। पेज खुलने पर इस साइट का सर्वर Olostep से वह दर्ज किया हुआ ब्योरा माँग सकता है। पेज पर केवल तारीख़ें दिखती हैं और यह कि कोई पेज बदला या नहीं। आप जो लिखते या चुनते हैं, उसमें से कुछ भी Olostep को नहीं भेजा जाता, और Olostep आपका ब्राउज़र नहीं देखती। यह जाँच केवल सूची वाले पेज की है, इसलिए उसी पते पर बदली गई फ़ाइल बदलाव के रूप में न दिखे, ऐसा हो सकता है। Olostep की अपनी शर्तें लागू होती हैं।",
  },
  "privacy.keeps.heading": {en: "What this site keeps", hi: "यह साइट क्या रखती है"},
  "privacy.keeps.nothing": {
    en: "This site does not keep what you type. It is held only while your request is handled and is not written to a file or a database. This site sets no cookies and keeps nothing you type or choose in your browser's storage. It loads nothing from any other website: no analytics, no adverts, no outside fonts or scripts.",
    hi: "यह साइट आपका लिखा हुआ नहीं रखती। वह केवल तब तक रहता है जब तक आपका अनुरोध संभाला जाता है, और किसी फ़ाइल या डेटाबेस में नहीं लिखा जाता। यह साइट कोई कुकी नहीं बनाती और आपका टाइप किया या चुना हुआ कुछ भी आपके ब्राउज़र के स्टोरेज में नहीं रखती। यह किसी दूसरी वेबसाइट से कुछ नहीं लेती: न एनालिटिक्स, न विज्ञापन, न बाहरी फ़ॉन्ट या स्क्रिप्ट।",
  },
  "privacy.keeps.copy": {
    en: "This site saves a copy of the page's own files (its code, its fixed wording and its styles) in your browser's storage, so that the page opens quickly and still opens if your connection drops. The copy holds nothing about your case. It is replaced when the site is updated, and you can remove it by clearing this site's data in your browser's settings. With no connection the page opens, but reading your text, making a plan and answering a question all need this site's server, so they work again only once you are back online.",
    hi: "यह साइट पेज की अपनी फ़ाइलों (उसका कोड, उसके तय शब्द और उसकी स्टाइल) की एक प्रति आपके ब्राउज़र के स्टोरेज में रखती है, ताकि पेज जल्दी खुले और कनेक्शन टूटने पर भी खुल जाए। इस प्रति में आपके मामले की कोई जानकारी नहीं होती। साइट के अपडेट होने पर यह प्रति बदल दी जाती है, और आप अपने ब्राउज़र की सेटिंग में इस साइट का डेटा मिटाकर इसे हटा सकते हैं। कनेक्शन न होने पर पेज खुल जाएगा, लेकिन आपका लिखा पाठ पढ़ने, योजना बनाने और सवाल का जवाब देने के लिए इस साइट के सर्वर की ज़रूरत होती है, इसलिए ये काम तभी होंगे जब आप दोबारा ऑनलाइन होंगे।",
  },
  "privacy.keeps.logs": {
    en: "If something fails, the server writes a short log line that names the kind of failure and the place in the code. That log never holds anything you typed.",
    hi: "कुछ गड़बड़ होने पर सर्वर एक छोटी लॉग पंक्ति लिखता है, जिसमें लिखा होता है कि गड़बड़ किस तरह की थी और कोड में कहाँ। उस लॉग में आपका लिखा कुछ भी कभी नहीं होता।",
  },
  "privacy.keeps.counts": {
    en: "To stop one person using up the service for everyone, the server counts, in its memory only, how many times each network address has used the model. The counts are lost when the server restarts.",
    hi: "कोई एक व्यक्ति सबके लिए सेवा खत्म न कर दे, इसलिए सर्वर केवल अपनी मेमोरी में गिनता है कि हर नेटवर्क पते से मॉडल कितनी बार इस्तेमाल हुआ। सर्वर के दोबारा चालू होने पर ये गिनतियाँ मिट जाती हैं।",
  },
  "privacy.keeps.host": {
    en: "The company that hosts this site may keep ordinary logs of visits (network address, page asked for, time). This site does not control those logs.",
    hi: "जो कंपनी इस साइट को होस्ट करती है, वह साइट पर हुई विज़िट के सामान्य लॉग रख सकती है (नेटवर्क पता, माँगा गया पेज, समय)। इन लॉग पर इस साइट का नियंत्रण नहीं है।",
  },
  "privacy.terms.heading": {en: "Terms", hi: "शर्तें"},
  "privacy.terms.sources": {
    en: "Routes and document lists come from the published documents of the banks and the RBI, as they stood on the date each plan shows. Banks change their rules and may decide a case differently, and this guide can be incomplete or wrong for your case. Check with the branch before you act.",
    hi: "रास्ते और दस्तावेज़ों की सूची बैंकों और RBI के प्रकाशित दस्तावेज़ों से ली गई है, उस तारीख़ के अनुसार जो हर योजना में दिखाई गई है। बैंक अपने नियम बदलते हैं और किसी मामले में अलग फ़ैसला ले सकते हैं, और यह मार्गदर्शिका आपके मामले के लिए अधूरी या गलत हो सकती है। कोई कदम उठाने से पहले शाखा से पूछ लें।",
  },
  "privacy.terms.extracts": {
    en: "The quotations this site shows are short extracts from documents published by the RBI, SBI, HDFC Bank and ICICI Bank. Those documents belong to their publishers. Each extract is shown word for word, with the document it comes from named, and the publishers have not been asked for permission to quote them. A publisher that wants an extract taken down can write to the address below.",
    hi: "इस साइट पर प्रदर्शित उद्धरण, भारतीय रिज़र्व बैंक (RBI) तथा SBI, HDFC Bank और ICICI Bank द्वारा प्रकाशित दस्तावेज़ों से लिए गए संक्षिप्त अंश हैं। इन दस्तावेज़ों का स्वामित्व उनके संबंधित प्रकाशकों के पास है। प्रत्येक अंश को उस मूल दस्तावेज़ के नाम के साथ शब्दशः प्रस्तुत किया गया है, जिससे उसे लिया गया है। इन अंशों को उद्धृत करने के लिए संबंधित प्रकाशकों से अनुमति नहीं ली गई है। यदि कोई प्रकाशक किसी अंश को हटवाना चाहता है, तो वह नीचे दिए गए संपर्क पते पर अनुरोध भेज सकता है।",
  },
  "privacy.terms.access": {
    en: "This site cannot reach any account or move any money. Access comes only from the bank, through its own claim process. This site never asks for a password, an account number or a login.",
    hi: "यह साइट किसी खाते तक नहीं पहुँच सकती और कोई पैसा नहीं निकाल या भेज सकती। खाते तक पहुँच केवल बैंक से, उसकी अपनी दावा प्रक्रिया के ज़रिए मिलती है। यह साइट कभी पासवर्ड, खाता संख्या या लॉगिन नहीं माँगती।",
  },
  "privacy.contact.heading": {en: "Contact", hi: "संपर्क"},
  "privacy.contact": {en: "Questions, or something on this page that looks wrong:", hi: "सवाल हों, या इस पेज पर कुछ गलत दिखे, तो लिखें:"},
};

export const has = (key) => Object.hasOwn(STRINGS, key);

// {name} in a text is filled from vars, in one pass, so a value that looks like a placeholder is left as it is. A value not
// given stays visible as {name}, so a missing one shows in the page and in a test. Any language but "hi" reads as English.
export function t(key, lang, vars = {}) {
  if (!has(key)) throw new Error(`no page string "${key}"`);
  return STRINGS[key][lang === "hi" ? "hi" : "en"].replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
}

// The language a link asks for in its query (?lang=hi): one of the page's own, else English. Nothing is kept; a link carries the choice to the next page.
export function startLang(search) {
  const asked = new URLSearchParams(search).get("lang");
  return LANGS.includes(asked) ? asked : "en";
}
