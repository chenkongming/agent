"""Server-rendered /login page (no React, no SPA bundle, no injected token).

Providers come from the registry; an OAuth provider renders an anchor to
``/auth/login?provider=<name>``, a ``supports_password`` provider renders a
credential form wired by :data:`_PASSWORD_FORM_SCRIPT`. Styling mirrors the
``@nous-research/ui`` design system; Oswald and Mona Sans load from Google
Fonts and fall back to the system sans when it is unreachable.

The ``class="provider-btn"`` anchor is test-stable: the suite extracts its
href to walk the OAuth flow.
"""
from __future__ import annotations

import html
from urllib.parse import quote, urlencode

from hermes_cli.dashboard_auth import list_interactive_providers, list_session_providers

# Single curly braces are ``str.format`` placeholders; CSS curlies are doubled.
_LOGIN_HTML_TEMPLATE = """\
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>中能拾贝登录</title>
<style>
  :root {{
    --page-bg: #0e0c0b;
    --card-bg: #2b2522;
    --input-bg: #312b27;
    --border: #4b433d;
    --border-focus: #d9a17b;
    --text: #f5f1ee;
    --muted: #a69d96;
    --accent: #b5533d;
    --accent-hover: #c46048;
  }}
  *, *::before, *::after {{ box-sizing: border-box; }}
  html, body {{
    margin: 0; padding: 0; min-height: 100%;
    background: var(--page-bg); color: var(--text);
    font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
    font-size: 15px; line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }}
  body {{ display: grid; place-items: center; padding: 24px; min-height: 100vh; }}
  main {{ width: 100%; max-width: 520px; }}
  .card {{
    position: relative; padding: 34px 38px 36px;
    background: var(--card-bg); border-radius: 16px;
    box-shadow: 0 24px 80px rgba(0, 0, 0, 0.65);
  }}
  .close {{
    position: absolute; top: 20px; right: 20px;
    width: 28px; height: 28px; border: 0; background: transparent;
    color: var(--muted); font-size: 22px; line-height: 1; cursor: pointer;
  }}
  .close:hover {{ color: var(--text); }}
  h1 {{ margin: 0 0 8px; font-size: 28px; font-weight: 600; letter-spacing: 0.01em; color: var(--text); }}
  .subtitle {{ margin: 0 0 26px; color: var(--muted); font-size: 14px; }}
  .provider-list {{ display: grid; }}
  .provider-form {{ display: grid; gap: 18px; text-align: left; }}
  .form-title {{ display: none; }}
  .field {{ display: grid; gap: 8px; }}
  .field-label {{ font-size: 14px; font-weight: 500; color: var(--text); }}
  .field-input {{
    width: 100%; height: 48px; padding: 0 14px;
    background: var(--input-bg); color: var(--text);
    border: 1px solid var(--border); border-radius: 10px;
    font: inherit; font-size: 15px; outline: none;
    transition: border-color 0.12s, box-shadow 0.12s;
  }}
  .field-input:hover {{ border-color: #635a52; }}
  .field-input:focus {{ border-color: var(--border-focus); box-shadow: 0 0 0 1px rgba(217, 161, 123, 0.28); }}
  select.field-input {{
    appearance: none; padding-right: 40px; cursor: pointer;
    background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23a69d96' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
    background-repeat: no-repeat; background-position: right 14px center;
  }}
  select.field-input option {{ background: var(--input-bg); color: var(--text); }}
  .password-wrap {{ position: relative; display: block; }}
  .password-wrap .field-input {{ padding-right: 46px; }}
  .eye {{
    position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
    width: 34px; height: 34px; display: grid; place-items: center;
    border: 0; background: transparent; color: var(--muted); cursor: pointer;
  }}
  .eye:hover {{ color: var(--text); }}
  .eye svg {{ width: 18px; height: 18px; }}
  .remember {{
    display: inline-flex; align-items: center; gap: 9px;
    margin-top: 2px; font-size: 14px; color: var(--text); cursor: pointer; user-select: none;
  }}
  .remember input {{
    appearance: none; margin: 0; width: 17px; height: 17px;
    border: 1px solid #6b6159; border-radius: 50%;
    background: var(--input-bg); position: relative; cursor: pointer;
  }}
  .remember input:checked {{ border-color: var(--accent); }}
  .remember input:checked::after {{
    content: ""; position: absolute; inset: 3px; border-radius: 50%; background: var(--accent);
  }}
  .form-error {{ color: #ff8b7a; font-size: 13px; }}
  .actions {{ display: flex; justify-content: flex-end; gap: 12px; margin-top: 4px; }}
  .btn-cancel, .btn-login, .provider-btn {{
    height: 42px; padding: 0 22px; border-radius: 9px;
    font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
    transition: filter 0.12s, background 0.12s;
  }}
  .btn-cancel {{ background: #3a332f; border: 1px solid #5a514a; color: var(--text); }}
  .btn-cancel:hover {{ background: #453d38; }}
  .btn-login, .provider-btn {{
    background: var(--accent); border: 1px solid var(--accent); color: #fff;
    text-decoration: none; display: inline-flex; align-items: center; justify-content: center;
  }}
  .btn-login:hover, .provider-btn:hover {{ background: var(--accent-hover); }}
  .btn-login:disabled {{ opacity: 0.6; cursor: default; }}
  .provider-btn:focus-visible, .btn-cancel:focus-visible, .btn-login:focus-visible, .field-input:focus-visible {{
    outline: 2px solid var(--border-focus); outline-offset: 2px;
  }}
  ::selection {{ background: var(--accent); color: #fff; }}
  @media (max-width: 560px) {{
    .card {{ padding: 28px 22px 30px; }}
    h1 {{ font-size: 24px; }}
  }}
</style>
</head>
<body>
<main>
  <div class="card" role="dialog" aria-modal="true" aria-labelledby="login-title">
    <button class="close" type="button" aria-label="关闭登录窗口" onclick="if (window.history.length > 1) window.history.back();">&times;</button>
    <h1 id="login-title">中能拾贝登录</h1>
    <p class="subtitle">使用中能拾贝平台的账号和密码。</p>
    <div class="provider-list">
{provider_buttons}
    </div>
  </div>
</main>
{password_script}
</body>
</html>
"""

