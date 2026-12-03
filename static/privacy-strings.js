// The privacy and terms page's own sentences (privacy.js), apart from strings.js: only that page says them and they weigh about 6 KB on the wire, so a first visit to the page does not fetch them.
// Importing this file adds them to the table that t() and has() read (strings.js), so the page that imports it and the tests that read the whole table see them. The one that waits for the
// author's review (privacy.send.listen) is listed in strings.js's UNREVIEWED all the same: the Hindi flag is the page's.
import { STRINGS } from "./strings.js";

// Each paragraph is a claim about the code: web_tests/strings.test.mjs pins the words it rests on, and a test elsewhere shows it.
Object.assign(STRINGS, {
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
    en: "This page shows a “Listen” button only when your browser has a voice for the page's language. The button reads out the page's own fixed text: what the page is for, the notices and hints that stand beside each box, and the box to tick; on a question, the question and the answers it offers; and, under each account of a plan, the names of that account's route and of its documents, as the plan lists them. It never reads out what you typed or which answers you chose, and it never reads a source, a note or a condition. The voice is your browser's, not this site's, and this site sends nothing to any speech service for it. An account comes from your own case, so it is read only by a voice kept on your phone or computer: if your browser has only an online voice, the accounts have no “Listen” button. If your browser uses an online voice for the rest, the browser sends the text being read to its maker's text-to-speech service. This site cannot see or control that, and the browser maker's own terms apply.",
    hi: "“सुनें” बटन तभी दिखता है जब आपके ब्राउज़र में पेज की भाषा के लिए आवाज़ हो। यह बटन पेज का अपना तय पाठ पढ़कर सुनाता है: पेज किसलिए है, हर बॉक्स के पास लिखी बातें और सुझाव, और टिक करने का बॉक्स; किसी सवाल पर, सवाल और उसके दिए हुए जवाब; और योजना में हर खाते के शीर्षक के नीचे, उस खाते के रास्ते और उसके दस्तावेज़ों के नाम, जैसे योजना में लिखे हैं। आपका टाइप किया हुआ पाठ और आपके चुने हुए जवाब इससे कभी नहीं पढ़े जाते, और कोई स्रोत, टिप्पणी या शर्त भी नहीं। आवाज़ आपके ब्राउज़र की है, इस साइट की नहीं, और इसके लिए यह साइट किसी स्पीच सेवा को कुछ नहीं भेजती। खाता आपके अपने मामले से बनता है, इसलिए उसे केवल वही आवाज़ पढ़ती है जो आपके फोन या कंप्यूटर में रखी है: अगर आपके ब्राउज़र में केवल ऑनलाइन आवाज़ है, तो खातों पर “सुनें” बटन नहीं होता। अगर आपका ब्राउज़र बाकी के लिए ऑनलाइन आवाज़ इस्तेमाल करता है, तो पढ़ा जा रहा पाठ ब्राउज़र की ओर से उसके निर्माता की उस सेवा को भेजा जाता है जो पाठ को आवाज़ में बदलती है। इसे यह साइट न देख सकती है और न नियंत्रित कर सकती है, और ब्राउज़र के निर्माता की अपनी शर्तें लागू होती हैं।",
  },
  "privacy.send.watch": {
    en: "Where this page shows when a bank's pages were last checked, a web-page checking service, Olostep, looks once a day at some public pages of the banks, the ones where they list the documents this plan is built from, and records whether each page changed. This site's server may ask Olostep for that record when the page is opened. The page shows only dates and whether a page changed. Nothing you write or choose is sent to Olostep, and Olostep does not see your browser. The check covers only the listing page, so a file replaced at the same address may not show up as a change. Olostep's own terms apply.",
    hi: "जहाँ यह पेज बताता है कि बैंक के पेज पिछली बार कब जाँचे गए, वहाँ एक वेब-पेज जाँचने वाली सेवा, Olostep, दिन में एक बार बैंकों के कुछ सार्वजनिक पेज देखती है, यानी वे पेज जिन पर बैंक उन दस्तावेज़ों की सूची रखते हैं जिनसे यह योजना बनी है, और दर्ज करती है कि हर पेज बदला या नहीं। पेज खुलने पर इस साइट का सर्वर Olostep से वह दर्ज किया हुआ ब्योरा माँग सकता है। पेज पर केवल तारीख़ें दिखती हैं और यह कि कोई पेज बदला या नहीं। आप जो लिखते या चुनते हैं, उसमें से कुछ भी Olostep को नहीं भेजा जाता, और Olostep आपका ब्राउज़र नहीं देखती। यह जाँच केवल सूची वाले पेज की है, इसलिए उसी पते पर बदली गई फ़ाइल बदलाव के रूप में न दिखे, ऐसा हो सकता है। Olostep की अपनी शर्तें लागू होती हैं।",
  },
  "privacy.send.checks": {
    en: "Where this page shows when a source was last checked, a service that reads web files, Olostep, reads the public SBI and HDFC files again once a day, and soon after this site's server starts. This site's server sends Olostep only the public address of each file. It looks in what Olostep reads for the words this site quotes, and keeps in its memory only the date and which quoted words it did not find or could not judge. Nothing you write or choose is sent to Olostep, and Olostep does not see your browser. A check shows that the quoted words were in the file that day. It does not show that nothing else changed. The ICICI files and the RBI page are not read by Olostep for this: they are checked by hand. Olostep's own terms apply.",
    hi: "जहाँ यह पेज बताता है कि कोई स्रोत पिछली बार कब जाँचा गया, वहाँ वेब की फ़ाइलें पढ़ने वाली एक सेवा, Olostep, SBI और HDFC की सार्वजनिक फ़ाइलें दिन में एक बार फिर से पढ़ती है, और इस साइट का सर्वर शुरू होने के कुछ देर बाद भी। इस साइट का सर्वर Olostep को केवल हर फ़ाइल का सार्वजनिक पता भेजता है। Olostep जो पाठ पढ़ती है, उसमें सर्वर वे शब्द ढूँढता है जो यह साइट उद्धृत करती है, और अपनी मेमोरी में केवल तारीख़ रखता है और यह कि कौन-से उद्धृत शब्द नहीं मिले या जाँचे नहीं जा सके। आप जो लिखते या चुनते हैं, उसमें से कुछ भी Olostep को नहीं भेजा जाता, और Olostep आपका ब्राउज़र नहीं देखती। जाँच बस इतना दिखाती है कि उस दिन ये शब्द फ़ाइल में थे। इससे यह नहीं पता चलता कि और कुछ नहीं बदला। ICICI की फ़ाइलें और RBI का पेज इस जाँच के लिए Olostep नहीं पढ़ती: वे हाथ से जाँचे जाते हैं। Olostep की अपनी शर्तें लागू होती हैं।",
  },
  "privacy.keeps.heading": {en: "What this site keeps", hi: "यह साइट क्या रखती है"},
  "privacy.keeps.nothing": {
    en: "This site does not keep what you type. It is held only while your request is handled and is not written to a file or a database. This site sets no cookies. Your own browser keeps your answers to the questions (including any amount you type there) and your ticks in this browser tab until you close it, so that reloading the page, or a short visit to another app, does not lose them. “Start again” clears them. If you share this phone, press “Start again” or close the tab when you finish. The text you type to describe your case, to chat or to write a letter is never kept in your browser. This site loads nothing from any other website: no analytics, no adverts, no outside fonts or scripts.",
    hi: "यह साइट आपका लिखा हुआ नहीं रखती। वह केवल तब तक रहता है जब तक आपका अनुरोध संभाला जाता है, और किसी फ़ाइल या डेटाबेस में नहीं लिखा जाता। यह साइट कोई कुकी नहीं बनाती। आपका अपना ब्राउज़र सवालों के आपके जवाब (उनमें लिखी कोई राशि भी) और आपके टिक इस ब्राउज़र टैब में तब तक रखता है जब तक आप टैब बंद नहीं करते, ताकि पेज दोबारा खुलने पर, या किसी दूसरे ऐप में थोड़ी देर जाने पर, वे मिट न जाएँ। “फिर से शुरू करें” दबाने पर वे मिट जाते हैं। अगर आप यह फोन दूसरों के साथ इस्तेमाल करते हैं, तो काम पूरा होने पर “फिर से शुरू करें” दबाएँ या टैब बंद कर दें। अपना मामला बताने, चैट करने या पत्र लिखने के लिए आप जो पाठ टाइप करते हैं, वह आपके ब्राउज़र में कभी नहीं रखा जाता। यह साइट किसी दूसरी वेबसाइट से कुछ नहीं लेती: न एनालिटिक्स, न विज्ञापन, न बाहरी फ़ॉन्ट या स्क्रिप्ट।",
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
});
