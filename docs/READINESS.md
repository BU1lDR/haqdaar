# Readiness evidence

What this app does, and does not do, about the things a public site should get right: one row per item, with the test, scan or file that shows it. A status is only what the repository can show.

This is the author's own check, not an audit by anyone else. It does not say the app is secure or free of mistakes, and the guide the app gives is not legal advice.

Checked on 28 Nov 2026, against the working tree. Rows 1, 8, 13, 46, 57 and 68 and the notes on Hindi and voice were updated for the changes of 29 and 30 Nov 2026; the whole suite passed on 30 Nov (2,957 tests).

## The premise

The app has no accounts, no database, no uploads except the optional voice recording, no payments, no email and no cookies, and it keeps no case data after a request. That makes many standard items not applicable, and each such row says why. The server's only outward connection is to the configured model gateway (and, if voice is switched on, to the speech provider).

## Statuses

| Status | Meaning |
|---|---|
| Pass | The repository shows it is done; the evidence column says how. It does not mean a lawyer or an outside tester has approved it. |
| N/A | The thing does not exist in this app; the reason is given. |
| Partial | Part is done; the gap is named. |
| Unverified | It depends on something the repository cannot show: the host, someone's account settings, a person's confirmation. |
| Fail | Known not to hold. No row has this status. |

| Part | Pass | N/A | Partial | Unverified | Fail |
|---|---|---|---|---|---|
| 1. Compliance and product (20) | 10 | 7 | 3 | 0 | 0 |
| 2. Security (70) | 36 | 22 | 9 | 3 | 0 |
| 3. Additional rules (6) | 5 | 0 | 1 | 0 | 0 |
| 4. Other checks (19) | 11 | 5 | 3 | 0 | 0 |
| Total (115) | 62 | 34 | 16 | 3 | 0 |

The many N/A rows come from the premise (no accounts, database or payments). They are not work done, and a Pass is not a promise: read the residual risks at the end.

## Reproducing it

```bash
pip install -r requirements-dev.txt
python -m pytest -q                       # every test: Python, the page's Node tests, the page in a headless browser
python docs/secret_scan.py                # secrets in the working tree and in every commit; prints kind and place, never the match
pip install bandit pip-audit              # these two are not in requirements-dev.txt
pip-audit -r requirements-dev.txt --no-deps --disable-pip
bandit -r app engine intake qa contract eval corpus extras -s B101 -x "*/test_*.py,*/conftest.py"
```

| Check | Result on 28 Nov 2026 |
|---|---|
| Tests | The whole suite passes (the counts are in the README). |
| Secret scan | On 28 Nov, at commit `29a14dd`: 246 text files and all 47 commits scanned. `.env` is ignored by git and was never committed; no tracked file has a secret-store name; no remote address carries credentials. 46 matches to look at (long quoted tokens such as content types, case and passage ids, SHA-256 hashes of the corpus files and a browser flag; fake credentials inside example addresses in tests; one placeholder in a test); each was read and none is a secret. |
| Dependency audit | `pip-audit`: no known vulnerabilities, across the runtime and the dev packages. It knows only published advisories, so run it again before submitting and after any change. |
| Static analysis | `bandit` on the served code and the offline tools (tests left out): 5,454 lines, 0 high, 0 medium, 3 low. The three are `import subprocess` and two calls in `corpus/tools/build_passages.py`, the offline builder that runs `pdftotext` with fixed arguments; it is not part of the served app. With the test files included there is one high: B613 in `extras/copilot/test_tools.py`, a right-to-left control character written on purpose in a test string to check that an error message never echoes one. The rest are `assert` statements in tests. |
| Packages | 14 runtime packages, each pinned with `==`, each imported by the app, each at the current release on 28 Nov. Behind, but dev-only and never served: httpx, packaging, pymupdf (the offline corpus builder), pip, setuptools. No JavaScript packages at all. |