_NOTICE_HTML_TEMPLATE = """\
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Mona+Sans:wght@200..900&amp;family=Oswald:wght@200..700&amp;display=swap">
<style>
  :root {
    --background-base: #170d02;
    --midground: #ffac02;
    --foreground: #ffffff;
    --hairline: color-mix(in srgb, #ffac02 18%, transparent);
  }
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; min-height: 100%;
    background: var(--background-base);
    color: var(--foreground);
    font-family: 'Mona Sans', system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 16px; line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  body {
    display: grid; place-items: center;
    padding: clamp(1.5rem, 6vh, 6rem) 1.25rem;
  }
  main {
    width: 100%; max-width: 32rem;
    padding: 2.25rem 2rem;
    background: color-mix(in srgb, #ffffff 2%, var(--background-base));
    border: 1px solid var(--hairline);
    box-shadow:
      inset 1px 1px 0 0 color-mix(in srgb, #ffffff 5%, transparent),
      inset -1px -1px 0 0 rgba(0, 0, 0, 0.4),
      0 24px 60px -20px rgba(0, 0, 0, 0.6);
  }
  h1 {
    margin: 0 0 1rem;
    font-family: 'Oswald', system-ui, sans-serif;
    font-weight: 600; font-size: 1.5rem;
    letter-spacing: 0.05em; text-transform: uppercase;
    color: var(--midground);
  }
  p { margin: 0 0 1rem; }
  code {
    background: var(--midground);
    color: var(--background-base);
    padding: 0.1em 0.35em;
    font-family: 'Courier New', monospace;
    font-size: 0.9em;
  }
  a { color: var(--midground); }
</style>
</head>
<body>
<main>
<h1>{heading}</h1>
{body}
</main>
</body>
</html>
"""


def _render_notice_html(*, title: str, heading: str, body: str) -> str:
    """Render a notice-only page in the login design system (literal CSS braces, no ``str.format``)."""
    return (
        _NOTICE_HTML_TEMPLATE
        .replace("{title}", title)
        .replace("{heading}", heading)
        .replace("{body}", body)
    )


_EMPTY_HTML = _render_notice_html(
    title="Sign-in unavailable — cecwagent",
    heading="Sign-in unavailable",
    body=(
        "<p>This dashboard is bound to a non-loopback host but no authentication\n"
        "providers are available.</p>\n"
        "<p>Configure the bundled username/password provider or an OAuth provider.\n"
        'See the <a href="https://hermes-agent.nousresearch.com/docs/user-guide/features/web-dashboard#authentication-gated-mode">dashboard\n'
        "authentication documentation</a> for setup instructions.</p>\n"
        "<p>For auth-free local use, bind to <code>127.0.0.1</code> and connect through\n"
        "an SSH tunnel or Tailscale.</p>"
    ),
)

