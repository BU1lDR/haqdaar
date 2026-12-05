// Every sentence the page says, in English and in Hindi, as plain data. No DOM, so node can test it (web_tests/strings.test.mjs).
// Names are dotted ("card.account"); the test checks the table against the card, the contract and the server's own error names,
// so a text the page can be asked for but does not have fails there and not in front of a reader.

export const LANGS = ["en", "hi"];
export const LANG_NAMES = {en: "English", hi: "हिंदी"}; // each in its own script, so a Hindi reader finds it

// The author, who reads Hindi, has read every Hindi line below but those in UNREVIEWED: all of it on 28 Nov 2026 and, for the lines added since, on 30 Nov, 3 Dec and 4 Dec 2026 (the last 31, six of them changed, and then the three
// of that day's later slices: two cut down and one new; not an independent review, and a language review does not check a bank's rule). A Hindi line added or changed without that review goes in UNREVIEWED:
// while one waits the flag is false and "Listen" stays silent in Hindi. The page itself says nothing of the review (the user, 4 Dec 2026). When the author has seen it, take it out of the list.
// The gathering list and the stamps on the sources keep their own UNREVIEWED (static/extras/gather/strings.js, static/sources.js), and a line of the rule engine's Hindi
// (engine/texts.json) that waits is named in web_tests/strings.test.mjs (ENGINE_WAITING): the flag is true only when all of them are empty, and that test ties the flag to them.
// Waiting since 4 Dec 2026: the title of the card once it is folded under a plan ("Your answers (change)"), a line the author has not seen; and three lines whose wording changed, because the name in them is
// now HaqDaar, in Latin letters in both languages: the title in Hindi, the way back from the privacy page and the privacy page's first paragraph.
// Waiting since 5 Dec 2026: the words "lakh" and "crore", which the page puts after an amount it says back under the boxes (words the author has read in longer lines), and Help's count of the
// steps, "three" ("तीन") where the line the author had read said "four": the question box moved under the plan and is no step; and the privacy page's sentence on what the site keeps, where "to chat" ("चैट करने")
// became "to ask a question" ("सवाल पूछने"): the page has no Chat.
// Waiting since 5 Dec 2026 as well (the bar is one slim row): its label, "Help and steps" ("मदद और चरण"), and the word under each step's circle, "Questions", "Check" and "Plan" ("सवाल", "जाँच", "योजना"): words the author
// has read in other lines, put together in a way that is new.
// Waiting since 5 Dec 2026 as well (the amount's question): the two answers about a bank's limit, "Less than {limit}" and "More than {limit}" ("{limit} से कम", "{limit} से अधिक"; the page puts the limit in, as "₹15 लाख"),
// and the heading over the two boxes, "I know the exact amount" ("मुझे सही रकम पता है।", the author's own wording of 5 Dec 2026): "से कम" and "अधिक" are words the author has read in other lines, put together in a way that is new.
export const UNREVIEWED = ['card.answers', 'app.title', 'privacy.home', 'privacy.what.body', 'amount.lakh', 'amount.crore', 'help.steps', 'privacy.keeps.nothing', 'bar.label', 'steps.intake', 'steps.card', 'steps.result', 'amount.less', 'amount.more', 'amount.know'];
export const HINDI_REVIEWED = false;

