/*! Widget hỏi đáp pháp luật. Nhúng:
 *  <script src="https://API/widget.js" data-key="pk_live_..." async></script>
 *  Tùy chọn: data-api (mặc định cùng máy chủ với widget.js), data-title, data-color, data-position="left|right",
 *            data-placeholder, data-welcome.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.__legalWidgetLoaded) return;
  var key = script.getAttribute('data-key') || '';
  if (key.indexOf('pk_') !== 0) { console.error('[legal-widget] Thiếu data-key (khóa công khai pk_...)'); return; }
  window.__legalWidgetLoaded = true;

  var api = (script.getAttribute('data-api') || new URL(script.src, location.href).origin).replace(/\/+$/, '');
  var title = script.getAttribute('data-title') || 'Hỏi đáp pháp luật';
  var color = /^#[0-9a-fA-F]{3,8}$/.test(script.getAttribute('data-color') || '') ? script.getAttribute('data-color') : '#1a56db';
  var side = script.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var placeholder = script.getAttribute('data-placeholder') || 'Nhập câu hỏi của bạn...';
  var welcome = script.getAttribute('data-welcome') ||
    'Xin chào! Mình có thể giúp tra cứu quy định pháp luật. Thông tin chỉ mang tính tham khảo.';
  var MAX_LEN = 2000;

  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ } }
  };
  var SID_KEY = 'legal_widget_sid_' + key.slice(0, 20);
  var sessionId = store.get(SID_KEY) || null;
  var token = null, tokenExp = 0, busy = false;

  function el(tag, props, children) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (p) {
      if (p === 'class') n.className = props[p];
      else if (p === 'text') n.textContent = props[p];
      else n.setAttribute(p, props[p]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function apiError(res, body) {
    var e = new Error((body && body.error && body.error.message) || ('Lỗi ' + res.status));
    e.status = res.status; e.code = body && body.error && body.error.code; return e;
  }

  function post(path, bearer, payload) {
    return fetch(api + path, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (body) {
        if (!res.ok) throw apiError(res, body);
        return body;
      });
    });
  }

  function ensureToken(force) {
    if (!force && token && Date.now() < tokenExp - 30000) return Promise.resolve(token);
    return post('/v1/widget/session', key, sessionId ? { session_id: sessionId } : {}).then(function (r) {
      token = r.token; sessionId = r.session_id; tokenExp = Date.now() + r.expires_in * 1000;
      store.set(SID_KEY, sessionId); return token;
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

  function postStream(path, bearer, payload, onDelta) {
    return fetch(api + path, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return null; }).then(function (body) { throw apiError(res, body); });
      }
      if (!res.body || !res.body.getReader || typeof TextDecoder === 'undefined') return res.json();
      return readStream(res, onDelta);
    });
  }

  function ask(question, onDelta) {
    function send() { return postStream('/v1/widget/chat/stream', token, { question: question }, onDelta); }
    return ensureToken(false).then(send).catch(function (e) {
      if (e.status === 401) return ensureToken(true).then(send);  // token hết hạn: xin lại một lần
      throw e;
    });
  }

  // ---------- Giao diện (Shadow DOM để không đụng CSS của trang chủ) ----------
  var host = el('div', { id: 'legal-widget-host' });
  var root = host.attachShadow({ mode: 'open' });
  var css = el('style', { text:
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '.btn{position:fixed;bottom:20px;' + side + ':20px;width:56px;height:56px;border-radius:50%;border:0;' +
      'background:' + color + ';color:#fff;font-size:26px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);z-index:2147483646}' +
    '.panel{position:fixed;bottom:88px;' + side + ':20px;width:360px;max-width:calc(100vw - 24px);height:520px;' +
      'max-height:calc(100vh - 110px);background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.28);' +
      'display:none;flex-direction:column;overflow:hidden;z-index:2147483647;color:#1f2937}' +
    '.panel.open{display:flex}' +
    '.head{background:' + color + ';color:#fff;padding:12px 14px;font-weight:600;display:flex;justify-content:space-between;align-items:center}' +
    '.close{background:none;border:0;color:#fff;font-size:20px;cursor:pointer}' +
    '.log{flex:1;overflow-y:auto;padding:12px;background:#f3f4f6}' +
    '.msg{max-width:88%;margin:0 0 10px;padding:9px 12px;border-radius:10px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}' +
    '.user{margin-left:auto;background:' + color + ';color:#fff}' +
    '.bot{background:#fff;border:1px solid #e5e7eb}' +
    '.note{font-size:12px;color:#92400e;background:#fef3c7;border-radius:6px;padding:6px 8px;margin-top:6px}' +
    '.cites{margin-top:8px;font-size:12px}.cites summary{cursor:pointer;color:' + color + '}' +
    '.cite{margin:6px 0;padding:6px 8px;background:#f9fafb;border-radius:6px}.cite b{display:block}' +
    '.foot{font-size:11px;color:#6b7280;padding:6px 12px;border-top:1px solid #e5e7eb;background:#fff}' +
    '.form{display:flex;gap:8px;padding:10px;border-top:1px solid #e5e7eb;background:#fff}' +
    'textarea{flex:1;resize:none;height:42px;border:1px solid #d1d5db;border-radius:8px;padding:8px;font-size:14px}' +
    '.send{border:0;border-radius:8px;background:' + color + ';color:#fff;padding:0 14px;cursor:pointer}' +
    '.send[disabled]{opacity:.5;cursor:default}'
  });

  var log = el('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
  var input = el('textarea', { placeholder: placeholder, 'aria-label': 'Câu hỏi', maxlength: String(MAX_LEN) });
  var sendBtn = el('button', { class: 'send', type: 'button', text: 'Gửi' });
  var footer = el('div', { class: 'foot', text: 'Thông tin chỉ mang tính tham khảo, không thay thế tư vấn của luật sư.' });
  var closeBtn = el('button', { class: 'close', type: 'button', 'aria-label': 'Đóng', text: '×' });
  var panel = el('div', { class: 'panel', role: 'dialog', 'aria-label': title }, [
    el('div', { class: 'head' }, [el('span', { text: title }), closeBtn]),
    log, footer, el('div', { class: 'form' }, [input, sendBtn])
  ]);
  var toggle = el('button', { class: 'btn', type: 'button', 'aria-label': 'Mở hỏi đáp pháp luật', text: '💬' });
  root.appendChild(css); root.appendChild(panel); root.appendChild(toggle);

  function scrollDown() { log.scrollTop = log.scrollHeight; }
  function addMsg(text, who) {
    var m = el('div', { class: 'msg ' + who, text: text }); log.appendChild(m); scrollDown(); return m;
  }

  function renderBot(r, target) {
    var m = target || addMsg('', 'bot');
    m.textContent = r.answer;
    if (r.handoff && r.handoff.recommended) {
      var ch = r.handoff.channel || {}, extra = Object.keys(ch).map(function (k) { return ch[k]; }).join(' · ');
      m.appendChild(el('div', { class: 'note', text: 'Vụ việc này nên được người có chuyên môn tư vấn trực tiếp.' + (extra ? ' Liên hệ: ' + extra : '') }));
    }
    (r.warnings || []).forEach(function (w) { m.appendChild(el('div', { class: 'note', text: w })); });
    if (r.citations && r.citations.length) {
      var box = el('details', { class: 'cites' }, [el('summary', { text: 'Căn cứ pháp lý (' + r.citations.length + ')' })]);
      r.citations.forEach(function (c) {
        box.appendChild(el('div', { class: 'cite' }, [
          el('b', { text: c.article + ' – ' + c.document + ' (' + c.doc_number + ')' }),
          el('span', { text: c.text_excerpt + (c.text_excerpt.length >= 400 ? '…' : '') })
        ]));
      });
      m.appendChild(box);
    }
    scrollDown();
  }

  function friendly(e) {
    if (e.status === 429) return 'Bạn gửi hơi nhanh, vui lòng thử lại sau ít phút.';
    if (e.status === 403) return 'Widget chưa được phép hoạt động trên trang này.';
    if (e.status === 422) return e.message;
    return 'Hiện chưa trả lời được, vui lòng thử lại sau.';
  }

  function submit() {
    var q = input.value.trim();
    if (!q || busy) return;
    busy = true; sendBtn.disabled = true; input.value = '';
    addMsg(q, 'user');
    var bot = addMsg('Đang tra cứu...', 'bot'), streamed = '';
    ask(q, function (text) { streamed += text; bot.textContent = streamed; scrollDown(); })
      .then(function (r) { renderBot(r, bot); })
      .catch(function (e) { bot.textContent = friendly(e); })
      .then(function () { busy = false; sendBtn.disabled = false; input.focus(); });
  }

  function open() { panel.classList.add('open'); input.focus(); }
  function close() { panel.classList.remove('open'); toggle.focus(); }
  toggle.addEventListener('click', function () { panel.classList.contains('open') ? close() : open(); });
  closeBtn.addEventListener('click', close);
  sendBtn.addEventListener('click', submit);
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); submit(); }
    else if (ev.key === 'Escape') close();
  });

  addMsg(welcome, 'bot');
  document.body.appendChild(host);
  window.LegalChatWidget = { open: open, close: close };
})();