# Token-gated deployment (every registered provider is provisioned-credential-only):
# there is nothing to click, so the page explains the credential channel instead of
# rendering an empty options list. {provider_names} / {note} are pre-escaped HTML.
_TOKEN_MODE_HTML = _render_notice_html(
    title="Token-gated dashboard — cecwagent",
    heading="Token-gated dashboard",
    body=(
        "<p>This deployment authenticates with a provisioned credential\n"
        "({provider_names}), not a browser sign-in.</p>\n"
        "<p>{note}</p>"
    ),
)

# Loopback gateway-hosted Webapp (``private_launch(app.state)``): browser login cookies on
# 127.0.0.1 are shared across ports (RFC 6265 §8.5), so the loopback Webapp opens strictly
# via a ``hermes webapp`` private launch link rather than browser sign-in cookies.
_PRIVATE_LAUNCH_HTML = _render_notice_html(
    title="Launch-link sign-in — cecwagent",
    heading="Open with hermes webapp",
    body=(
        "<p>This local loopback Webapp opens through a private launch link,\n"
        "not browser sign-in cookies.</p>\n"
        "<p>Run <code>hermes webapp</code> on this computer to open and sign\n"
        "this browser in.</p>\n"
        "<p>To use browser sign-in over the network, bind the Webapp to a\n"
        "non-loopback address or set <code>webapp.public_url</code>.</p>"
    ),
)


def render_private_launch_html() -> str:
    """Return the notice-only HTML for ``GET /login`` on a loopback Webapp."""
    return _PRIVATE_LAUNCH_HTML


# A repeat of a native sign-in's completed ``/auth/callback`` (``completed_callbacks``): the browser
# step is done, so the tab points back to the app instead of the provider's invalid_grant error. It
# claims no sign-in: the app has yet to redeem its one-time code at ``/auth/native/token``.
_NATIVE_SIGN_IN_DONE_HTML = _render_notice_html(
    title="Return to the app — cecwagent",
    heading="You can return to the app",
    body=(
        "<p>This browser step is already done.</p>\n"
        "<p>You can close this tab and return to the app.</p>"
    ),
)


def render_native_sign_in_done_html() -> str:
    """Return the notice-only HTML for a repeated native sign-in callback."""
    return _NATIVE_SIGN_IN_DONE_HTML