// A Hindi line keeps SBI, HDFC, ICICI, Bank, RBI, PAN and AI in Latin, plus the passbook's own words "Either or Survivor",
// and nothing else (the test enforces it).
// {name} is filled by t(); a text and its Hindi form ask for the same names.
export const STRINGS = {
  // --- the page and what it always says ---
  "app.title": {en: "HaqDaar", hi: "HaqDaar"},
  "app.purpose": {
    en: "Find out how to make a claim on a savings account or deposit after the holder has died. See which documents each bank needs.",
    hi: "बचत खाते या जमा के धारक की मृत्यु के बाद दावा कैसे करें, यह जानिए। देखिए कि हर बैंक को कौन-से दस्तावेज़ चाहिए।",
  },
  "app.how": {
    en: "Routes and document lists come from fixed rules based on RBI and bank documents. An AI model never decides them.",
    hi: "रास्ते और दस्तावेज़ों की सूचियाँ RBI और बैंकों के दस्तावेज़ों पर आधारित तय नियमों से बनती हैं। इन्हें कोई AI मॉडल तय नहीं करता।",
  },
  "app.nosave": {
    en: "Your answers stay in this tab until you close it. The words you type are never saved in your browser.",
    hi: "आपके जवाब इस टैब में तब तक रहते हैं, जब तक आप टैब बंद नहीं करते। आपके लिखे शब्द आपके ब्राउज़र में कभी नहीं सहेजे जाते।",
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
  "bar.label": {en: "Help and steps", hi: "मदद और चरण"},
  "bar.home": {en: "Start again", hi: "फिर से शुरू करें"},
  "bar.help": {en: "Help", hi: "मदद"},
  "bar.listen": {en: "Listen", hi: "सुनें"},
  "bar.stop": {en: "Stop", hi: "रोकें"},
  "help.title": {en: "Help", hi: "मदद"},
  "help.steps": {en: "The page has three steps, one under the other:", hi: "इस पेज में तीन चरण हैं, एक के नीचे एक:"},
  "help.circles": {en: "To go to a step, press its circle at the top.", hi: "किसी चरण पर जाने के लिए ऊपर उसका गोल बटन दबाएँ।"},
  "help.again": {en: "To clear everything and begin again, press “{button}”.", hi: "सब कुछ मिटाकर फिर से शुरू करने के लिए “{button}” दबाएँ।"},
  "help.close": {en: "Close", hi: "बंद करें"},
  "steps.label": {en: "Steps", hi: "चरण"},
  "steps.intake": {en: "Questions", hi: "सवाल"},
  "steps.card": {en: "Check", hi: "जाँच"},
  "steps.result": {en: "Plan", hi: "योजना"},
  "ready.count": {en: "{n} of {total} documents ready", hi: "{total} में से {n} दस्तावेज़ तैयार"},
  "ticks.hint": {
    en: "Tick a document when you have it ready. The ticks stay in this tab until you close it.",
    hi: "जब कोई दस्तावेज़ आपके पास तैयार हो, तो उसे टिक करें। टिक इस टैब में तब तक रहते हैं, जब तक आप टैब बंद नहीं करते।",
  },
  "hindi.fallback": {
    en: "Some of the text below is only available in English.",
    hi: "नीचे का कुछ पाठ केवल अंग्रेज़ी में उपलब्ध है।",
  },
  "text.counter": {en: "{n} of {max} characters", hi: "{max} में से {n} अक्षर"},

  // --- the first screen ---
  // start.line is the first sentence of app.purpose, word for word in both languages, so it needs no new review; the second sentence is said in Help.
  "start.line": {
    en: "Find out how to make a claim on a savings account or deposit after the holder has died.",
    hi: "बचत खाते या जमा के धारक की मृत्यु के बाद दावा कैसे करें, यह जानिए।",
  },
  "start.words": {en: "Tell us in your own words", hi: "अपने शब्दों में बताइए"},
  "start.more": {en: "How it works", hi: "यह कैसे काम करता है"},

  // --- describing the situation ---
  "intake.heading": {en: "Describe your situation", hi: "अपनी स्थिति बताइए"},
  "intake.label": {en: "Write what happened in your own words", hi: "जो हुआ, उसे अपने शब्दों में लिखें"},
  "intake.hint": {
    en: "English, Hindi or Hinglish. Say which banks, what kind of accounts, and whether there is a nominee or a will.",
    hi: "अंग्रेज़ी, हिंदी या हिंग्लिश में लिखें। बताएँ कि कौन-से बैंक हैं, खाते किस तरह के हैं, और नॉमिनी या वसीयत है या नहीं।",
  },
  "intake.read": {en: "Fill in the details from my text", hi: "मेरे लिखे से विवरण भरें"},
  "intake.sample": {en: "Try an example", hi: "एक उदाहरण आज़माएँ"},
  "flow.start": {en: "Answer the questions", hi: "सवालों के जवाब दें"},
  "flow.progress": {en: "Question {n} of {total}", hi: "{total} में से सवाल {n}"},
  "flow.another": {en: "Is there another account?", hi: "क्या कोई और खाता है?"},
  "flow.back": {en: "Back", hi: "वापस"},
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
  "card.answers": {en: "Your answers (change)", hi: "आपके जवाब (बदलें)"},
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
  // Asked before the page is cleared: a statement, then what each button does.
  "confirm.keep": {en: "Keep my answers", hi: "मेरे जवाब रहने दें"},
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
    en: "Did the person also have any of these at the bank?",
    hi: "जिनका निधन हुआ है, क्या उनका बैंक में इनमें से कुछ और भी था?",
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
    hi: "बैंक का एक पेज, जिस पर वह उन दस्तावेज़ों की सूची रखता है जिनसे यह योजना बनी है, {date} को बदला। यह योजना पुरानी हो सकती है। जाने से पहले शाखा से मौजूदा फॉर्म पता कर लें।",
  },
  "result.several": {
    en: "Where an answer is still open, more than one route is shown. Answer it in the details above to narrow it down.",
    hi: "जहाँ कोई जवाब बाकी है, वहाँ एक से अधिक रास्ते दिखते हैं। ऊपर के विवरण में उसका जवाब भरें, ताकि दिखाए गए रास्ते कम हो सकें।",
  },
  "plan.title": {en: "Account {n}: {bank}, {kind}", hi: "खाता {n}: {bank}, {kind}"},
  // The limit is said inside the two legal-heir routes, as one sentence under the route's name (render.js route()): {limit} is limit.of.* with the amount in it.
  // "only if" while the balance is not known; "so ... applies" only when the engine has the balance on that side. "Within" and "above" are the route's own words
  // (route.legal_heir_*_limit): a balance of exactly the limit is within it.
  "limit.up.met": {en: "The money is within {limit}, so the simpler process applies.", hi: "राशि {limit} के भीतर है, इसलिए सरल प्रक्रिया लागू होती है।"},
  "limit.up.open": {en: "The simpler process applies only if the money is within {limit}.", hi: "सरल प्रक्रिया तभी लागू होती है जब राशि {limit} के भीतर हो।"},
  "limit.above.met": {en: "The money is above {limit}, so this process applies.", hi: "राशि {limit} से अधिक है, इसलिए यही प्रक्रिया लागू होती है।"},
  "limit.above.open": {en: "This process applies only if the money is above {limit}.", hi: "यह प्रक्रिया तभी लागू होती है जब राशि {limit} से अधिक हो।"},
  "limit.of.bank_stated": {en: "this bank's limit of {amount}", hi: "इस बैंक की {amount} की सीमा"},
  "limit.of.rbi_floor": {en: "this bank's limit (not stated by the bank; at least {amount})", hi: "इस बैंक की सीमा (बैंक ने नहीं बताई; कम से कम {amount})"},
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
  "open.title": {en: "This depends on one answer that is still open", hi: "यह एक ऐसे जवाब पर निर्भर है जो अभी बाकी है"},
  "open.ask": {en: "Ask the bank branch.", hi: "बैंक की शाखा से पूछें।"},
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
  "amount.lakh": {en: "lakh", hi: "लाख"},
  "amount.crore": {en: "crore", hi: "करोड़"},
  "amount.less": {en: "Less than {limit}", hi: "{limit} से कम"},
  "amount.more": {en: "More than {limit}", hi: "{limit} से अधिक"},
  "amount.know": {en: "I know the exact amount", hi: "मुझे सही रकम पता है।"},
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
  // The privacy and terms page's own sentences (privacy.*) are in privacy-strings.js: only that page says them, so a first visit does not fetch them.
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
