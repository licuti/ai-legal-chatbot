/*! Widget hỏi đáp pháp luật. Nhúng:
 *  <script src="https://API/widget.js" data-key="pk_live_..." async></script>
 *  Tùy chọn: data-api (mặc định cùng máy chủ với widget.js), data-title, data-color (#rgb hoặc #rrggbb),
 *            data-position="left|right", data-placeholder, data-welcome,
 *            data-suggestions="Câu 1|Câu 2" (thay câu gợi ý mặc định; "off" để tắt),
 *            data-history="off" (không giữ hội thoại khi chuyển trang),
 *            data-label="Hỏi luật" (chữ cạnh biểu tượng trên nút mở khung chat),
 *            data-signup="/dang-ky" (liên kết đăng ký, hiện khi khóa hỏi thử hết lượt trong ngày).
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.__legalWidgetLoaded) return;
  var key = script.getAttribute('data-key') || '';
  if (key.indexOf('pk_') !== 0) { console.error('[legal-widget] Thiếu data-key (khóa công khai pk_...)'); return; }
  window.__legalWidgetLoaded = true;

  function attr(name, fallback) { return script.getAttribute('data-' + name) || fallback; }
  var api = attr('api', new URL(script.src, location.href).origin).replace(/\/+$/, '');
  var title = attr('title', 'Hỏi đáp pháp luật');
  var color = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(attr('color', '')) ? attr('color') : '#1a4fcf';
  var side = attr('position') === 'left' ? 'left' : 'right';
  var placeholder = attr('placeholder', 'Nhập câu hỏi của bạn...');
  var welcome = attr('welcome',
    'Xin chào! Mình giúp tra cứu quy định pháp luật và chỉ rõ điều luật làm căn cứ. Bạn muốn hỏi gì?');
  var customSuggestions = attr('suggestions', '');
  var label = attr('label', ''), signup = attr('signup', '');
  var keepHistory = attr('history') !== 'off';
  var MAX_LEN = 2000, MAX_TURNS = 20;
  var DEFAULT_DISCLAIMER = 'Thông tin chỉ mang tính tham khảo, không thay thế tư vấn của luật sư.';

  // ---------- Màu: chữ trên nền màu thương hiệu và chữ màu thương hiệu trên nền trắng đều phải đọc được ----------
  function luminance(hex) {
    var h = hex.slice(1);
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    var c = [0, 2, 4].map(function (i) {
      var v = parseInt(h.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  var whiteContrast = 1.05 / (luminance(color) + 0.05);
  var onColor = whiteContrast >= 4.5 ? '#fff' : '#111827';
  var inkColor = whiteContrast >= 4.5 ? color : '#1f2937';

  // ---------- Lưu trữ: mã phiên ở localStorage; hội thoại chỉ ở sessionStorage (mất khi đóng tab) ----------
  function storage(kind) {
    return {
      get: function (k) { try { return window[kind].getItem(k); } catch (e) { return null; } },
      set: function (k, v) { try { window[kind].setItem(k, v); } catch (e) { /* bỏ qua */ } },
      del: function (k) { try { window[kind].removeItem(k); } catch (e) { /* bỏ qua */ } }
    };
  }
  var local = storage('localStorage'), tab = storage('sessionStorage');
  var SID_KEY = 'legal_widget_sid_' + key.slice(0, 20);
  var HISTORY_KEY = 'legal_widget_history_' + key.slice(0, 20);
  var sessionId = local.get(SID_KEY) || null;
  var token = null, tokenExp = 0, tokenRequest = null, config = null;
  var turns = [], current = null;

  function saveTurns() {
    if (keepHistory) tab.set(HISTORY_KEY, JSON.stringify(turns.slice(-MAX_TURNS)));
  }
  function loadTurns() {
    if (!keepHistory) return [];
    try {
      var saved = JSON.parse(tab.get(HISTORY_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter(function (t) {
        return t && typeof t.q === 'string' && t.r && typeof t.r.answer === 'string';
      }) : [];
    } catch (e) { return []; }
  }

  // ---------- DOM ----------
  function el(tag, props, children) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (p) {
      if (p === 'class') n.className = props[p];
      else if (p === 'text') n.textContent = props[p];
      else if (p === 'click') n.addEventListener('click', props[p]);
      else n.setAttribute(p, props[p]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  var ICONS = {
    phone: 'M5 4h4l1.500 5-2 1.500a12 12 0 0 0 5 5l1.500-2 5 1.500v4a1.500 1.500 0 0 1-1.600 1.500A16 16 0 0 1 3.500 5.600 1.500 1.500 0 0 1 5 4z',
    mail: 'M3 6h18v12H3z M3 7l9 6 9-6',
    link: 'M5 12h14 M13 6l6 6-6 6',
    chat: 'M4 5h16v11H9l-5 4z M8 9h8 M8 12h5',
    close: 'M6 6l12 12 M18 6L6 18',
    down: 'M6 9l6 6 6-6',
    fresh: 'M12 5v14 M5 12h14',
    send: 'M12 19V5 M6 11l6-6 6 6',
    stop: 'M7 7h10v10H7z',
    copy: 'M9 9h10v11H9z M15 9V4H5v11h4',
    up: 'M7 11v9H4v-9z M7 11l4-7c1.5 0 2.5 1 2.2 2.6L12.700 10H19l-1.500 10H7',
    thumbDown: 'M7 13V4H4v9z M7 13l4 7c1.500 0 2.500-1 2.200-2.600L12.700 14H19L17.500 4H7'
  };
  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONS[name]); s.appendChild(p); return s;
  }
  function iconButton(cls, name, label, onClick) {
    return el('button', { class: cls, type: 'button', 'aria-label': label, title: label, click: onClick }, [icon(name)]);
  }

  // ---------- Gọi API ----------
  function apiError(res, body) {
    var e = new Error((body && body.error && body.error.message) || ('Lỗi ' + res.status));
    e.status = res.status; e.code = body && body.error && body.error.code; return e;
  }
  function request(path, bearer, payload, signal) {
    return fetch(api + path, {
      method: 'POST', signal: signal,
      headers: { 'Authorization': 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (res.ok) return res;
      return res.json().catch(function () { return null; }).then(function (body) { throw apiError(res, body); });
    });
  }

  function ensureToken(force) {
    if (!force && token && Date.now() < tokenExp - 30000) return Promise.resolve(token);
    if (tokenRequest) return tokenRequest;
    tokenRequest = request('/v1/widget/session', key, sessionId ? { session_id: sessionId } : {})
      .then(function (res) { return res.json(); })
      .then(function (r) {
        token = r.token; sessionId = r.session_id; tokenExp = Date.now() + r.expires_in * 1000; config = r;
        local.set(SID_KEY, sessionId); return token;
      });
    var done = function () { tokenRequest = null; };
    tokenRequest.then(done, done);
    return tokenRequest;
  }
  function authed(path, payload, signal) {
    function send() { return request(path, token, payload, signal); }
    return ensureToken(false).then(send).catch(function (e) {
      if (e.status === 401) return ensureToken(true).then(send);  // token hết hạn: xin lại một lần
      throw e;
    });
  }

  // Đọc luồng Server-Sent Events: gọi onDelta cho từng mẩu chữ, trả về kết quả cuối (sự kiện "final").
  function readStream(res, onDelta) {
    var reader = res.body.getReader(), decoder = new TextDecoder(), buf = '', final = null;
    function handle(block) {
      var ev = '', data = '';
      block.split('\n').forEach(function (line) {
        if (line.indexOf('event:') === 0) ev = line.slice(6).trim();
        else if (line.indexOf('data:') === 0) data += line.slice(5).trim();
      });
      if (!ev || !data) return;
      var d; try { d = JSON.parse(data); } catch (e) { return; }
      if (ev === 'delta') onDelta(d.text || '');
      else if (ev === 'final') final = d;
      else if (ev === 'error') { var er = new Error((d.error && d.error.message) || 'Lỗi'); er.status = 502; throw er; }
    }
    function pump() {
      return reader.read().then(function (chunk) {
        buf += decoder.decode(chunk.value || new Uint8Array(), { stream: !chunk.done });
        var i;
        while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
        if (!chunk.done) return pump();
        if (buf.trim()) handle(buf);
        if (!final) { var e = new Error('Luồng bị ngắt'); e.status = 502; throw e; }
        return final;
      });
    }
    return pump();
  }
  // Gửi kèm vài lượt gần nhất để máy chủ hiểu câu hỏi nối tiếp; máy chủ không lưu lại.
  function recentTurns() {
    return turns.slice(-3).map(function (t) {
      return { question: t.q, answer: t.r.answer.slice(0, 2000), clarifying_questions: t.r.clarifying_questions || [] };
    });
  }
  function ask(question, onDelta, signal) {
    return authed('/v1/widget/chat/stream', { question: question, history: recentTurns() }, signal).then(function (res) {
      if (!res.body || !res.body.getReader || typeof TextDecoder === 'undefined') return res.json();
      return readStream(res, onDelta);
    });
  }

  // ---------- Trình bày câu trả lời: tập con Markdown, luôn dựng bằng nút DOM (không chèn HTML) ----------
  // onCite(n) trả về nút trích dẫn cho dấu [n]; không có thì hiện số mờ (lúc đang phát luồng).
  function inline(parent, text, onCite) {
    text.split(/(\*\*[^*]+\*\*|\[\d{1,2}\])/).forEach(function (part) {
      var m;
      if (!part) return;
      if ((m = /^\*\*([^*]+)\*\*$/.exec(part))) inline(parent.appendChild(el('strong')), m[1], onCite);
      else if ((m = /^\[(\d{1,2})\]$/.exec(part))) {
        parent.appendChild((onCite && onCite(Number(m[1]))) || el('span', { class: 'mark', text: m[1] }));
      } else parent.appendChild(document.createTextNode(part));
    });
  }
  function renderText(box, text, onCite) {
    clear(box);
    text.split('\n').forEach(function (raw) {
      var line = raw.trim(), m;
      if (!line || /^([-*_])\1{2,}$/.test(line)) return;
      if ((m = /^#{1,6}\s+(.*)$/.exec(line))) { inline(box.appendChild(el('p', { class: 'h' })), m[1], onCite); return; }
      // Giữ nguyên số khoản / chữ điểm như trong văn bản luật thay vì để trình duyệt đánh số lại.
      m = /^([-*•]|\d{1,2}[.)]|[a-zđ]\))\s+(.*)$/.exec(line);
      if (m) {
        var bullet = /^[-*•]$/.test(m[1]), sub = /^[a-zđ]\)$/.test(m[1]) || /^\s{2,}/.test(raw);
        var body = el('span', { class: 'lb' });
        inline(body, m[2], onCite);
        box.appendChild(el('div', { class: 'li' + (sub ? ' sub' : '') }, [el('span', { class: 'ln', text: bullet ? '•' : m[1] }), body]));
        return;
      }
      inline(box.appendChild(el('p')), line, onCite);
    });
  }

  // ---------- Giao diện (Shadow DOM để không đụng CSS của trang chủ) ----------
  var LAW_FONT = '"Ro Luat Serif",ui-serif,Cambria,"Noto Serif","Times New Roman",serif';
  var css = [
    ':host{all:initial}',
    '*{box-sizing:border-box;font-family:"Ro Luat Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
    'button{font:inherit;color:inherit;cursor:pointer}',
    'svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;display:block}',
    'button:focus-visible,summary:focus-visible,a:focus-visible{outline:2px solid ' + inkColor + ';outline-offset:2px}',
    '.btn{position:fixed;bottom:20px;' + side + ':20px;width:56px;height:56px;border-radius:50%;border:0;display:grid;place-items:center;' +
      'background:' + color + ';color:' + onColor + ';box-shadow:0 4px 14px rgba(0,0,0,.25);z-index:2147483646}',
    '.btn svg{width:26px;height:26px}',
    '.btn.lab{width:auto;display:flex;align-items:center;gap:10px;padding:0 22px 0 17px;border-radius:28px;font-size:16px;font-weight:600;box-shadow:0 0 0 2px #fff,0 6px 20px rgba(0,0,0,.3)}',
    '.panel{position:fixed;bottom:88px;' + side + ':20px;width:410px;max-width:calc(100vw - 24px);height:680px;' +
      'max-height:calc(100vh - 108px);background:#fff;border-radius:16px;box-shadow:0 24px 60px -12px rgba(10,31,89,.42),0 0 0 1px rgba(10,31,89,.08);' +
      'display:none;flex-direction:column;overflow:hidden;z-index:2147483647;color:#26324d;font-size:15px;line-height:1.6}',
    '.panel.open{display:flex}',
    '.head{background:' + color + ';color:' + onColor + ';padding:10px 8px 10px 18px;display:flex;align-items:center}',
    '.head div{flex:1;min-width:0}.head span,.head small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.head span{font:600 18px/1.35 ' + LAW_FONT + '}.head small{font-size:13px;line-height:1.4}.head small:empty{display:none}',
    '.head button{background:none;border:0;width:44px;height:44px;display:grid;place-items:center;border-radius:8px}',
    '.head button:hover{background:rgba(127,127,127,.25)}',
    '.head button:focus-visible{outline-color:' + onColor + ';outline-offset:-4px}',
    '.head button[hidden]{display:none}',
    '.log{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:20px 18px;background:#fff;position:relative}',
    '.intro{margin:0 0 18px}.intro p{margin:0 0 16px}',
    '.sug{display:flex;flex-direction:column;gap:8px}',
    '.sug button{display:flex;justify-content:space-between;align-items:center;gap:10px;text-align:left;background:#fff;border:1px solid #c8d2e6;' +
      'border-radius:10px;padding:10px 13px;min-height:46px;line-height:1.4;color:#0f1a33}',
    '.sug button svg{flex:none;width:18px;height:18px;color:' + inkColor + '}.sug button:hover{border-color:' + inkColor + ';background:#f3f6fc}',
    '.user{margin:0 0 18px auto;width:fit-content;max-width:86%;background:#e8effd;color:#0f1a33;padding:10px 14px;border-radius:14px 14px 4px 14px;' +
      'white-space:pre-wrap;overflow-wrap:anywhere}',
    '.bot{margin:0 0 28px;overflow-wrap:anywhere}',
    '.text p{margin:0 0 10px}.text>:last-child{margin-bottom:0}.text strong,.text .h{color:#0f1a33}.text .h{font-weight:600;margin-top:14px}.text>.h:first-child{margin-top:0}',
    '.li{display:flex;gap:8px;margin:0 0 7px}.li.sub{padding-left:18px}.ln{flex:none;min-width:16px;color:#55617c}.lb{min-width:0}',
    // Vàng bút dạ chỉ dùng cho căn cứ luật, không đổi theo màu của đối tác.
    '.mark,.ref,.cite .n{display:inline-block;min-width:21px;height:21px;padding:0 5px;border:0;border-radius:5px;background:#f9de5c;color:#17213a;' +
      'font-size:12.5px;line-height:21px;font-weight:700;text-align:center}',
    '.mark,.ref{margin-left:3px}.ref{position:relative}.ref::after{content:"";position:absolute;inset:-12px -8px}.ref:hover{background:#ffcf24}',
    '.wait{display:grid;gap:10px;color:#55617c}.wait div{display:flex;align-items:center;gap:11px}.wait .on{color:#0f1a33;font-weight:600}',
    '.wait i{flex:none;width:18px;height:18px;border:2.5px solid #d5ddec;border-radius:50%}.wait .on i{border-top-color:' + inkColor + ';animation:p .8s linear infinite}',
    '@keyframes p{to{transform:rotate(1turn)}}',
    '.sec{margin-top:18px}.sec h3{margin:0 0 8px;font-size:14px;font-weight:600;color:#55617c}',
    '.cite{border:1px solid #dbe1ee;border-radius:10px;margin-top:8px;overflow:hidden}',
    '.cite summary{display:flex;gap:11px;padding:12px 13px;min-height:44px;cursor:pointer;list-style:none;align-items:flex-start}',
    '.cite summary::-webkit-details-marker{display:none}.cite summary:focus-visible{outline-offset:-3px}',
    '.cite summary svg{flex:none;width:18px;height:18px;margin:2px 0 0 auto;color:#55617c;transition:transform .15s}.cite[open] summary svg{transform:rotate(180deg)}',
    '.cite .n{flex:none}.cite b{display:block;font-weight:600;color:#0f1a33;line-height:1.4}.cite small{display:block;color:#55617c;font-size:13px;line-height:1.5}',
    '.cite .ex{padding:0 13px 14px 45px;white-space:pre-wrap;color:#0f1a33;font:15.5px/1.68 ' + LAW_FONT + '}',
    '.cite.hit{border-color:#c9a800;box-shadow:0 0 0 2px #f9de5c}',
    '.note{margin-top:12px;color:#5b3300;background:#fff1d6;border-radius:10px;padding:13px 15px;font-size:14px}',
    '.basis{padding:14px 15px;border-radius:10px;background:#fff1d6;color:#5b3300}.basis strong,.basis .h,.basis .ln{color:inherit}',
    '.cta{display:inline-flex;align-items:center;min-height:46px;margin-top:12px;padding:0 20px;border-radius:8px;background:' + color + ';color:' + onColor + ';font-weight:600;text-decoration:none}',
    '.fail{padding:14px 15px;border-radius:10px;background:#fdeceb;color:#7c1a14}',
    '.hand{margin-top:14px;font-size:15px}.hand>b{display:block;color:#0f1a33}.hand>div{margin-top:3px}',
    '.hand .ch{display:flex;align-items:center;gap:11px;min-height:50px;margin-top:8px;padding:8px 14px;border:1px solid #c8d2e6;border-radius:10px;color:#0f1a33;' +
      'font-weight:600;text-decoration:none}.hand a.ch:hover{border-color:' + inkColor + ';background:#f3f6fc}.hand .ch small{display:block;font-size:13px;font-weight:400;color:#55617c}.hand .ch svg{flex:none}',
    '.act{display:flex;flex-wrap:wrap;align-items:center;gap:2px;margin:10px 0 0 -11px;color:#55617c;font-size:13px}',
    '.act button{border:0;background:none;min-width:44px;min-height:44px;display:grid;place-items:center;border-radius:8px}',
    '.act button:hover{background:#eef2fa}.act button[aria-pressed=true]{color:' + inkColor + ';background:#e8effd}',
    '.act svg{width:18px;height:18px}.act span{margin-left:auto}',
    '.why{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;font-size:14px}.why p{flex-basis:100%;margin:0}',
    '.pill{border:1px solid #c3ccde;background:#fff;color:#0f1a33;border-radius:8px;padding:8px 14px;min-height:44px;font-size:14px;font-weight:600}',
    '.pill:hover{border-color:#8b96af}.gap{margin-top:12px}',
    '.foot{font-size:12.5px;line-height:1.5;color:#55617c;padding:0 16px 12px;background:#fff;text-align:center}',
    '.form{display:flex;gap:8px;align-items:flex-end;padding:12px 14px 8px;border-top:1px solid #dbe1ee;background:#fff}',
    'textarea{flex:1;min-width:0;resize:none;height:46px;max-height:132px;border:1px solid #8b96af;border-radius:8px;padding:11px 13px;font-size:15px;line-height:22px;color:#0f1a33;background:#fff}',
    'textarea::placeholder{color:#626e88}textarea:focus{outline:2px solid ' + inkColor + ';outline-offset:-1px}',
    '.send{flex:none;width:46px;height:46px;border:0;border-radius:8px;background:' + color + ';color:' + onColor + ';display:grid;place-items:center}',
    '.send[disabled]{background:#e3e8f3;color:#626e88;cursor:default}',
    '.count{font-size:12.5px;color:#55617c;padding:0 16px 4px;background:#fff}.count[hidden]{display:none}',
    '.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}',
    // Điện thoại: chiếm trọn màn hình; chữ ô nhập 16px để iOS không tự phóng to.
    '@media(max-width:480px){.panel{inset:0;width:100%;max-width:none;height:100vh;height:100dvh;max-height:none;border-radius:0}' +
      '.panel.open~.btn{display:none}textarea{font-size:16px}.head{padding-top:max(10px,env(safe-area-inset-top))}' +
      '.foot{padding-bottom:max(12px,env(safe-area-inset-bottom))}}',
    '@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}'
  ].join('');

  var host = el('div', { id: 'legal-widget-host' });
  var root = host.attachShadow({ mode: 'open' });
  var log = el('div', { class: 'log', tabindex: '-1' });
  var status = el('div', { class: 'sr', role: 'status' });
  var input = el('textarea', { rows: '1', placeholder: placeholder, 'aria-label': 'Câu hỏi', maxlength: String(MAX_LEN) });
  var count = el('div', { class: 'count', hidden: '' });
  var sendBtn = iconButton('send', 'send', 'Gửi câu hỏi', function () { if (current) current.abort(); else submit(); });
  var foot = el('div', { class: 'foot', text: DEFAULT_DISCLAIMER });
  var freshBtn = iconButton('fresh', 'fresh', 'Cuộc trò chuyện mới', startOver);
  var scope = el('small');
  var panel = el('div', { class: 'panel', role: 'dialog', 'aria-label': title }, [
    el('div', { class: 'head' }, [el('div', {}, [el('span', { text: title }), scope]), freshBtn, iconButton('close', 'close', 'Đóng', close)]),
    log, status, el('div', { class: 'form' }, [input, sendBtn]), count, foot
  ]);
  var toggle = iconButton('btn', 'chat', label || 'Mở ' + title.charAt(0).toLowerCase() + title.slice(1), function () {
    if (isOpen()) close(); else open();
  });
  function drawToggle(opened) {
    clear(toggle); toggle.appendChild(icon(opened ? 'down' : 'chat'));
    if (label && !opened) toggle.appendChild(el('span', { text: label }));
    toggle.classList.toggle('lab', !!label && !opened);
    toggle.setAttribute('aria-expanded', String(opened));
  }
  drawToggle(false);
  // adoptedStyleSheets không bị CSP style-src chặn; trình duyệt cũ thì dùng thẻ <style>.
  try {
    var sheet = new CSSStyleSheet(); sheet.replaceSync(css); root.adoptedStyleSheets = [sheet];
  } catch (e) { root.appendChild(el('style', { text: css })); }
  root.appendChild(panel); root.appendChild(toggle);

  function setFoot(disclaimer) {
    foot.textContent = (config && config.notice ? config.notice + ' ' : '') + (disclaimer || DEFAULT_DISCLAIMER);
  }

  function isOpen() { return panel.classList.contains('open'); }

  // ---------- Màn hình chào ----------
  var intro = null;
  function suggestionList() {
    if (customSuggestions === 'off') return [];
    if (customSuggestions) return customSuggestions.split('|').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 6);
    return (config && config.suggestions) || [];
  }
  function renderIntro() {
    if (intro && intro.parentNode) log.removeChild(intro);
    intro = el('div', { class: 'intro' }, [el('p', { text: welcome })]);
    var list = turns.length || current ? [] : suggestionList();
    if (list.length) {
      intro.appendChild(el('div', { class: 'sug' }, list.map(function (q) {
        return el('button', { type: 'button', click: function () { submit(q); } }, [el('span', { text: q }), icon('link')]);
      })));
    }
    log.insertBefore(intro, log.firstChild);
    freshBtn.hidden = !turns.length && !current;
  }

  // ---------- Một lượt hỏi đáp ----------
  function viDate(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }

  function contactLine(name, value) {
    value = String(value);
    var href = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? 'mailto:' + value
      : /^\+?[\d\s().-]{8,20}$/.test(value) ? 'tel:' + value.replace(/[^\d+]/g, '')
        : /^https?:\/\/\S+$/i.test(value) ? value : null;
    var body = [icon(!href || href.indexOf('http') === 0 ? 'link' : href.indexOf('tel:') === 0 ? 'phone' : 'mail'),
      el('span', {}, [el('small', { text: name }), el('span', { text: value })])];
    return href ? el('a', { class: 'ch', href: href, target: '_blank', rel: 'noopener noreferrer' }, body) : el('div', { class: 'ch' }, body);
  }

  function citations(r) {
    // Dấu [n] là số thứ tự nguồn lúc truy xuất; mảng citations xếp theo lần xuất hiện đầu tiên. Đánh số lại 1, 2, 3...
    var order = [], items = [];
    (r.answer.match(/\[\d{1,2}\]/g) || []).forEach(function (m) {
      var n = Number(m.slice(1, -1)); if (order.indexOf(n) < 0) order.push(n);
    });
    (r.citations || []).forEach(function (c, i) {
      var from = viDate(c.effective_from), version = viDate(c.version_from);
      items.push(el('details', { class: 'cite' }, [
        el('summary', {}, [
          el('span', { class: 'n', text: String(i + 1) }),
          el('span', {}, [el('b', { text: c.article }),
            el('small', { text: c.document + ' (' + c.doc_number + ')' + (from ? ', hiệu lực từ ' + from : '') +
              (version && version !== from ? ', bản sửa đổi áp dụng từ ' + version : '') })]),
          icon('down')]),
        el('div', { class: 'ex', text: c.text_excerpt + (c.text_excerpt.length >= 400 ? '…' : '') })
      ]));
    });
    if (items.length) items[0].open = true;  // người hỏi ít khi tự bấm mở, nên cho thấy ngay nguyên văn
    function openCite(i) {
      items.forEach(function (d, k) { d.classList.toggle('hit', k === i); });
      items[i].open = true;
      items[i].scrollIntoView({ block: 'nearest' });
      items[i].firstChild.focus({ preventScroll: true });
    }
    return {
      items: items,
      button: function (n) {
        var i = order.indexOf(n);
        if (i < 0 || !items[i]) return null;
        return el('button', { class: 'ref', type: 'button', text: String(i + 1),
          'aria-label': 'Xem căn cứ ' + (i + 1) + ': ' + r.citations[i].article, click: function () { openCite(i); } });
      },
      plain: function (n) { return '[' + (order.indexOf(n) + 1) + ']'; }
    };
  }

  function actions(turn, cites) {
    var r = turn.r, said = el('span', { role: 'status', text: cites.items.length ? 'Áp dụng quy định ngày ' + viDate(r.as_of) : '' }), why = el('div', { class: 'why', hidden: '' });
    var up, down;
    function mark() {
      up.setAttribute('aria-pressed', String(turn.vote === 1)); down.setAttribute('aria-pressed', String(turn.vote === -1));
    }
    function vote(value, reason) {
      var before = turn.vote; turn.vote = value; mark();
      return authed('/v1/widget/feedback', { request_id: r.request_id, helpful: value === 1, reason: reason || null })
        .then(function () { said.textContent = 'Đã ghi nhận, cảm ơn bạn.'; saveTurns(); })
        .catch(function () { turn.vote = before; mark(); said.textContent = 'Chưa gửi được đánh giá.'; });
    }
    up = iconButton('', 'up', 'Câu trả lời hữu ích', function () { why.style.display = 'none'; vote(1); });
    down = iconButton('', 'thumbDown', 'Câu trả lời chưa tốt', function () { why.hidden = false; why.style.display = ''; vote(-1); });
    var copy = iconButton('', 'copy', 'Sao chép câu trả lời', function () {
      var text = r.answer.replace(/\*\*/g, '').replace(/^#{1,6}\s+/gm, '').replace(/\[(\d{1,2})\]/g, function (m, n) { return cites.plain(Number(n)); });
      if (r.citations && r.citations.length) {
        text += '\n\nCăn cứ pháp lý:\n' + r.citations.map(function (c, i) {
          return '[' + (i + 1) + '] ' + c.article + ', ' + c.document + ' (' + c.doc_number + ')'; }).join('\n');
      }
      text += '\n\n' + (r.disclaimer || DEFAULT_DISCLAIMER);
      var failed = function () { said.textContent = 'Trình duyệt không cho sao chép.'; };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { said.textContent = 'Đã sao chép.'; }, failed);
      else failed();
    });
    why.appendChild(el('p', { text: 'Chưa tốt ở điểm nào?' }));
    [['incorrect', 'Sai nội dung'], ['incomplete', 'Thiếu thông tin'], ['unclear', 'Khó hiểu'], ['other', 'Lý do khác']].forEach(function (o) {
      why.appendChild(el('button', { class: 'pill', type: 'button', text: o[1], click: function () {
        vote(-1, o[0]).then(function () { if (turn.vote === -1) why.style.display = 'none'; });
      } }));
    });
    why.style.display = 'none';
    mark();
    return [el('div', { class: 'act' }, [copy, up, down, said]), why];
  }

  function renderAnswer(box, turn) {
    var r = turn.r, cites = citations(r), text = el('div', { class: 'text' });
    clear(box);
    if (r.status === 'insufficient_basis') text.className = 'text basis';
    renderText(text, r.answer, cites.button);
    box.appendChild(text);

    if (r.clarifying_questions && r.clarifying_questions.length) {
      box.appendChild(el('div', { class: 'sec' }, [el('h3', { text: 'Bạn cho biết thêm' })].concat(
        r.clarifying_questions.map(function (q) { return el('div', { class: 'li' }, [el('span', { class: 'ln', text: '•' }), el('span', { class: 'lb', text: q })]); }))));
    }
    if (!cites.items.length && r.status !== 'needs_clarification' && r.status !== 'small_talk') {
      box.appendChild(el('button', { class: 'pill gap', type: 'button', text: 'Viết lại câu hỏi', click: function () {
        input.value = turn.q; resize(); input.focus();
      } }));
    }
    if (r.handoff && r.handoff.recommended) {
      var channel = r.handoff.channel || {};
      box.appendChild(el('div', { class: 'hand' }, [
        el('b', { text: 'Nên hỏi trực tiếp người có chuyên môn' }),
        el('div', { text: 'Vụ việc loại này có rủi ro cao, câu trả lời tự động không đủ để quyết định.' })
      ].concat(Object.keys(channel).map(function (k) { return contactLine(k, channel[k]); }))));
    }
    if (cites.items.length) {
      box.appendChild(el('div', { class: 'sec' }, [
        el('h3', { text: 'Căn cứ pháp lý' })
      ].concat(cites.items)));
    }
    if (r.warnings && r.warnings.length) box.appendChild(el('div', { class: 'note', text: r.warnings.join(' ') }));
    actions(turn, cites).forEach(function (n) { box.appendChild(n); });
  }

  function outOfQuestions(e) { return e.code === 'demo_limit_reached' || e.code === 'daily_quota_reached'; }
  function renderError(box, question, e) {
    clear(box);
    if (outOfQuestions(e)) {  // hết lượt trong ngày không phải là lỗi: không cho bấm thử lại, bản hỏi thử thì mời đăng ký
      box.appendChild(el('div', { class: 'text basis' }, [
        el('p', { text: friendly(e) }),
        signup && e.code === 'demo_limit_reached' ? el('a', { class: 'cta', href: signup, text: 'Đăng ký dùng thử' }) : null]));
      return;
    }
    box.appendChild(el('div', { class: 'fail', text: friendly(e) }));
    if (e.status !== 403 && e.status !== 422) {
      box.appendChild(el('button', { class: 'pill gap', type: 'button', text: 'Thử lại', click: function () {
        if (current) return;
        log.removeChild(box.previousSibling); log.removeChild(box); submit(question);
      } }));
    }
  }
  function friendly(e) {
    if (e.name === 'AbortError') return 'Đã dừng trả lời.';
    if (e.code === 'demo_limit_reached') {
      return e.message + ' Mai bạn hỏi tiếp được' + (signup ? ', hoặc đăng ký để dùng thử trên trang web của bạn.' : '.');
    }
    if (e.code === 'daily_quota_reached') return e.message;
    if (e.status === 429) return 'Bạn gửi hơi nhanh. Vui lòng chờ khoảng một phút rồi thử lại.';
    if (e.status === 403) return 'Hộp hỏi đáp chưa được phép hoạt động trên trang này.';
    if (e.status === 422) return e.message;
    if (!e.status) return 'Không kết nối được. Hãy kiểm tra mạng rồi thử lại.';
    return 'Hiện chưa trả lời được, vui lòng thử lại sau.';
  }

  function addQuestion(q) { return log.appendChild(el('div', { class: 'user', text: q })); }
  function addAnswer() { return log.appendChild(el('div', { class: 'bot' })); }

  function setBusy(controller) {
    current = controller;
    clear(sendBtn); sendBtn.appendChild(icon(controller ? 'stop' : 'send'));
    var label = controller ? 'Dừng trả lời' : 'Gửi câu hỏi';
    sendBtn.setAttribute('aria-label', label); sendBtn.title = label;
    resize();
  }

  function submit(text) {
    var q = (typeof text === 'string' ? text : input.value).trim();
    if (!q || current) return;
    var controller = typeof AbortController === 'undefined' ? { abort: function () {} } : new AbortController();
    if (typeof text !== 'string') input.value = '';
    setBusy(controller);
    renderIntro();
    var question = addQuestion(q), box = addAnswer(), streamed = '', live = null, follow = true;
    box.appendChild(el('div', { class: 'wait' }, [
      el('div', { class: 'on' }, [el('i'), el('span', { text: 'Đang tìm điều luật liên quan' })]),
      el('div', {}, [el('i'), el('span', { text: 'Viết câu trả lời và đối chiếu căn cứ' })])]));
    status.textContent = 'Đang tra cứu văn bản luật';

    // Giữ câu hỏi ở đầu khung để đọc câu trả lời từ trên xuống; ngừng khi người dùng tự cuộn.
    function release() { follow = false; }
    function pin() { if (follow) log.scrollTop = question.offsetTop - 12; }
    ['wheel', 'touchmove', 'keydown', 'mousedown'].forEach(function (ev) { log.addEventListener(ev, release, { passive: true }); });
    pin();

    ask(q, function (piece) {
      streamed += piece;
      if (!live) { clear(box); live = box.appendChild(el('div', { class: 'text' })); }
      renderText(live, streamed); pin();
    }, controller.signal).then(function (r) {
      if (current !== controller) return;
      var turn = { q: q, r: r, vote: 0 };
      turns.push(turn); renderAnswer(box, turn); saveTurns();
      setFoot(r.disclaimer);
      status.textContent = 'Đã có câu trả lời';
    }).catch(function (e) {
      if (current !== controller) return;
      renderError(box, q, e); status.textContent = friendly(e);
    }).then(function () {
      ['wheel', 'touchmove', 'keydown', 'mousedown'].forEach(function (ev) { log.removeEventListener(ev, release); });
      if (current !== controller) return;
      pin(); setBusy(null);
      input.placeholder = 'Hỏi tiếp hoặc bổ sung tình huống...';
      if (isOpen() && !isPhone()) input.focus({ preventScroll: true });
    });
  }

  function startOver() {
    var running = current;
    if (running) { setBusy(null); running.abort(); }
    turns = []; tab.del(HISTORY_KEY); clear(log); intro = null; input.placeholder = placeholder;
    renderIntro(); log.scrollTop = 0; input.focus();
  }

  function resize() {
    input.style.height = '46px';
    if (isOpen()) input.style.height = Math.min(132, input.scrollHeight + 2) + 'px';
    sendBtn.disabled = !current && !input.value.trim();
    var near = input.value.length > MAX_LEN * 0.8;
    count.hidden = !near;
    if (near) count.textContent = input.value.length + '/' + MAX_LEN + ' ký tự';
  }

  // Phông tải khi mở khung lần đầu; tên riêng để không đụng phông của trang chủ. Trang chủ chặn bằng CSP thì dùng phông máy.
  var fontsAsked = false;
  function loadFonts() {
    if (fontsAsked || typeof FontFace === 'undefined') return;
    fontsAsked = true;
    var vi = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
    [['Ro Luat Sans', 'be-vietnam-pro-400', '400'], ['Ro Luat Sans', 'be-vietnam-pro-600', '600'], ['Ro Luat Serif', 'literata', '400 700']].forEach(function (f) {
      ['latin', 'vietnamese'].forEach(function (part) {
        var d = { weight: f[2], display: 'swap' }; if (part === 'vietnamese') d.unicodeRange = vi;
        document.fonts.add(new FontFace(f[0], 'url("' + api + '/brand/' + f[1] + '-' + part + '.woff2")', d));
      });
    });
  }

  // ---------- Đóng mở ----------
  function isPhone() { return window.matchMedia('(max-width:480px)').matches; }
  // Bàn phím ảo che ô nhập trên iOS: co khung theo vùng nhìn thấy.
  function fitViewport() {
    var v = window.visualViewport, on = v && isPhone() && isOpen();
    panel.style.height = on ? v.height + 'px' : '';
    panel.style.top = on ? v.offsetTop + 'px' : '';
    panel.style.bottom = on ? 'auto' : '';
    if (isPhone()) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal');
  }
  function open() {
    loadFonts(); panel.classList.add('open'); drawToggle(true);
    fitViewport(); resize();
    if (isPhone()) log.focus(); else input.focus();
    if (turns.length && !current) { var qs = log.querySelectorAll('.user'); if (qs.length) log.scrollTop = qs[qs.length - 1].offsetTop - 12; }
    ensureToken(false).then(function () {
      setFoot(config.disclaimer);
      scope.textContent = (config.fields || []).join(', ');
      if (!turns.length && !current) renderIntro();
    }).catch(function (e) {
      if (!turns.length && !current && e.status === 403) {
        renderIntro(); intro.appendChild(el('div', { class: 'note', text: friendly(e) }));
      }
    });
  }
  function close() {
    panel.classList.remove('open'); drawToggle(false); fitViewport(); toggle.focus();
  }
  panel.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { ev.stopPropagation(); close(); }
    else if (ev.key === 'Tab' && isPhone()) {  // khung chiếm trọn màn hình: giữ tiêu điểm bên trong
      var f = Array.prototype.filter.call(panel.querySelectorAll('button,summary,a,textarea'), function (n) { return !n.disabled && n.offsetParent; });
      var at = root.activeElement;
      if (ev.shiftKey && at === f[0]) { ev.preventDefault(); f[f.length - 1].focus(); }
      else if (!ev.shiftKey && at === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
    }
  });
  input.addEventListener('input', resize);
  input.addEventListener('keydown', function (ev) {
    // isComposing: bộ gõ tiếng Việt đang ghép chữ thì Enter chưa phải là gửi.
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); submit(); }
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }

  turns = loadTurns();
  renderIntro();
  turns.forEach(function (t) { addQuestion(t.q); renderAnswer(addAnswer(), t); });
  if (turns.length) input.placeholder = 'Hỏi tiếp hoặc bổ sung tình huống...';
  resize();
  document.body.appendChild(host);
  window.LegalChatWidget = { open: open, close: close, ask: function (q) { open(); submit(String(q).slice(0, MAX_LEN)); } };
})();
