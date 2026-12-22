/*
 * Moult in-app widget. One script tag on any page:
 *   <script src="https://your-workspace.moult.site/widget.js" async></script>
 *
 * It finds its changelog from its own address, draws inside a shadow root so page and widget
 * styles never touch, and only ever inserts text, never markup. No cookies: the one thing it stores
 * is when the reader last opened it, in localStorage. Opening it and choosing an update are counted
 * without identifying anyone (/docs/privacy), or not at all for readers who ask browsers for that.
 * Docs: /docs/widget.
 */
(() => {
  "use strict";

  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) return;
  const base = new URL(".", script.src);
  const options = {
    product: script.dataset.product || "",
    label: script.dataset.label || "What’s new",
    side: script.dataset.position === "bottom-left" ? "left" : "right",
    trigger: script.dataset.trigger || "",
    theme: script.dataset.theme || "",
  };
  const storageKey = `moult:last-seen:${base.href}${options.product ? `:${options.product}` : ""}`;

  // Loaded again, for example by a page that remounts it: the newest one wins.
  window.MoultWidget?.destroy();

  const css = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; font: inherit; color: inherit; }
    .root { font: 14px/20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--fg); }
    [hidden] { display: none !important; }
    .launcher, .panel { position: fixed; z-index: 2147483000; }
    .launcher { bottom: 20px; display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: var(--accent); color: var(--accentFg); font-weight: 600; cursor: pointer; box-shadow: 0 2px 10px rgb(0 0 0 / 0.18); }
    .launcher:hover { background: var(--accentHover); }
    .count { min-width: 20px; padding: 0 6px; border-radius: 10px; background: var(--surface); color: var(--fg); font-size: 12px; text-align: center; }
    .panel { bottom: 72px; display: flex; flex-direction: column; width: min(380px, calc(100vw - 24px)); max-height: min(600px, calc(100dvh - 96px)); border: 1px solid var(--border); border-radius: 10px; background: var(--surface); box-shadow: 0 12px 40px -8px rgb(0 0 0 / 0.28); overflow: hidden; outline: none; }
    .no-launcher .panel { bottom: 20px; }
    .right .launcher { right: 20px; } .left .launcher { left: 20px; }
    .right .panel { right: 12px; } .left .panel { left: 12px; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 8px 12px 16px; border-bottom: 1px solid var(--border); }
    h2 { font-size: 15px; font-weight: 600; }
    .close { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
    .close:hover { background: var(--hover); color: var(--fg); }
    .body { overflow-y: auto; overscroll-behavior: contain; }
    ul { padding: 0; list-style: none; }
    li + li { border-top: 1px solid var(--border); }
    .update { display: block; padding: 12px 16px; text-decoration: none; }
    .update:hover { background: var(--hover); }
    .meta { display: flex; align-items: center; gap: 6px; font-size: 12px; line-height: 16px; color: var(--muted); }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accentText); }
    .title { display: block; margin-top: 2px; font-size: 14px; font-weight: 600; }
    .summary { display: -webkit-box; margin-top: 2px; overflow: hidden; color: var(--muted); -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
    .empty { padding: 32px 16px; text-align: center; color: var(--muted); }
    .foot { padding: 12px 16px; border-top: 1px solid var(--border); }
    .row { display: flex; gap: 8px; }
    input[type="email"] { flex: 1; min-width: 0; height: 36px; padding: 0 10px; border: 1px solid var(--control); border-radius: 6px; background: var(--surface); }
    input[type="email"]::placeholder { color: var(--muted); opacity: 1; }
    .submit { height: 36px; padding: 0 12px; border: 0; border-radius: 6px; background: var(--accent); color: var(--accentFg); font-weight: 600; cursor: pointer; }
    .submit:hover { background: var(--accentHover); }
    .submit:disabled { opacity: 0.6; cursor: default; }
    details { margin-top: 8px; font-size: 13px; }
    summary { width: fit-content; cursor: pointer; color: var(--muted); }
    .products { display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 8px 0 0; border: 0; min-width: 0; }
    .products label { display: flex; align-items: center; gap: 6px; }
    .products input { width: 16px; height: 16px; accent-color: var(--accent); }
    .note { margin-top: 8px; font-size: 12px; line-height: 16px; color: var(--muted); }
    .note a, .links a { color: var(--accentText); text-decoration: underline; text-underline-offset: 2px; }
    .error { margin-top: 8px; font-size: 13px; color: var(--error); }
    .links { display: flex; justify-content: space-between; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--border); font-size: 13px; }
    .links .badge { color: var(--muted); text-decoration: none; }
    .away { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    :focus-visible { outline: 2px solid var(--accentText); outline-offset: 2px; }
    .panel:focus-visible { outline: none; }
    .update:focus-visible { outline-offset: -2px; }
    @media (prefers-reduced-motion: no-preference) {
      .panel { animation: open 160ms cubic-bezier(0.2, 0, 0, 1); }
      @keyframes open { from { opacity: 0; transform: translateY(8px); } }
    }`;

  /** An element with properties and children. Strings become text nodes. */
  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? "" : String(value));
    }
    node.append(...children.filter((child) => child !== null && child !== undefined));
    return node;
  };
  const link = (href, props, ...children) => el("a", { ...props, href, target: "_blank", rel: "noopener" }, ...children, el("span", { class: "away" }, " (opens in a new tab)"));

  // Storage can be off or full. Then everything simply counts as new.
  const readSeen = () => {
    try {
      return Number(localStorage.getItem(storageKey)) || 0;
    } catch {
      return 0;
    }
  };
  const writeSeen = (time) => {
    try {
      localStorage.setItem(storageKey, String(time));
    } catch {}
  };

  const report = (visit) => {
    if (navigator.doNotTrack === "1" || navigator.globalPrivacyControl) return;
    navigator.sendBeacon?.(new URL("api/collect", base), JSON.stringify(visit));
  };

  const host = el("moult-widget");
  const shadow = host.attachShadow({ mode: "open" });
  if ("adoptedStyleSheets" in shadow) {
    // Works under a content security policy that refuses inline styles.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  } else {
    shadow.append(el("style", {}, css));
  }

  const root = el("div", { class: `root ${options.side}${options.trigger ? " no-launcher" : ""}` });
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let data = null;
  let panel = null;
  let launcher = null;
  let unread = 0;
  let openedBy = null;
  let destroyed = false;

  const paint = () => {
    const mode = ["light", "dark"].includes(options.theme) ? options.theme : options.theme === "auto" ? "system" : data.theme.mode;
    const colors = data.theme[mode === "system" ? (dark.matches ? "dark" : "light") : mode];
    for (const [name, value] of Object.entries(colors)) root.style.setProperty(`--${name}`, value);
  };

  const triggers = () => (options.trigger ? [...document.querySelectorAll(options.trigger)] : []);
  const setUnread = (count) => {
    unread = count;
    if (launcher) {
      launcher.replaceChildren(options.label);
      if (count) launcher.append(el("span", { class: "count", "aria-hidden": "true" }, count > 9 ? "9+" : String(count)), el("span", { class: "away" }, `, ${count} new`));
    }
    window.dispatchEvent(new CustomEvent("moult:unread", { detail: { count } }));
  };
  const setExpanded = (expanded) => {
    for (const control of [launcher, ...triggers()]) {
      control?.setAttribute("aria-haspopup", "dialog");
      control?.setAttribute("aria-expanded", String(expanded));
    }
  };

  const updateItem = (update, isNew) =>
    el(
      "li",
      {},
      link(
        update.url,
        { class: "update", onclick: () => report({ type: "widget_click", update: update.id }) },
        el(
          "span",
          { class: "meta" },
          isNew ? el("span", { class: "dot", "aria-hidden": "true" }) : null,
          isNew ? el("span", { class: "away" }, "New. ") : null,
          [new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(update.date)), update.category, update.version].filter(Boolean).join(" · "),
        ),
        el("span", { class: "title" }, update.title),
        update.summary ? el("span", { class: "summary" }, update.summary) : null,
      ),
    );

  const subscribeForm = ({ statement, privacyPolicyUrl, products }) => {
    const email = el("input", { type: "email", name: "email", required: true, maxlength: 254, autocomplete: "email", placeholder: "Email address", "aria-label": "Email address", "aria-describedby": "consent" });
    const trap = el("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off", "aria-label": "Website" });
    const submit = el("button", { type: "submit", class: "submit" }, "Subscribe");
    const error = el("p", { class: "error", role: "alert", hidden: true });
    const choices = products.map((product) => el("input", { type: "checkbox", value: product.id }));
    const send = async (event) => {
      event.preventDefault();
      submit.disabled = true;
      error.hidden = true;
      let message = "That didn’t go through. Check your connection and try again.";
      try {
        const response = await fetch(new URL("subscribe/submit", base), {
          method: "POST",
          credentials: "omit",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.value, website: trap.value, products: choices.filter((choice) => choice.checked).map((choice) => choice.value), source: "widget" }),
        });
        const answer = await response.json();
        if (answer.ok) {
          const done = el("p", { role: "status", tabindex: "-1" }, answer.message);
          form.replaceChildren(done);
          done.focus();
          return;
        }
        message = answer.message || message;
      } catch {}
      submit.disabled = false;
      error.textContent = message;
      error.hidden = false;
    };
    const form = el(
      "form",
      { class: "foot", "aria-label": "Subscribe by email", onsubmit: send },
      el("div", { class: "row" }, email, submit),
      el("div", { class: "away", "aria-hidden": "true" }, trap),
      error,
      products.length > 1
        ? el(
            "details",
            {},
            el("summary", {}, "Choose products"),
            el("fieldset", { class: "products" }, el("legend", { class: "away" }, "Only send updates about"), ...products.map((product, index) => el("label", {}, choices[index], product.name))),
          )
        : null,
      el("p", { class: "note", id: "consent" }, statement, privacyPolicyUrl ? " " : null, privacyPolicyUrl ? link(privacyPolicyUrl, {}, "Privacy policy") : null),
    );
    return form;
  };

  const close = () => {
    if (!panel) return;
    // Hand focus back only when it is ours to give: a click elsewhere keeps its own focus.
    const hadFocus = panel.contains(shadow.activeElement);
    panel.remove();
    panel = null;
    setExpanded(false);
    if (hadFocus) openedBy?.focus?.();
  };

  const open = () => {
    if (!data || panel) return;
    const seen = readSeen();
    openedBy = shadow.activeElement || document.activeElement;
    panel = el(
      "div",
      { class: "panel", role: "dialog", "aria-labelledby": "title", tabindex: "-1" },
      el("div", { class: "head" }, el("h2", { id: "title" }, options.label), el("button", { type: "button", class: "close", "aria-label": "Close", onclick: close }, el("span", { "aria-hidden": "true" }, "✕"))),
      el(
        "div",
        { class: "body", tabindex: "0", role: "region", "aria-label": "Updates" },
        data.updates.length ? el("ul", {}, ...data.updates.map((update) => updateItem(update, Date.parse(update.publishedAt) > seen))) : el("p", { class: "empty" }, "Nothing published yet."),
      ),
      data.subscribe ? subscribeForm(data.subscribe) : null,
      el("div", { class: "links" }, link(data.site.url, {}, "All updates"), data.site.badgeUrl ? link(data.site.badgeUrl, { class: "badge" }, "Published with Moult") : null),
    );
    root.append(panel);
    panel.focus();
    setExpanded(true);
    report({ type: "widget_open" });
    const newest = Math.max(0, ...data.updates.map((update) => Date.parse(update.publishedAt)));
    if (newest > seen) writeSeen(newest);
    setUnread(0);
  };
  const toggle = () => (panel ? close() : open());

  const onKey = (event) => {
    if (event.key === "Escape" && panel) {
      event.stopPropagation();
      close();
    }
  };
  const onClick = (event) => {
    const path = event.composedPath();
    const control = options.trigger && path.find((node) => node instanceof Element && node.matches(options.trigger));
    if (control) {
      event.preventDefault();
      toggle();
    } else if (panel && !path.includes(host)) {
      close();
    }
  };

  const api = {
    open,
    close,
    get unread() {
      return unread;
    },
    destroy() {
      destroyed = true;
      host.remove();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
      dark.removeEventListener("change", paint);
      if (window.MoultWidget === api) delete window.MoultWidget;
    },
  };
  window.MoultWidget = api;

  const start = () => {
    paint();
    if (!options.trigger) {
      launcher = el("button", { type: "button", class: "launcher", onclick: toggle });
      root.append(launcher);
    }
    shadow.append(root);
    document.body.append(host);
    setExpanded(false);
    const seen = readSeen();
    setUnread(data.updates.filter((update) => Date.parse(update.publishedAt) > seen).length);
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    dark.addEventListener("change", paint);
  };

  const source = new URL("widget.json", base);
  if (options.product) source.searchParams.set("product", options.product);
  fetch(source, { credentials: "omit" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`the changelog answered ${response.status}`))))
    .then((loaded) => {
      if (destroyed) return;
      data = loaded;
      if (document.body) start();
      else document.addEventListener("DOMContentLoaded", start, { once: true });
    })
    .catch((error) => console.warn(`[moult] The widget could not load: ${error.message}.`));
})();
