/* Mục Nhà cung cấp AI của /admin: thêm cấu hình, chạy câu hỏi mẫu, áp dụng, dự phòng, giới hạn chi phí.
   Mọi nội dung hiển thị đặt bằng textContent (không chèn HTML): câu trả lời của mô hình là dữ liệu không tin cậy. */
var AdminAI = (function () {
  'use strict';
  var UI = DashUI, el = UI.el, clear = UI.clear, A = window.AdminUI;
  var $ = function (id) { return document.getElementById(id); };
  var d = null, timer = null, keyFrom = '', opened = {};
  var WHO = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', other: 'Dịch vụ khác' };
  var KEYS = { anthropic: 'Lấy ở platform.claude.com, mục API keys.', openai: 'Lấy ở platform.openai.com, mục API keys.', google: 'Lấy ở aistudio.google.com, mục API keys.', other: 'Lấy ở trang của dịch vụ bạn dùng.' };

  function usd(n) { return n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: n && n < 0.1 ? 4 : 2 }) + ' USD'; }
  function num(id) { var v = $(id).value.trim().replace(',', '.'); return v === '' ? null : Number(v); }
  function find(ref) { return ref === 'env' ? d.env : d.configs.filter(function (c) { return c.id === ref; })[0]; }
  function nameOf(ref) { var c = find(ref); return c ? c.label : 'Trích nguyên văn điều luật, không dùng AI'; }
  function used(ref) { return d.usage.filter(function (u) { return u.config === ref; })[0]; }

  function load() {
    return A.api('GET', '/ai').then(function (r) { d = r; render(); watch(); });
  }
  function watch() {  // hỏi lại máy chủ trong lúc chạy câu hỏi mẫu
    clearTimeout(timer);
    if (d.configs.some(function (c) { return c.check_status === 'running'; })) timer = setTimeout(function () { A.guard(load()); }, 3000);
  }

  /* ---------- đang dùng và cảnh báo ---------- */
  function bar(text, bad, action) { return el('div', { class: 'aibar' + (bad ? ' bad' : '') }, [UI.icon('warn'), el('p', { text: text }), action]); }
  function alerts() {
    var box = $('ai-alerts'), active = find(d.active), n = 0, limit = d.monthly_limit_usd, u = used(d.active); clear(box);
    if (limit !== null && d.spent_usd >= limit) { n += 1; box.appendChild(bar('Đã tới giới hạn ' + usd(limit) + ' của tháng này nên bot ngừng trả lời câu hỏi luật. Tăng giới hạn ở cuối trang để bot chạy lại.', true)); }
    else if (limit !== null && d.spent_usd >= limit * d.warn_percent / 100) { n += 1; box.appendChild(bar('Đã dùng ' + usd(d.spent_usd) + ' trong giới hạn ' + usd(limit) + ' của tháng này.')); }
    if (limit !== null && active && active.price_in === null) box.appendChild(bar('Cấu hình đang dùng chưa có đơn giá nên giới hạn chi phí chưa có tác dụng.'));
    if (u && u.last_error_at && Date.now() - new Date(u.last_error_at) < 36e5) { n += 1; box.appendChild(bar('Bên đang dùng vừa lỗi lúc ' + UI.fmt(u.last_error_at) + '. ' + u.last_error, true)); }
    A.navCount('ai', n);
  }
  function detail(c) { return c ? [c.key_hint ? 'Khóa …' + c.key_hint : '', 'chờ tối đa ' + c.timeout_seconds + ' giây', 'tối đa ' + c.max_tokens.toLocaleString('vi-VN') + ' token', c.price_in === null ? 'chưa có đơn giá' : 'giá ' + usd(c.price_in) + ' gửi, ' + usd(c.price_out) + ' nhận mỗi 1 triệu token'].filter(Boolean).join(', ') : ''; }
  function now() {
    var box = $('ai-now'), edit = A.canEdit(); clear(box);
    box.appendChild(el('div', {}, [el('h3', { text: 'Bot đang dùng' }), el('b', { text: nameOf(d.active) }), el('p', { class: 'hint', text: detail(find(d.active)) }),
      edit && d.previous ? el('div', { class: 'acts' }, [A.button('Quay lại ' + nameOf(d.previous), 'secondary', function () {
        if (!confirm('Quay lại dùng ' + nameOf(d.previous) + '?')) return null;
        return A.api('POST', '/ai/undo').then(function () { A.banner('Đã quay lại cấu hình trước.'); return load(); });
      })]) : null]));
    box.appendChild(el('div', {}, [el('h3', { text: 'Dự phòng khi bên trên lỗi' }), el('b', { text: d.backup ? nameOf(d.backup) : 'Chưa có' }),
      el('p', { class: 'hint', text: d.backup ? detail(find(d.backup)) : 'Bên đang dùng lỗi thì khách không nhận được câu trả lời. Chọn một cấu hình đã đạt ở dưới để làm dự phòng.' }),
      edit && d.backup ? el('div', { class: 'acts' }, [A.button('Bỏ dự phòng', 'secondary', function () { return A.api('PUT', '/ai/backup', { id: null }).then(function () { A.banner('Đã bỏ dự phòng.'); return load(); }); })]) : null]));
  }

  /* ---------- danh sách cấu hình ---------- */
  function state(c) {
    if (c.id === d.active) return A.badge('verified', 'Đang dùng');
    if (c.id === d.backup) return A.badge('experimental', 'Dự phòng');
    if (c.id === 'env') return A.badge('', 'Có sẵn trên máy chủ');
    return { running: A.badge('experimental', 'Đang chạy câu hỏi mẫu'), passed: A.badge('verified', 'Đạt'), failed: A.badge('late', 'Chưa đạt') }[c.check_status] || A.badge('', 'Chưa kiểm tra');
  }
  function warnPrivacy(c) {
    return '\n\nTừ lúc này câu hỏi của khách được gửi tới ' + (c.provider === 'other' ? c.base_url : WHO[c.provider]) + '. Nếu đổi sang công ty khác, hãy cập nhật tên nhà cung cấp trong trang điều khoản và báo cho khách.';
  }
  function actions(c) {
    var ready = c.id === 'env' || c.check_status === 'passed', free = c.id !== d.active, list = [];
    if (ready && free) {
      list.push(A.button('Áp dụng', '', function () {
        if (!confirm('Cho bot dùng ' + c.label + '?' + warnPrivacy(c))) return null;
        return A.api('POST', '/ai/apply', { id: c.id }).then(function () { A.banner('Bot đã chuyển sang ' + c.label + '.'); return load(); });
      }, 'Áp dụng ' + c.label));
      if (c.id !== d.backup) list.push(A.button('Làm dự phòng', 'secondary', function () {
        if (!confirm('Dùng ' + c.label + ' làm dự phòng? Khi bên chính lỗi, câu hỏi của khách được gửi tới đây.')) return null;
        return A.api('PUT', '/ai/backup', { id: c.id }).then(function () { A.banner('Đã đặt ' + c.label + ' làm dự phòng.'); return load(); });
      }, 'Dùng ' + c.label + ' làm dự phòng'));
    }
    if (c.id !== 'env' && c.check_status !== 'running') list.push(A.button('Chạy lại câu hỏi mẫu', 'secondary', function () { return A.api('POST', '/ai/configs/' + c.id + '/check').then(load); }, 'Chạy lại câu hỏi mẫu với ' + c.label));
    list.push(A.button('Sửa thành bản mới', 'secondary', function () { openForm(c); }, 'Tạo cấu hình mới từ ' + c.label));
    if (c.id !== 'env' && free && c.id !== d.backup && c.check_status !== 'running') list.push(A.button('Xóa', 'danger', function () {
      if (!confirm('Xóa cấu hình ' + c.label + '? Khóa API đã lưu cũng bị xóa, không khôi phục được.')) return null;
      return A.api('DELETE', '/ai/configs/' + c.id).then(function () { A.banner('Đã xóa cấu hình.'); return load(); });
    }, 'Xóa ' + c.label));
    return el('div', { class: 'acts' }, list);
  }
  function cases(c) {
    if (!c.check_results || !c.check_results.length) return null;
    var RESULT = { passed: ['verified', 'Đạt'], failed: ['late', 'Chưa đạt'], error: ['late', 'Lỗi'], skipped: ['', 'Bỏ qua'] };
    var box = el('details', {}, [el('summary', { text: 'Xem từng câu trả lời' }), el('ul', { class: 'aicases' }, c.check_results.map(function (r) {
      return el('li', {}, [A.badge(RESULT[r.status][0], RESULT[r.status][1]), el('b', { text: r.question }),
        r.kind === 'refuse' ? el('p', { class: 'hint', text: 'Câu thử không có căn cứ: đạt khi mô hình nói là chưa đủ căn cứ.' }) : null,
        r.note ? el('p', { class: 'bad', text: r.note }) : null, r.answer ? el('p', { text: r.answer }) : null,
        r.cited.length ? el('p', { class: 'hint', text: 'Dẫn: ' + r.cited.join(', ') }) : null]);
    }))]);
    box.open = !!opened[c.id]; box.addEventListener('toggle', function () { opened[c.id] = box.open; });
    return box;
  }
  function list() {
    var ul = $('ai-list'); clear(ul);
    (d.env ? d.configs.concat(d.env) : d.configs).forEach(function (c) {
      var running = c.check_status === 'running', bar = null;
      if (running) { bar = el('progress', { max: String(c.check_total), 'aria-label': 'Tiến độ chạy câu hỏi mẫu' }); bar.value = c.check_done; }
      ul.appendChild(el('li', {}, [el('div', {}, [el('b', { text: c.label }), state(c)]), el('p', { class: 'hint', text: detail(c) }),
        running ? el('p', { role: 'status', text: 'Đã xong ' + c.check_done + '/' + c.check_total + ' câu. Bạn có thể rời trang, việc này vẫn chạy.' }) : null, bar,
        c.check_note ? el('p', { class: c.check_status === 'failed' ? 'bad' : '', text: c.check_note + ' (' + UI.fmt(c.checked_at) + ')' }) : null,
        cases(c), A.canEdit() ? actions(c) : null]));
    });
    $('ai-empty').hidden = ul.children.length > 0;
  }

  /* ---------- chi phí ---------- */
  function costs() {
    var tb = $('ai-usage').tBodies[0], calls = 0, guess = 0; clear(tb);
    d.usage.forEach(function (u) {
      calls += u.calls; guess += u.estimated;
      tb.appendChild(el('tr', {}, [el('td', {}, [el('b', { text: u.label })]), el('td', { class: 'num', text: u.calls.toLocaleString('vi-VN') }), el('td', { class: 'num', text: u.errors.toLocaleString('vi-VN') }),
        el('td', { class: 'num', text: (u.tokens_in + u.tokens_out).toLocaleString('vi-VN') }), el('td', { class: 'num', text: u.unpriced === u.calls && u.calls ? 'Chưa có đơn giá' : usd(u.cost_usd) })]));
    });
    $('ai-usage').hidden = !d.usage.length; $('ai-usage-empty').hidden = !!d.usage.length;
    $('ai-spent').textContent = 'Tháng này: ' + usd(d.spent_usd) + (d.monthly_limit_usd === null ? ', chưa đặt giới hạn.' : ' trong giới hạn ' + usd(d.monthly_limit_usd) + '.') +
      (guess ? ' Có ' + guess + '/' + calls + ' lượt phải ước tính số token vì nhà cung cấp không báo.' : '');
    if (document.activeElement !== $('ai-limit-usd') && document.activeElement !== $('ai-limit-warn')) {
      $('ai-limit-usd').value = d.monthly_limit_usd === null ? '' : String(d.monthly_limit_usd).replace('.', ',');
      $('ai-limit-warn').value = d.warn_percent;
    }
  }
  function render() { alerts(); now(); list(); costs(); }

  /* ---------- thêm cấu hình ---------- */
  function provider() { return $('ai-provider').value; }
  function sameHome() { var c = keyFrom && find(keyFrom); return !!c && c.provider === provider() && (provider() !== 'other' || c.base_url === $('ai-url').value.trim().replace(/\/+$/, '')); }
  function syncForm() {
    $('ai-url-box').hidden = provider() !== 'other'; $('ai-effort-box').hidden = provider() === 'anthropic';
    var c = sameHome() && find(keyFrom);
    $('ai-key-hint').textContent = c ? 'Để trống để dùng lại khóa đang lưu' + (c.key_hint ? ' (…' + c.key_hint + ')' : '') + '.' : KEYS[provider()] + ' Khóa được mã hóa khi lưu, sau đó chỉ hiện vài ký tự cuối.';
  }
  function clearModels() { clear($('ai-models')); $('ai-probe-out').hidden = true; }
  function openForm(c) {
    $('ai-form').reset(); keyFrom = c ? c.id : ''; clearModels();
    if (c) {
      $('ai-provider').value = c.provider; $('ai-url').value = c.base_url; $('ai-model').value = c.model; $('ai-timeout').value = c.timeout_seconds; $('ai-tokens').value = c.max_tokens;
      $('ai-effort').value = c.reasoning_effort; $('ai-in').value = c.price_in === null ? '' : String(c.price_in).replace('.', ','); $('ai-out').value = c.price_out === null ? '' : String(c.price_out).replace('.', ',');
    }
    $('ai-form-title').textContent = c ? 'Cấu hình mới từ ' + c.label : 'Thêm cấu hình';
    syncForm(); $('ai-new').hidden = false; $('ai-new').scrollIntoView({ block: 'start' }); $('ai-provider').focus({ preventScroll: true });
  }
  function closeForm() { $('ai-form').reset(); $('ai-new').hidden = true; keyFrom = ''; clearModels(); }
  function body() {
    var b = { provider: provider(), base_url: provider() === 'other' ? $('ai-url').value : '', api_key: $('ai-key').value, key_from: sameHome() ? keyFrom : '', model: $('ai-model').value.trim(),
      timeout_seconds: Number($('ai-timeout').value), max_tokens: Number($('ai-tokens').value), reasoning_effort: provider() === 'anthropic' ? '' : $('ai-effort').value, price_in: num('ai-in'), price_out: num('ai-out') };
    if ((b.price_in !== null && !(b.price_in >= 0)) || (b.price_out !== null && !(b.price_out >= 0))) throw new Error('Đơn giá phải là số, ví dụ 0,5.');
    return b;
  }
  function attempt(run) { try { return run(); } catch (e) { return Promise.reject(e); } }
  function tell(text, bad) { var o = $('ai-probe-out'); o.textContent = text; o.className = bad ? 'bad' : ''; o.hidden = false; }

  function init() {
    $('ai-add').addEventListener('click', function () { openForm(null); });
    $('ai-cancel').addEventListener('click', closeForm);
    $('ai-provider').addEventListener('change', function () { $('ai-model').value = ''; clearModels(); syncForm(); });
    $('ai-url').addEventListener('input', syncForm);
    $('ai-list-models').addEventListener('click', function () {
      A.busy($('ai-list-models'), attempt(function () {
        var b = body();
        return A.api('POST', '/ai/models', { provider: b.provider, base_url: b.base_url, api_key: b.api_key, key_from: b.key_from });
      }).then(function (r) {
        clear($('ai-models')); r.models.forEach(function (m) { $('ai-models').appendChild(el('option', { value: m })); });
        A.banner(r.models.length ? 'Đã tải ' + r.models.length + ' mô hình. Bấm vào ô Mô hình để chọn.' : 'Nhà cung cấp không trả về mô hình nào. Hãy gõ tên mô hình.'); $('ai-model').focus();
      }));
    });
    $('ai-probe').addEventListener('click', function () {
      if (!$('ai-form').reportValidity()) return;
      tell('Đang thử kết nối…');
      A.busy($('ai-probe'), attempt(function () { return A.api('POST', '/ai/probe', body()); }).then(function (r) {
        tell('Kết nối được. Chữ đầu tiên hiện sau ' + (r.first_ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' giây. Mô hình trả lời câu thử: "' + r.reply + '"');
      }, function (e) { tell(e.message, true); if (e.code === 'login_required') throw e; }));
    });
    $('ai-form').addEventListener('submit', function (e) {
      e.preventDefault();
      A.busy($('ai-save'), attempt(function () { return A.api('POST', '/ai/configs', body()); }).then(function () {
        closeForm(); A.banner('Đã lưu, đang chạy câu hỏi mẫu. Bot chưa dùng cấu hình này.'); return load();
      }));
    });
    $('ai-limit').addEventListener('submit', function (e) {
      e.preventDefault();
      var n = num('ai-limit-usd');
      if (n !== null && !(n > 0)) { A.banner('Giới hạn phải là số lớn hơn 0, hoặc để trống.', true); return; }
      if (n !== null && n <= d.spent_usd && !confirm('Tháng này đã dùng ' + usd(d.spent_usd) + '. Đặt giới hạn này thì bot ngừng trả lời ngay. Vẫn lưu?')) return;
      document.activeElement.blur();
      A.busy($('ai-limit-save'), A.api('PUT', '/ai/limit', { monthly_limit_usd: n, warn_percent: Number($('ai-limit-warn').value) }).then(function () { A.banner(n === null ? 'Đã bỏ giới hạn.' : 'Đã lưu giới hạn.'); return load(); }));
    });
  }
  init();
  return { load: load, close: closeForm };
})();