# Emitted ONLY when a ``supports_password`` provider is listed. Plain string
# (not ``str.format``): braces are literal. One delegated submit handler covers
# every form. The environment selector is presentation-only: sign-in still uses
# the configured local provider; it only scopes remembered credentials.
_PASSWORD_FORM_SCRIPT = """\
<script>
(function () {
  var mainEl = document.querySelector('main');
  var prefix = (mainEl && mainEl.getAttribute('data-prefix')) || '';
  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.2A10.9 10.9 0 0112 5c7 0 11 7 11 7a18.5 18.5 0 01-2.2 3.2M6.2 6.2C3.5 8 1 12 1 12s4 7 11 7c1.5 0 2.9-.3 4.1-.8"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/></svg>';
  function key(env) { return 'cecw.shibei.web.' + (env || 'test'); }
  function val(form, name) {
    var el = form.querySelector('[name=' + name + ']');
    return el ? el.value : '';
  }
  function restore(form) {
    var raw = null;
    try { raw = localStorage.getItem(key(val(form, 'environment'))); } catch (e) {}
    if (!raw) return;
    try {
      var saved = JSON.parse(raw);
      var u = form.querySelector('[name=username]');
      var p = form.querySelector('[name=password]');
      var r = form.querySelector('[name=remember]');
      if (u) u.value = saved.username || '';
      if (p) p.value = saved.password || '';
      if (r) r.checked = true;
    } catch (e) {}
  }
  function persist(form) {
    var r = form.querySelector('[name=remember]');
    try {
      if (r && r.checked) {
        localStorage.setItem(key(val(form, 'environment')), JSON.stringify({
          username: val(form, 'username'), password: val(form, 'password')
        }));
      } else {
        localStorage.removeItem(key(val(form, 'environment')));
      }
    } catch (e) {}
  }
  function handle(form) {
    restore(form);
    var pwd = form.querySelector('[name=password]');
    var eye = form.querySelector('.eye');
    if (pwd && eye) {
      eye.innerHTML = EYE;
      eye.addEventListener('click', function () {
        var show = pwd.type === 'password';
        pwd.type = show ? 'text' : 'password';
        eye.innerHTML = show ? EYE_OFF : EYE;
        eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      });
    }
    var envSelect = form.querySelector('[name=environment]');
    if (envSelect) envSelect.addEventListener('change', function () { restore(form); });
    var cancel = form.querySelector('.btn-cancel');
    if (cancel) cancel.addEventListener('click', function () {
      var u = form.querySelector('[name=username]');
      if (u) u.value = '';
      if (pwd) pwd.value = '';
      var r = form.querySelector('[name=remember]');
      if (r) r.checked = false;
      persist(form);
      var err = form.querySelector('.form-error');
      if (err) { err.textContent = ''; err.hidden = true; }
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = form.querySelector('.form-error');
      var btn = form.querySelector('button[type=submit]');
      if (err) { err.hidden = true; err.textContent = ''; }
      if (btn) { btn.disabled = true; }
      var body = {
        provider: form.getAttribute('data-provider') || '',
        username: val(form, 'username'),
        password: val(form, 'password'),
        next: val(form, 'next')
      };
      fetch(prefix + '/auth/password-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'same-origin'
      }).then(function (resp) {
        if (resp.ok) {
          persist(form);
          return resp.json().then(function (data) {
            window.location.assign((data && data.next) || (prefix + '/'));
          });
        }
        var msg = resp.status === 429
          ? '尝试次数过多，请稍后再试。'
          : (resp.status === 401 ? '账号或密码错误，请重新输入。' : '登录失败，请重试。');
        if (err) { err.textContent = msg; err.hidden = false; }
        if (btn) { btn.disabled = false; }
      }).catch(function () {
        if (err) { err.textContent = '网络异常，请稍后重试。'; err.hidden = false; }
        if (btn) { btn.disabled = false; }
      });
    });
  }
  var forms = document.querySelectorAll('form.provider-form');
  for (var i = 0; i < forms.length; i++) { handle(forms[i]); }
})();
</script>
"""



def render_login_html(*, next_path: str = "", prefix: str = "") -> str:
    """Return the full HTML for ``GET /login``.

    ``next_path`` is threaded into each provider button/form so the OAuth round
    trip carries it end-to-end. The caller validates it same-origin; it is
    HTML-escaped here as defence in depth.

    ``prefix`` — when set, the path prefix from ``X-Forwarded-Prefix``
    (e.g. ``"/hermes"``). Prepended to all auth URLs so the login page
    works behind a reverse proxy that mounts the dashboard at a
    sub-path. Empty string (default) means no prefix — bare-root
    deploys are unaffected.
    """
    providers = list_session_providers()
    if not providers:
        return _EMPTY_HTML
    # URL-encode then HTML-escape, matching the gate's ``_safe_next_target``
    # shape so a round-tripped value is byte-identical.
    next_qs = f"&next={html.escape(quote(next_path, safe=''), quote=True)}" if next_path else ""
    interactive = list_interactive_providers()
    if not interactive:
        # A deployment authenticated by a provisioned credential (e.g. the
        # session-token provider): there is nothing to click. Say so instead of
        # rendering a page with no sign-in options.
        names = ", ".join(html.escape(p.display_name) for p in providers)
        # str.replace, not str.format: the template's CSS braces are literal.
        return (_TOKEN_MODE_HTML
                .replace("{provider_names}", names)
                .replace("{note}",
                         "Clients authenticate with the deployment&rsquo;s provisioned "
                         "credential (<code>Authorization: Bearer</code>, or "
                         "<code>?token=</code> on the /api/ws upgrade) &mdash; e.g. Hermes "
                         "Desktop&rsquo;s &ldquo;Session token&rdquo; remote-gateway field. "
                         "There is no browser sign-in flow."))
    buttons = [
        _render_password_form(p, next_path, prefix=prefix)
        if getattr(p, "supports_password", False) else
        f'      <a class="provider-btn" '
        f'href="{prefix}/auth/login?provider={html.escape(p.name, quote=True)}{next_qs}">'
        f'Sign in with {html.escape(p.display_name)}</a>'
        for p in interactive
    ]
    needs_password_script = any(getattr(p, "supports_password", False) for p in interactive)
    html_out = _LOGIN_HTML_TEMPLATE.format(
        provider_buttons="\n".join(buttons),
        password_script=_PASSWORD_FORM_SCRIPT if needs_password_script else "",
    )
    # Inject the reverse-proxy prefix so the password-login JS can read
    # it from the <main> element's data attribute.  ``str.replace`` after ``str.format``
    # avoids interfering with the CSS ``{{ }}`` doubling in the template.
    return _apply_proxy_prefix(html_out, prefix)