## 1. Compliance and product (20 items)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Privacy notice | Pass | `/privacy`, built by `static/privacy.js` from the page's own strings, in each language the page offers; browser scenes check every part is present. It names where typed text goes, what is kept (nothing) and what is counted in memory. No lawyer has read the wording; the author, whose first language is Hindi, reviewed the Hindi on 28 Nov 2026 (not an independent review); the sentence on "Listen" added since is not yet reviewed. |
| 2 | Terms of use | Pass | The same page has a terms part: the guide can be incomplete or wrong for a case, check with the branch; the site cannot reach an account or move money; a non-affiliation notice sits in every footer. Short on purpose (free, no accounts). No lawyer has read it. |
| 3 | Refund terms | N/A | Nothing is sold: no payments, no prices. |
| 4 | Cookie notice | N/A | The site sets no cookies: `test_no_answer_sets_a_cookie` (every kind of answer), and the browser run asserts the cookie jar is empty. The privacy page says so. |
| 5 | Cookie banner | N/A | No cookies and no trackers, so there is nothing to consent to. |
| 6 | Consent at the point of input | Partial | The page asks people not to type names or numbers right beside the box, and the privacy page says where the text goes. Nothing is sent until the person presses Read or Ask. There is no tick-box: it is a notice, not a recorded consent. The case-copilot box says above the question that it goes to an AI service (`extras/copilot/web_tests/strings.test.mjs`). Voice has its own consent step: the control shows a notice and records nothing until the person presses "I understand, continue" (`extras/voice/web_tests/controller.test.mjs`, `extras/voice/browser_tests/browser.test.mjs`), and the voice route turns away audio sent without the consent header (`test_without_consent_nothing_is_booked_or_transcribed`). The notice names the speech service, says it may keep the recording and use it to improve its products, including AI models, that this site cannot see or control that, that voice is for people aged 18 or over, and not to say names or numbers (`extras/voice/web_tests/messages.test.mjs`). The agreement is held on the page only; nothing is stored in the browser (`extras/voice/test_static.py`). |
| 7 | Collect only what is needed | Pass | Nothing is kept. Long digit runs, PAN-shaped codes and email addresses are refused before the model is called (`test_screen_rejects_text_that_looks_like_an_identifier_without_echoing_it`, `test_a_rejected_text_never_reaches_the_model`, and the same for questions: `test_a_question_that_must_not_leave_the_server_is_rejected_before_the_client_sees_anything`). Strict request schemas (row B below). |
| 8 | Third-party code and services | Pass | The page loads only its own files (the policy is `default-src 'self'`; no CDN, analytics or outside fonts). The server's one outward address is the configured gateway: https only, checked at start-up (`test_an_unusable_address_stops_start_up_and_names_only_the_setting`). Every library and service is listed in the README under "Everything used". The "Listen" button hands the page's own fixed texts to the browser's speech (`speechSynthesis`); this site sends nothing to any speech service for it (the Listen scenes in `web_tests/browser/page.mjs` check that no request is made). Some browsers use an online voice, and then the browser itself sends the text being read to its maker's service: this site cannot see or control that, the texts are the page's own and hold nothing a visitor wrote, and the privacy page says so in both languages. The button shows only when the browser lists a voice for the page's language, and not in Hindi until the Hindi review is done. |
| 9 | Dark patterns | Pass | By inspection of the page; no test can show an absence. No timers, no pre-selected choice that favours the site, no upsell, no nagging, no account wall. "Fill in the answers myself" is as visible as "Try an example", and the app keeps working with the model off. |
| 10 | Hidden costs | N/A | Free, no payments. (The model's cost is the author's, not the visitor's.) |
| 11 | Fake reviews | N/A | The page has no reviews, ratings or testimonials. |
| 12 | Unsupported claims | Pass | Plans and answers carry citations built from the corpus by passage id; no timelines, stamp-duty figures or copy counts appear without a source; no source means no answer. The README states the limits ("Known limits"), and neither it, the page nor this file claims perfect security, perfect accuracy or legal advice. The model comparison's sets are small, which the README says. |
| 13 | Accessible text and controls | Partial | Automated checks in a real browser, on every scene of the page (`faults()` and `reflow()` in `web_tests/browser/page.mjs`): every control has a name; labels, groups and ids resolve; headings go down one level at a time from one h1; Hindi text is marked `lang`; target sizes (every button, list, box and choice at least 52 px high and wide, "what a reader taps is big"; the one exception is the four step circles in the bar, 44 px, the size WCAG 2.5.5 asks for, because four must fit beside "Listen" at 320 px); the page reflows at 320 px, with and without a voice for "Listen", and survives WCAG 1.4.12 text spacing. A set of 19 deliberately injected faults were all caught (tried by hand with a script that is not in the repository). Not done: a screen-reader pass, a check by a native Hindi reader of how the Hindi is announced, a test with real users. |
| 14 | Colour contrast | Pass | Text 4.5:1 (3:1 when large) and the edges of fields and buttons 3:1, measured from the computed colours in every scene (`faults()`). One control of the optional case-copilot extra measures 2.89:1 while inactive; WCAG 1.4.3 exempts an inactive control, and the extras file was left as it is. |
| 15 | Keyboard use | Pass | The browser run presses the real Tab key from the top of each scene: every stop is reachable, visible, in order, and Tab gets out again (`keyboard()` in `page.mjs`; WCAG 2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11). A skip link; no tabindex above 0. |
| 16 | Operator details | Pass | The privacy page names the operator (a first name, by choice) and gives a contact address. No company exists to register. |
| 17 | Children | Partial | This site keeps nothing about anyone, so it holds no child's data. The privacy page says the site is written for adults, and the voice notice says voice input is for people aged 18 or over. There is no age gate (it would need data the site does not want), so nothing stops a child from recording, and the speech service may keep a recording: the 18-or-over line is a statement, not a check. |
| 18 | Unsubscribe links | N/A | The app sends no email and has no mailing list. |
| 19 | Font and image licences | Pass | System fonts only (`static/style.css`); no font files. The one image is `static/favicon.svg`, drawn for this project. No bank logos or other artwork; the footer says the site is not affiliated with any bank. |
| 20 | Deletion on request | N/A | Nothing about a person is stored, so there is nothing to delete or export. The only things held in memory are per-address request counts, lost on restart; the privacy page says so. |

## 2. Security (70 items)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Database credentials exposed | N/A | There is no database. |
| 2 | Settings files reachable from the web | Pass | `.env` is git-ignored and never committed (scan). `test_the_paths_a_probe_tries_find_nothing` gets 404 for `/.env`, `/.env.example`, `/.git/config`, `/README.md`, `/app/main.py` and other source paths. Only `html`, `js`, `css` and `svg` files in `static/` are served, by an allow-list on the name. |
| 3 | Secrets in code | Pass | The secret scan is clean on the working tree. The gateway address and key come from the environment (`app/env.py`) and are never printed (`test_no_error_or_log_line_holds_the_key_the_text_the_reply_or_the_address`). |
| 4 | Weak sign-in | N/A | No accounts or logins. The site is public by design; the model key is a server-side secret. |
| 5 | Missing authorisation checks | N/A | No roles or protected data. The only privileged thing is the gateway key, which never reaches the browser. |
| 6 | One user reaching another's data | N/A | Nothing is stored per person; a request cannot read what another sent. The shared state is the allowance counters (by address) and the gateway's on/off latch; neither holds content. |
| 7 | Open database permissions | N/A | No database. |
| 8 | Cloud misconfiguration | Unverified | A host is picked (`docs/DEPLOY.md`) but nothing is deployed, and the repository configures no cloud service beyond a `Dockerfile`. To check on the day: the public key sits only in the host's secret settings, HTTPS is on, one instance runs. |
| 9 | Unprotected admin routes | Pass | No admin or management route exists; the probe test gets 404 for `/admin`, `/api/admin`, `/debug`, `/metrics`, `/server-status` and others. |
| 10 | Debug tools in production | Pass | No debug mode and no reload in the run command; `/docs`, `/redoc` and `/openapi.json` are 404 (`app/test_app.py`); the probe test covers `/debug`, `/actuator/env`, `/phpinfo.php` and similar. |
| 11 | Secrets in logs | Pass | A failure is logged as its kind and the place in the code, nothing else (`app/errors.py`). Tests: `test_no_error_or_log_line_holds_the_key_the_text_the_reply_or_the_address`, `test_a_route_that_breaks_is_a_plain_500_and_a_log_line_without_what_the_user_sent`, `test_a_turn_away_leaves_a_log_line_that_names_the_limit_and_nothing_the_person_sent`. uvicorn's own access log records visitors' addresses and paths, so deploy with `--no-access-log` (README). |
| 12 | Detailed errors shown to users | Pass | Every error is a short slug and a fixed message: no trace, path or internals. `test_a_request_out_of_shape_is_a_422_that_does_not_echo_it`, `test_a_route_that_breaks_is_a_plain_500_and_a_log_line_without_what_the_user_sent`, `test_a_failing_model_service_is_a_502_that_leaks_neither_the_text_nor_a_traceback`. |
| 13 | Secrets in git history | Pass | The scan covers all 47 commits as of `29a14dd`; run `python docs/secret_scan.py` again before the repository goes public. |
| 14 | Secrets in page scripts | Pass | The browser never talks to the gateway; it calls only this site's own `/api/*` routes. The working-tree scan includes `static/`. |
| 15 | Checks done only in the browser | Pass | Every limit is enforced on the server: strict schemas, the identifier screen, citations built by passage id, the allowances. The page's own checks are a convenience. |
| 16 | Input validation | Pass | See additional rule B. |
| 17 | SQL injection | N/A | No database. |
| 18 | NoSQL injection | N/A | No database. |
| 19 | Cross-site scripting | Pass | The page's scripts put no text in as markup or code (`web_tests/safety.test.mjs`), and a hostile string comes through as plain text (a Node test of that name). Model output is shown as plain text. The policy has no `unsafe-inline`. |
| 20 | Cross-site request forgery | Pass | No cookies or sessions, so a forged request carries no one's identity. A body is read only as `application/json`, which a cross-site form cannot send (`test_a_body_not_sent_as_json_is_not_read_as_json`), and no cross-origin access is granted (`test_no_cross_origin_access_is_granted`). |
| 21 | Unsafe file uploads | Pass | The one upload is the optional voice recording, `POST /api/voice/transcribe`, when voice is on. It is checked in a fixed order: the consent header, one language (`hi` or `en`), the type `audio/wav`, a body read in pieces and stopped at 3 MB, then a strict WAV header (mono, 16-bit, 16 or 24 kHz, lengths that agree with the body) and at most 60 s. The bytes decide, never a file name or type (`extras/voice/audio.py`; `extras/voice/test_audio.py`, `extras/voice/test_routes.py`). The audio stays in memory for that request and is never written to disk; the only file the extra writes is its spend ledger (`test_audio_is_never_written_to_disk`). Neither audio nor transcript reaches a log (`test_neither_audio_nor_transcript_text_reaches_the_logs`), and a transcript is cleaned of control characters and shown by the page as text. The route was read again on 28 Nov; there has been no fuzzing and no outside review. What the speech provider does with a recording is under "Residual risks". |
| 22 | Path traversal | Pass | Files are served by name through an allow-list (and a name-length limit); documents are looked up by allow-listed id, never by path. `app/test_web.py` sends `/static/../secret.js`, `/static/extras/../../secret.js`, `/static/..\secret.js` and `/static//secret.js` raw; the probe test adds `/static/app/main.py` and `/static/.env`. |
| 23 | Server-side request forgery | Pass | No address from a visitor is ever fetched. The one outward address is the configured gateway: https only (plain http for localhost only), no embedded credentials or query, and a bad one stops start-up with an error that names only the setting. |
| 24 | Password reset | N/A | No passwords. |
| 25 | Session management | N/A | No sessions; no cookies. |
| 26 | Token-signing secrets | N/A | No tokens. |
| 27 | Cross-origin policy | Pass | No CORS middleware and no allow-origin header on any answer (`test_no_cross_origin_access_is_granted`). |
| 28 | Rate limits | Partial | Model calls are limited per address per minute, per address per day and for the whole site per day, all settable, with `Retry-After`, failing closed when the address table is full (`app/test_limits.py`). Reading, questions and the case copilot share those allowances, and voice has day allowances of its own besides the extra's per-minute limits (`app/test_mount.py`). The counts start again at a restart. The two engine routes, `/api/route` and `/api/case`, have no per-address limit on purpose (see "Deviations"). |
| 29 | Test or staging environments exposed | Unverified | There is one environment today, the author's machine. The development gateway key stays there; the public key goes only into the host's secret settings, which cannot be checked before the app is deployed. |
| 30 | Default credentials | Pass | No default account, password or key exists anywhere; with no settings the model is off and the rest of the app works. |
| 31 | Unsigned webhooks | N/A | No webhooks. |
| 32 | Payment checks in the browser | N/A | No payments. |
| 33 | Access to another person's objects (IDOR) | N/A | No objects belong to a person; the documents are public text looked up by allow-listed id. |
| 34 | API input | Pass | See additional rule B. |
| 35 | Exposed logs | Pass | The app writes no log files and serves none: logs go to the process's error stream, and only allow-listed names are served. What the host does with that stream is the host's. |
| 36 | Exposed source maps | Pass | No source map exists: the files in `static/` are the source, not built output. `.map` names are not served (the probe test asks for `/static/app.js.map` and `/static/style.css.map`). |
| 37 | Vulnerable dependencies | Pass | `pip-audit`: no known vulnerabilities on 28 Nov 2026. No JavaScript packages. |
| 38 | Malicious packages | Partial | 14 runtime packages, each needed and pinned to an exact version. They are not hash-pinned and were checked only by name, version and the advisory audit. |
| 39 | Prompt injection | Partial | The limits are structural: the model has no tools and no way to act when reading text or answering questions; a reading must match a strict schema and each fact must quote the person's own words; an answer is passage ids only, and the text shown is the document's own; a reply that does not fit is refused after two tries. Not shown: the evaluation set holds no adversarial injection cases. The optional case copilot (off by default) has its own tests for its fixed instructions and its one tool (row 40). |
| 40 | Model access limits | Pass | The model sees only a fixed instruction, the corpus passages and the person's words. Reading text and questions give it no tools. The copilot's one tool asks the rule engine about a changed copy of the case: it can set only the facts a case holds, it cannot add or drop an account or change a bank, nothing is stored, and the loop has a fixed cap. |
| 41 | Excessive database permissions | N/A | No database. |
| 42 | Audit trail | Partial | There are no accounts or admin actions to audit. The server logs each failure kind, each turn-away and each failed gateway call (its kind only), with no content. Nothing stores those lines durably; that is the host's logging. |
| 43 | Security monitoring | Partial | Turn-aways are logged as `turned away: minute`, `day` or `all`, so abuse, or the site's day running out, is visible in the logs. No alert is set up; that needs the host's tools and cannot be shown before a host exists. |
| 44 | Backups | N/A | No data to back up. The code and corpus live in git, on the author's laptop and on a private GitHub repository (see "Residual risks"). |
| 45 | Internal dashboards | Pass | None exist (the probe test). The gateway's own meter belongs to the gateway's administrator. |
| 46 | Security headers | Partial | Every answer carries the content policy (`default-src 'self'`, with `form-action`, `frame-ancestors`, `base-uri`, `object-src` locked), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` and `Cache-Control` (`test_every_answer_carries_each_security_header_once`, `test_the_simple_headers_say_what_they_should`). A page file says `no-cache` with a weak tag made from its bytes, so a browser that holds it is sent a 304 and no body; every answer over 1,000 bytes goes gzip-packed (`test_a_file_the_browser_already_holds_is_not_sent_again`, `test_a_large_answer_of_the_api_is_packed_too_and_still_never_stored`). Packing can leak a secret that shares a body with text an attacker can choose (the BREACH attack); no answer carries a cookie, token or secret, so there is none to read. The browser test holds the page to a first visit under 60 KB (110 KB with every extra on) and a revisit that sends no file body (`web_tests/browser/page.mjs`, "the weight of the page"). HSTS is not set by the app: it only means something over HTTPS, which the host provides, so set it there. |
| 47 | Cookie settings | N/A | No cookie is ever set (`test_no_answer_sets_a_cookie`). |
| 48 | Unencrypted data | Partial | Nothing is stored. The link to the gateway is https only, enforced at start-up. The visitor's link to the site depends on the host's HTTPS, which cannot be checked before a host exists. |
| 49 | Tenant isolation | N/A | One site, no tenants, nothing stored. |
| 50 | Code review | Partial | The author has reviewed the code base; no second person has reviewed it. In place as well: the whole suite after each change, injected-fault checks on the safety tests (run by hand), and the scans above. |
| 51 | Mass assignment | Pass | Every request model forbids unknown fields, so an extra field is a 422 (the shapes list in `app/test_app.py`). |
| 52 | Command injection | Pass | The served app starts no process and runs no shell (`bandit`: 0 high, 0 medium on the source; the only subprocess calls are in the offline corpus builder, with fixed arguments). |
| 53 | Unsafe deserialisation | Pass | JSON only. No `pickle`, `yaml` or `marshal` in the source (searched, and `bandit` raises none). |
| 54 | OAuth | N/A | No OAuth. |
| 55 | No multi-factor sign-in | Unverified | The app has no sign-in. The accounts that run it (the code host, the hosting account, the model gateway) need MFA; only their owners can confirm it, and it is not confirmed here. |
| 56 | Account enumeration | N/A | No accounts. |
| 57 | Abuse of the service's logic | Partial | The abuse that pays is running up the model bill (or the speech bill, if voice is on) or flooding either: capped per address, per day and per site, and by the gateway key's own budget (for voice, also by the extra's ledger, which the app resets at every restart on a free host; the speech account's credits stop it only if no payment card is on that account, and the app can see neither the credits nor the card, see the Voice bullet); when that is used up the model switches off and the rest keeps working. Misuse to get wrong guidance is limited by cite-or-refuse; wrong or outdated rules are still possible (see "Residual risks"). |
| 58 | Race conditions | Pass | The allowance counters take one lock; tests start many threads at once and assert the allowance is exactly the limit (`test_the_allowance_holds_when_many_requests_arrive_at_the_same_moment`, `test_the_day_allowances_hold_when_many_requests_arrive_at_the_same_moment`). |
| 59 | Replayed webhooks | N/A | No webhooks. |
| 60 | Insecure CI/CD | N/A | The repository has no pipeline: no workflows and no deploy scripts. The host's deploy settings fall under row 8. |
| 61 | Untrusted build actions | N/A | No build step and no actions. |
| 62 | Unpinned build dependencies | Pass | Every line of `requirements.txt` and `requirements-dev.txt` is pinned with `==`; no JavaScript package manager is used. Hash pinning: see row 38. |
| 63 | Checks that fail open | Pass | A setting that cannot be used stops start-up (`test_a_setting_that_cannot_be_used_stops_the_app_from_being_built`). A full address table turns newcomers away (`test_too_many_distinct_addresses_fails_closed_and_recovers_when_the_window_passes`). A refusal the gateway will not retry switches the model off (`test_a_permanent_refusal_switches_the_gateway_off_and_nothing_more_is_sent`). A reply that does not fit is "unusable", never guessed at. An extra that fails to start switches itself off alone (`app/test_mount.py`). |
| 64 | Missing timeouts | Pass | The gateway client has a deadline per call and gives up with a `timeout` error (`app/gateway.py`); every model call sends a token limit. The speech call, if voice is on, has its own timeout. Connection timeouts for slow clients are uvicorn's defaults; anything stricter belongs to the host's proxy. |
| 65 | Sensitive information leaks | Pass | The identifier screen; no content in logs or errors; no request bodies logged; `Referrer-Policy: no-referrer`; `Cache-Control: no-store` on answers. |
| 66 | Wrong or hostile model output | Pass | Replies are validated against schemas; a fact is kept only if its quote is found in the person's own words; citations are built only from the corpus by id, at most 8 passages; text is shown as plain text; two tries, then "unusable" (`intake/test_intake.py`, `qa/test_qa.py`, `app/test_llm.py`). |
| 67 | Too much power for the model | Pass | As row 40. |
| 68 | Sensitive data in browser storage | Pass | `web_tests/safety.test.mjs` fails if the page's scripts use `localStorage`, `sessionStorage`, `indexedDB` or `document.cookie`; the browser run asserts the cookie jar is empty. The documents a person ticks as already in hand live in the page's memory only (a `Set` in `static/app.js`): they are never sent and never stored, and a refresh clears them. |
| 69 | Open redirects | Pass | The app never redirects (`redirect_slashes` is off, and the probe test asserts no `Location` header). The only query parameter, `?lang=`, is checked against the allowed language codes. |
| 70 | Unsecured endpoints | Pass | Every route is defined in `app/main.py` (and, only while its switch is on, in an extra's router). Each is public by design, answers other methods with 405 and unknown paths with 404 in the app's plain shape (`app/test_app.py`), and the ones that cost money are limited. An extra is off unless its switch is set, and `/api/features` says truthfully which are on. |

## 3. Additional rules (6 items)

| Rule | Status | Evidence |
|---|---|---|
| A. Rate limits suited to each endpoint | Partial | No authentication routes exist. The public, costly routes (`/api/intake`, `/api/ask`, `/api/copilot`) are limited per address per minute, per address per day and per site per day, all settable (`MODEL_PER_IP_PER_MIN`, `MODEL_PER_IP_PER_DAY`, `MODEL_PER_DAY`, `MODEL_TRUSTED_PROXY_HOPS`), and `/api/voice/transcribe` has day allowances of its own (`VOICE_PER_IP_PER_DAY`, `VOICE_PER_DAY`) besides the extra's per-minute limits. There is no exponential backoff, because there are no accounts to back off; the wait is a fixed `Retry-After`. The two engine routes are not limited, on purpose. |
| B. Strict schemas, reject rather than clean | Pass | Every body has a model that forbids unknown fields; a wrong type, a missing or extra field, non-JSON, a wrong content type, text over 2,000 characters and a body over 131,072 bytes are each refused in the plain shape with nothing echoed (`app/test_app.py`). The identifier screen rejects instead of masking. `?lang=` and file names go through allow-lists. |
| C. Hardcoded secrets; environment variables; nothing in the front end or in git | Pass | The secret scan, working tree and history. `.env.example` holds names only. Rows 3, 13 and 14. |
| D. Dependency audit | Pass | `pip-audit`: no known vulnerabilities, so there is no severity to list and nothing to update. The dev-only packages that are behind are named above. |
| E. Error handling: nothing internal shown, details logged | Pass | Users see a slug and a fixed message. The server logs the exception's type and the file and line, but not its message or a trace, because a message can hold a person's words. That is a deliberate narrowing of "log full details". `CatchAll` turns any unexpected failure into a plain 500. |
| F. File uploads | Pass | The voice recording is the one upload; see row 21. |

## 4. The 19 other checks

| Check | Status | Evidence |
|---|---|---|
| Hide the API keys | Pass | Rows 3, 13, 14. |
| Check the environment variables | Pass | `app/env.py` reads `.env`; `.env.example` lists every name; a bad value stops start-up and the error names the setting, never the value (`test_a_bad_setting_is_named_and_its_value_is_not`). |
| Protect the admin routes | N/A | None exist (row 9). |
| Add authentication | N/A | No accounts, by design (rows 4, 5). |
| Check user access | N/A | Nothing belongs to a user (rows 6, 33). |
| Sanitise the forms | Pass | Validated rather than cleaned, and shown as plain text (rule B, row 19). |
| Protect against XSS | Pass | Row 19. |
| Add rate limiting | Partial | Row 28. |
| Secure the API endpoints | Pass | Row 70. |
| Check CORS | Pass | Row 27. |
| Add security headers | Partial | Row 46: HSTS belongs at the host. |
| Turn off debug mode | Pass | Row 10. |
| Update the dependencies | Pass | Every runtime pin was current on 28 Nov; the dev-only ones that are behind are named above. |
| Remove unused packages | Pass | Each of the 14 runtime packages is imported by the app. |
| Check for exposed files | Pass | The probe test (29 paths) and the allow-list on `static/` names. |
| Secure the database | N/A | No database. |
| Hash passwords properly | N/A | No passwords. |
| Check git for leaked secrets | Pass | Row 13. |
| Run a full security audit | Partial | This file and its scans are a self-audit. There was no outside review or penetration test. |

## Deviations on purpose

1. **No per-address limit on `/api/route` and `/api/case`.** They call no model and answer in milliseconds. A limit per address would also block real families that share one (mobile networks share addresses), and flooding is the host's proxy's job. The rule "moderate on public endpoints" is therefore not met for these two. If it is wanted, they can be put behind the same allowance in a few lines.
2. **The counters are in memory.** A restart clears them, and the app must run as one process: several workers or instances would each count on their own and the allowances would multiply.
3. **Logs hold a failure's type and place, not its message** (rule E).
4. **No HSTS from the app** (row 46).
5. **A notice, not a tick-box, before text is sent** (compliance row 6).

## Residual risks and what is unverified

- **The rules themselves.** The corpus is short extracts from published bank and regulator documents as they stood on 21 Nov 2026. Banks change their rules and decide cases their own way; the guide says to check with the branch. A wrong or outdated rule is the largest risk to a family, and no software test removes it. Only the banks' and the regulator's own documents verify a rule.
- **The model.** The comparison sets are small (under 100 cases), so the numbers show the run works, not how good the model is. No adversarial prompt-injection cases are in the evaluation.
- **Hindi and Hinglish.** The author, whose first language is Hindi, reviewed the Hindi of the page, the privacy page, the engine's texts, the voice control, the case copilot and the gathering list on 28 Nov 2026. **The Hindi lines added or changed since then are not yet reviewed:** those for the bar and its Help, the steps, the questions asked before typed text is thrown away, the tick hint, one line of the page's purpose and the privacy page's sentence on "Listen". Until they are, `HINDI_REVIEWED` in `static/strings.js` is false (a test pins it), so the Hindi page says in a notice that its Hindi has not been reviewed, and "Listen" does not read Hindi. Nobody else has read it, so the review is not independent, and a language review does not verify a bank's rule. Not covered: the Hindi and Hinglish cases in the evaluation data; the counter sheet's Hindi page, which still prints its own draft notice; and the fourteen document labels' `hi_reviewed` flag, which is still false until the author says it may flip.
- **Legal wording.** No lawyer has read the privacy and terms text. Whether it must be offered in further languages under the Digital Personal Data Protection Act has not been checked.
- **Voice.** Built for the public link: a consent step before the first recording; a notice that names the speech provider, says it may keep the recording and use it to improve its products (including AI models), that this site cannot see or control that, that voice is for people aged 18 or over, and not to say names or numbers; a paragraph on the privacy page; and a narrow route (WAV in, text out), read again on 28 Nov. The provider's policies and terms were read on 29 Nov 2026. Its model-designation policy lists the speech model among its Standard models. For Standard services its terms say the provider acts as a processor and "will not use Content submitted in a request to the Standard Services to train Meta Models", while it may keep and process content to detect misuse and to improve the safety and security of its systems. The terms set no retention period (content is kept "as needed" for five listed purposes), and the commitments page says content can be viewed and deleted through the account. **Console check, 29 Nov 2026 (reported by the author):** the console shows no tier or data-use setting for the account; it lists the stored content but offers no way to delete it; and a payment card is on the account. **Still unverified:** that this account is set to Standard (the console shows no such setting), whether the provider deletes content on request, the retention period in practice, the sub-processor list, and whether the free credits change anything. **Spending:** with a card on the account the free credits are not a hard stop, because the provider may bill the card once they are used up and the app cannot see the balance. The only other limits are the app's ledger and day allowances, which start again at every restart on a free host. So voice goes live only once the card is removed, or `VOICE_LIMIT_USD` is at or below the credit still left (DEPLOY, step 7), or voice stays off. The commitments page calls the other tier "Discounted Services" where the policy and terms call it "Contributor Services"; I take these to be one tier, which is an assumption. The notice keeps saying the provider "may" keep the recording and use it to improve its products, including AI models, until the account's tier can be verified, which the console does not allow. That is wider than the Standard terms and is the cautious reading. **Territories:** the same policy forbids making an integrated product available to, or knowingly permitting access by, users located in 21 listed territories, among them China (with Hong Kong and Macau), Pakistan and Russia; India is not listed. The site cannot tell where a visitor is and has no geo-block, and the voice notice does not mention the rule, so a visitor in a listed territory could use voice, and the provider may suspend the key if it objects. Typing is not affected. **Acceptable-use policy:** the provider's policy (read 29 Nov 2026) forbids using its services, or an integrated product, for "the unauthorized or unlicensed practice of any profession including, but not limited to, financial, insurance, legal, medical/health, tax, or other professional practices", and for collecting, processing or inferring "private or sensitive information about individuals" without the right to do so under applicable law. The app answers only from the banks' and RBI's own documents, refuses what they do not cover (tax and legal advice are out of scope), and asks people not to say names or numbers. Whether the provider reads that as staying clear of the first clause is the provider's call, and nobody with legal training has read either clause against this app. There is no age check and no screening of what a person says into the microphone. How well it recognises Hindi or Hinglish speech is untested (the one live call was a silent clip). The day allowances and the spend ledger start again at a restart.
- **The case-copilot box** says above the question that it goes to an AI service, and is off unless `FEATURE_COPILOT=1`. Its tests use a scripted stand-in model, and the host's adapter has been run against a real model (`extras/README.md`). One question can use up to 4 requests of the gateway's monthly cap, and it shares the model allowance with reading and questions.
- **The host.** `docs/DEPLOY.md` picks one (Render, free plan) and lists the steps; nothing is deployed. Render's free-plan page (read 29 Nov 2026) says "Do not use them for production applications": a free service sleeps after 15 minutes without traffic (about a minute to wake), loses its disk at any restart, may be restarted at any time, and gets 750 free hours a month. So the live link is a demo instance, not a production service, and the README says so when the link is added. Render's terms let it suspend or end an account "without notice and liability for any reason", and forbid sending or storing "Sensitive Data" through the service, defined to include "financial account information, including bank account numbers or other personally identifiable financial information". The app stores nothing, refuses account-number-like text before it is sent anywhere, and asks people not to enter names or numbers, but it does take free text about a person's accounts, and whether Render would treat that as Sensitive Data is Render's call; this is untested. To check on the day: HTTPS and HSTS; the public key only in the host's secret settings (never on a laptop); one instance, or the allowances multiply; `--no-access-log`; `MODEL_TRUSTED_PROXY_HOPS` set for the host's proxy (too low and every visitor counts as one address, too high and the forwarding header can be spoofed), confirmed by calling from two networks and seeing them counted apart; the host's own log retention; MFA on the accounts that run it; whether sign-up asks for a card (the rule is completely free); whether a Docker deploy works on the free plan.
- **Gateway and Amazon.** What they keep, and where text is processed, cannot be seen from the site; the privacy page says so. The public key has a fixed monthly request cap shared by every visitor; when it is used up the model switches off.
- **Accessibility.** Automated checks only (row 13).
- **Backups.** The code is in git on the author's laptop and, since 28 Nov 2026, on a private GitHub repository under the author's account. Work committed after a push is copied there only when it is pushed. The app keeps no data, so there is nothing else to back up.
- **The project's licence** is MIT (the `LICENSE` file) for the code, tests and documentation. It does not cover the extracts in `corpus/passages.json`, which belong to their publishers, and it gives no permission to reuse them.
- **The quoted extracts.** `corpus/passages.json` holds 177 short extracts from documents of the RBI, SBI, HDFC Bank and ICICI Bank. The live page shows them word for word with their source, and the repository carries them. None of the four publishers was asked for permission. Their own website terms (read on 28 Nov 2026) differ:
  - RBI, `rbi.org.in/Scripts/Disclaimer.aspx`: "The material featured on this website may be reproduced accurately and without modification, subject to appropriate acknowledgement of the RBI as the source. However, the permission to reproduce this material does not extend to any material which is identified as being copyright of a third party."
  - SBI, `sbi.bank.in/web/customer-care/disclaimer`: "The content of this website shall not be displayed or printed in any form in part or whole without the prior written approval of SBI (State Bank of India)."
  - HDFC Bank, `hdfc.bank.in/useful-links/website-usage-terms`: "I agree that I shall not copy, reproduce, sell, redistribute, publish, enter into a database, display, perform, modify, transmit, license, create derivatives from, transfer or in any way exploit any part of any information, content, materials, services available from or through the bank website, except that which I may download for my own personal, non-commercial use."
  - ICICI Bank, `icici.bank.in/disclaimer`: "You may not, however, distribute, modify, transmit, reuse, report, or use the contents of the Site for public or commercial purposes, including the text, images, audio and video without ICICI Bank's written permission."

  Whether these terms reach the PDF forms and policies the extracts come from, whether short quotation is allowed, and what applies to a non-commercial project like this one, has not been put to a lawyer. The README and the privacy page say the documents belong to their publishers and that the publishers were not asked, and an extract is taken down if its publisher asks. The two hosts named in `docs/DEPLOY.md` also make the user warrant that posted content infringes no third party's rights (Render's terms: content "will not violate any law or infringe any rights of any third party, including but not limited to any Intellectual Property Rights and privacy rights"; Hugging Face's terms: content must not "infringe or misappropriate any rights of any person or entity", and it "may remove your Content at any time, at our sole discretion"), and either can end the account without notice. So a publisher's complaint could take the deployed copy down as well.

## Not done

No penetration test, no load test of the running app, no outside code review, no legal review, no screen-reader or user testing.
