/* Finds things on a page whose markup we do not control. Classic script: attaches to globalThis.RSFind. */
(function (root) {
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

  function visible(el) {
    if (!el || el.hidden) return false;
    const view = el.ownerDocument.defaultView;
    const st = view.getComputedStyle(el);
    return st.display !== "none" && st.visibility !== "hidden";
  }

  const textOf = (el) => norm([el.textContent, el.getAttribute("aria-label"), el.getAttribute("title"), el.value].join(" "));

  /** The prompt box: a configured selector, else the textarea or editable area that looks like a prompt field. */
  function findPrompt(doc, selector) {
    if (selector) return doc.querySelector(selector);
    const fields = [...doc.querySelectorAll("textarea, [contenteditable=''], [contenteditable='true'], input[type='text']")].filter(visible);
    const hint = /prompt|describe|imagine|idea|what do you want|scene/;
    const hinted = fields.find((f) => hint.test(norm([f.placeholder, f.getAttribute("aria-label"), f.getAttribute("name"), f.id].join(" "))));
    return hinted || fields.find((f) => f.tagName === "TEXTAREA") || fields[0] || null;
  }

  const CLICKABLE = "button, [role='button'], [role='option'], [role='tab'], [role='radio'], [role='menuitem'], a, label, li, [tabindex]";

  /** The smallest clickable element whose own text matches (string = whole text, RegExp = any part). */
  function findByText(doc, pattern, selector) {
    if (selector) return doc.querySelector(selector);
    const test = pattern instanceof RegExp ? (t) => pattern.test(t) : (t) => t === norm(pattern);
    const hits = [...doc.querySelectorAll(CLICKABLE)].filter((el) => visible(el) && test(textOf(el)));
    hits.sort((a, b) => a.textContent.length - b.textContent.length);
    return hits[0] || null;
  }

  function findGenerate(doc, selector) {
    if (selector) return doc.querySelector(selector);
    const buttons = [...doc.querySelectorAll("button, [role='button']")].filter((b) => visible(b) && /^(generate|create|make video|render|submit)\b/.test(textOf(b)));
    return buttons[buttons.length - 1] || null;
  }

  /** Works with React-style inputs that ignore a plain `.value =`. */
  function setText(el, text) {
    el.focus();
    if (el.isContentEditable || el.getAttribute("contenteditable") !== null) {
      el.textContent = text;
    } else {
      const proto = el.tagName === "TEXTAREA" ? el.ownerDocument.defaultView.HTMLTextAreaElement.prototype : el.ownerDocument.defaultView.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
    }
    el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true }));
    el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true }));
  }

  /** Put files into a file input and tell the page about it. */
  function attachFiles(input, files) {
    const view = input.ownerDocument.defaultView;
    if (typeof view.DataTransfer === "function") {
      const dt = new view.DataTransfer();
      files.forEach((f) => dt.items.add(f));
      input.files = dt.files;
    } else {
      Object.defineProperty(input, "files", { value: Object.assign([...files], { item: (i) => files[i] }), configurable: true });
    }
    input.dispatchEvent(new view.Event("input", { bubbles: true }));
    input.dispatchEvent(new view.Event("change", { bubbles: true }));
  }

  function click(el) {
    el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent("click", { bubbles: true, cancelable: true }));
  }

  const isDisabled = (el) => !!el && (el.disabled || el.getAttribute("aria-disabled") === "true");

  /** URLs of videos or download links on the page right now. */
  function videoUrls(doc, selector) {
    const urls = new Set();
    doc.querySelectorAll(selector || "video").forEach((v) => {
      const src = v.currentSrc || v.src || (v.querySelector("source") && v.querySelector("source").src);
      if (src) urls.add(src);
    });
    doc.querySelectorAll("a[download], a[href$='.mp4']").forEach((a) => a.href && urls.add(a.href));
    return urls;
  }

  root.RSFind = { norm, visible, textOf, findPrompt, findByText, findGenerate, setText, attachFiles, click, isDisabled, videoUrls };
})(globalThis);