def _apply_proxy_prefix(html_out: str, prefix: str) -> str:
    """Rewrite a rendered login-family page for a reverse-proxy sub-path.

    A no-op when *prefix* is empty (bare-root deploys are byte-for-byte
    unaffected): ``<main>`` gains ``data-prefix`` so the password-login JS (a
    plain string, never ``str.format``-aware) can prepend the prefix to its
    fetch target and post-login landing. The fonts are absolute Google Fonts
    URLs and need no rewrite.
    """
    if not prefix:
        return html_out
    return html_out.replace("<main>", f'<main data-prefix="{prefix}">', 1)


def render_native_provider_choice_html(
        *, providers, authorize_path: str, code_challenge: str,
        code_challenge_method: str, redirect_uri: str, state: str,
        prefix: str = "") -> str:
    """Provider picker for a native authorize request with more than one interactive provider.

    Every link re-enters ``/auth/native/authorize`` with the SAME desktop PKCE inputs plus an
    explicit ``provider``, so the choice never leaves the validated native flow. ``prefix``
    (from ``X-Forwarded-Prefix``) marks the page so it works behind
    a reverse-proxy sub-path; the buttons' ``authorize_path`` is already prefixed by the caller.
    """
    common = {"code_challenge": code_challenge, "code_challenge_method": code_challenge_method,
              "redirect_uri": redirect_uri, "state": state}
    buttons = []
    for p in providers:
        href = html.escape(f"{authorize_path}?{urlencode({**common, 'provider': p.name})}",
                           quote=True)
        buttons.append(f'      <a class="provider-btn" href="{href}">'
                       f'Sign in with {html.escape(p.display_name)}</a>')
    if not buttons:
        return _EMPTY_HTML
    return _apply_proxy_prefix(
        _LOGIN_HTML_TEMPLATE.format(
            provider_buttons="\n".join(buttons), password_script=""),
        prefix)


def _render_password_form(provider, next_path: str, *, prefix: str = "") -> str:
    """Username/password form for a ``supports_password`` provider.

    ``next_path`` rides in a hidden field (already validated by the caller,
    HTML-escaped here). The provider name is a ``data-`` attribute so the
    script does not depend on field ordering. The environment selector is
    presentation-only: sign-in still uses the configured provider, and the
    selected environment only scopes remembered credentials in the browser.
    """
    pname = html.escape(provider.name, quote=True)
    plabel = html.escape(provider.display_name)
    safe_next = html.escape(next_path, quote=True) if next_path else ""
    return (
        f'      <form class="provider-form" data-provider="{pname}" autocomplete="on">\n'
        f'        <div class="form-title">Sign in with {plabel}</div>\n'
        f'        <input type="hidden" name="next" value="{safe_next}">\n'
        f'        <label class="field">\n'
        f'          <span class="field-label">环境</span>\n'
        f'          <select class="field-input" name="environment">\n'
        f'            <option value="test" selected>测试环境</option>\n'
        f'            <option value="prod">生产环境</option>\n'
        f'          </select>\n'
        f'        </label>\n'
        f'        <label class="field">\n'
        f'          <span class="field-label">账号</span>\n'
        f'          <input class="field-input" type="text" name="username" '
        f'autocomplete="username" autocapitalize="none" '
        f'autocorrect="off" spellcheck="false" required>\n'
        f'        </label>\n'
        f'        <label class="field">\n'
        f'          <span class="field-label">密码</span>\n'
        f'          <span class="password-wrap">\n'
        f'            <input class="field-input" type="password" name="password" '
        f'autocomplete="current-password" required>\n'
        f'            <button class="eye" type="button" aria-label="显示密码"></button>\n'
        f'          </span>\n'
        f'        </label>\n'
        f'        <label class="remember">\n'
        f'          <input type="checkbox" name="remember">\n'
        f'          <span>记住密码</span>\n'
        f'        </label>\n'
        f'        <div class="form-error" role="alert" hidden></div>\n'
        f'        <div class="actions">\n'
        f'          <button class="btn-cancel" type="button">取消</button>\n'
        f'          <button class="btn-login" type="submit">登录</button>\n'
        f'        </div>\n'
        f'      </form>'
    )
