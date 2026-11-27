/* Detects pages that need a person: checks, sign-in, no credits. It only looks. It never clicks, solves or types. */
(function (root) {
  const CAPTCHA_FRAMES = "iframe[src*='challenges.cloudflare.com'], iframe[src*='recaptcha'], iframe[src*='hcaptcha'], iframe[src*='turnstile'], .cf-turnstile, #challenge-form, #challenge-running";
  const CAPTCHA_TEXT = /verify you are (a )?human|checking your browser|just a moment|are you a robot|complete the security check|captcha/;
  const LOGIN_PATH = /(^|\/)(log-?in|sign-?in|sign_in|auth)(\/|$)/;
  const LOGIN_TEXT = /(sign|log) in to continue|please (sign|log) in|session expired/;
  const CREDIT_TEXT = /(out of|insufficient|not enough|no) (credits|balance)|upgrade to continue|credits? (have )?run out|top up to continue/;

  /** Returns null when the page is clear, else { kind: needs_captcha | needs_login | out_of_credits, reason }. */
  function detectBlock(doc, loc) {
    const text = RSFind.norm((doc.body && doc.body.innerText) || (doc.body && doc.body.textContent) || "");
    if (doc.querySelector(CAPTCHA_FRAMES) || CAPTCHA_TEXT.test(text.slice(0, 4000))) {
      return { kind: "needs_captcha", reason: "The site is asking for a security check." };
    }
    if (CREDIT_TEXT.test(text)) return { kind: "out_of_credits", reason: "The site says you are out of credits." };
    const password = [...doc.querySelectorAll("input[type='password']")].some(RSFind.visible);
    if (LOGIN_PATH.test(loc.pathname.toLowerCase()) || password || LOGIN_TEXT.test(text)) {
      return { kind: "needs_login", reason: "You are signed out of the site." };
    }
    return null;
  }

  root.RSBlocks = { detectBlock };
})(globalThis);
