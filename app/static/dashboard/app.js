/* Trang quản trị đối tác. Mọi nội dung hiển thị đặt bằng textContent (không chèn HTML) để tránh XSS. */
(function () {
  'use strict';
  var KEY_STORE = 'legal_dash_sk';
  var $ = function (id) { return document.getElementById(id); };
  var UI = DashUI, el = UI.el, clear = UI.clear, fmt = UI.fmt, GROUPS = UI.GROUPS, groupOf = UI.groupOf,
    isoDay = UI.isoDay, viDay = UI.viDay, percent = UI.percent, vnd = UI.vnd;
  var lastPk = null, tenant = null, keyList = null;
  var REASONS = { incorrect: 'Sai nội dung', incomplete: 'Thiếu thông tin', unclear: 'Khó hiểu', other: 'Lý do khác', none: 'Không nêu lý do' };

  function store(k, v) {
    try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* bỏ qua */ }
  }
  function load(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

  var bannerTimer = null;
  function banner(text, isError) {
    var b = $('banner');
    b.textContent = text; b.className = 'banner' + (isError ? ' error' : ''); b.hidden = !text;
    clearTimeout(bannerTimer);
    if (text && !isError) bannerTimer = setTimeout(function () { b.hidden = true; }, 4000);
  }

  function api(method, path, body) {
    var key = load(KEY_STORE);
    var opts = { method: method, headers: { 'Authorization': 'Bearer ' + key }, cache: 'no-store' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.status === 401) { logout('Khóa không hợp lệ hoặc đã bị thu hồi.'); throw new Error('unauthorized'); }
        if (!r.ok) {
          var msg = data && data.error && data.error.message;
          if (!msg && Array.isArray(data.detail)) msg = 'Dữ liệu không hợp lệ.';
          throw new Error(msg || ('Lỗi ' + r.status));
        }
        return data;
      });
    });
  }
  function guard(p) { return p.catch(function (e) { if (e.message !== 'unauthorized') banner(e.message, true); }); }

  function logout(message) {
    store(KEY_STORE, null); lastPk = null; tenant = null; keyList = null;
    $('new-key').hidden = true; $('new-key-value').textContent = '';
    $('app').hidden = true; $('who').hidden = true; $('login').hidden = false; $('sk').value = '';
    banner(message || '', !!message);
  }

  // Khóa nút gửi trong lúc chờ để không gửi hai lần.
  function saving(form, p) {
    var b = form.querySelector('button[type=submit]'); b.disabled = true;
    var done = function () { b.disabled = false; };
    p.then(done, done); return guard(p);
  }

  /* ---------- điều hướng giữa các mục (theo #) ---------- */
  var VIEWS = ['tong-quan', 'cau-tra-loi', 'widget', 'khoa-api', 'thanh-toan'];
  function route() {
    var id = location.hash.slice(1);
    if (VIEWS.indexOf(id) < 0) id = VIEWS[0];
    VIEWS.forEach(function (v) { $(v).hidden = v !== id; });
    Array.prototype.forEach.call($('nav').children, function (a) {
      if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

  /* ---------- hiển thị ---------- */
  function renderTenant(t) {
    tenant = t;
    $('tenant-name').textContent = t.name + (t.status === 'suspended' ? ' (đã tạm ngừng)' : '');
    $('who').hidden = false; $('login').hidden = true; $('app').hidden = false;
    $('tone').value = t.config.tone || '';
    $('disclaimer').value = t.config.disclaimer || '';
    renderHandoff(t.config.handoff || {});
    var list = $('fields-list'); clear(list);
    t.fields.forEach(function (f) {
      var id = 'f-' + f.code;
      var cb = el('input', { type: 'checkbox', id: id, 'data-code': f.code });
      cb.checked = !!f.enabled;
      var off = f.status === 'not_available';
      if (off) { cb.disabled = true; cb.checked = false; }
      var badge = { not_available: 'chưa mở', experimental: 'thử nghiệm', verified: 'đã kiểm định' }[f.status] || f.status;
      list.appendChild(el('div', { class: 'field' }, [cb, el('label', { 'for': id }, [
        el('span', { text: f.name }), el('span', { class: 'badge ' + f.status, text: badge })])]));
    });
    renderOrigins(t.origins);
    updateSnippet(); renderSetup();
  }

  function renderHandoff(map) {
    var box = $('handoff-rows'); clear(box);
    Object.keys(map).forEach(function (k) { addHandoffRow(k, map[k]); });
    if (!box.children.length) addHandoffRow('', '');
  }
  function addHandoffRow(k, v) {
    var box = $('handoff-rows');
    if (box.children.length >= 10) { banner('Tối đa 10 kênh.', true); return; }
    var row = el('div', { class: 'row' }, [
      el('input', { 'aria-label': 'Tên kênh', placeholder: 'Hotline', maxlength: '50', 'data-role': 'k' }),
      el('input', { 'aria-label': 'Số điện thoại, email hoặc đường dẫn', placeholder: 'Số điện thoại, email hoặc đường dẫn', maxlength: '300', 'data-role': 'v' }),
      el('button', { type: 'button', class: 'secondary', text: 'Xóa' })]);
    row.children[0].value = k || ''; row.children[1].value = v || '';
    row.children[2].addEventListener('click', function () { box.removeChild(row); });
    box.appendChild(row);
  }

  function renderOrigins(list) {
    var ul = $('origins'); clear(ul);
    if (!list.length) ul.appendChild(el('li', { class: 'hint', text: 'Chưa có trang web nào nên khung chat chưa chạy được. Thêm địa chỉ trang web của bạn bên dưới.' }));
    list.forEach(function (o) {
      var b = el('button', { type: 'button', class: 'secondary', text: 'Xóa' });
      b.setAttribute('aria-label', 'Xóa ' + o);
      b.addEventListener('click', function () {
        if (!confirm('Xóa ' + o + '? Khung chat trên trang này sẽ ngừng hoạt động.')) return;
        guard(api('DELETE', '/v1/tenant/origins?origin=' + encodeURIComponent(o)).then(function () { banner('Đã xóa trang web.'); return refreshOrigins(); }));
      });
      ul.appendChild(el('li', {}, [el('span', { text: o }), b]));
    });
  }

  function renderKeys(keys) {
    keyList = keys; renderSetup();
    var tb = $('keys').tBodies[0]; clear(tb);
    keys.forEach(function (k) {
      var action = el('td');
      if (!k.revoked_at && !k.current) {
        var b = el('button', { type: 'button', class: 'danger', text: 'Thu hồi' });
        b.addEventListener('click', function () {
          if (!confirm('Thu hồi khóa ' + k.prefix + '? Hệ thống đang dùng khóa này sẽ ngừng hoạt động.')) return;
          guard(api('DELETE', '/v1/tenant/keys/' + encodeURIComponent(k.id)).then(function () {
            banner('Đã thu hồi khóa.'); return loadKeys();
          }));
        });
        action.appendChild(b);
      } else {
        action.textContent = k.revoked_at ? 'Đã thu hồi' : 'Khóa đang dùng';
      }
      tb.appendChild(el('tr', {}, [el('td', {}, [el('code', { text: k.prefix + '…' })]),
        el('td', { text: k.kind === 'pk' ? 'Công khai' : 'Bí mật' }), el('td', { text: k.label || '' }), el('td', { text: fmt(k.last_used_at) }), action]));
    });
  }

  var STATUS_NAMES = { answered: 'Trả lời có căn cứ', insufficient_basis: 'Chưa đủ căn cứ', needs_clarification: 'Hỏi lại để làm rõ', small_talk: 'Chào hỏi',
    handoff_recommended: 'Nên gặp người tư vấn', llm_error: 'Lỗi tạo câu trả lời', aborted: 'Người hỏi dừng giữa chừng' };
  function renderUsage(data) {
    var days = Number($('days').value), p = UI.periods(data.rows, days), total = p.now.total;
    $('range').textContent = 'Từ ' + viDay(p.from) + ' đến ' + viDay(isoDay(new Date()));
    renderReasons(data.reasons.filter(function (x) { return x.day >= p.from; }));
    UI.usageTiles($('usage-summary'), p);
    $('usage-empty').hidden = !!total; $('usage-data').hidden = !total;
    if (!total) return;
    UI.legend($('legend'), p);
    UI.renderChart($('chart'), $('chart-tip'), days, p.now.byDay);

    var tb = $('usage').tBodies[0]; clear(tb);
    p.now.rows.slice().reverse().forEach(function (r) {
      tb.appendChild(el('tr', {}, [el('td', { text: viDay(r.day) }), el('td', { text: STATUS_NAMES[r.status] || r.status }),
        el('td', { class: 'num', text: String(r.n) }), el('td', { class: 'num', text: String(r.helpful) }),
        el('td', { class: 'num', text: String(r.unhelpful) }),
        el('td', { class: 'num', text: (r.avg_ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' giây' })]));
    });
  }

  function renderReasons(list) {
    var sums = {}, total = 0, ul = $('reasons'); clear(ul);
    list.forEach(function (x) { sums[x.reason] = (sums[x.reason] || 0) + x.n; total += x.n; });
    $('reasons-empty').hidden = !!total; $('reasons-total').hidden = !total; $('reasons-total').textContent = total + ' lượt';
    Object.keys(sums).sort(function (a, b) { return sums[b] - sums[a]; }).forEach(function (k, i, keys) {
      var bar = el('i'); bar.style.width = sums[k] / sums[keys[0]] * 100 + '%';
      ul.appendChild(el('li', {}, [el('b', { text: REASONS[k] || k }), el('div', {}, [bar]), el('span', { class: 'num', text: String(sums[k]) })]));
    });
  }

  function renderSetup() {
    if (!tenant || !keyList) return;
    var fields = tenant.fields.filter(function (f) { return f.enabled; }).map(function (f) { return f.name; }),
      ways = Object.keys(tenant.config.handoff || {});
    var steps = [
      { ok: tenant.origins.length > 0, done: 'Trang web đã khai', note: tenant.origins.join(', '), todo: 'Chưa khai trang web', href: '#widget' },
      { ok: keyList.some(function (k) { return k.kind === 'pk' && !k.revoked_at; }), done: 'Đã có khóa công khai', todo: 'Chưa có khóa công khai', href: '#widget' },
      { ok: fields.length > 0, done: 'Lĩnh vực đang bật', note: fields.join(', '), todo: 'Chưa bật lĩnh vực nào', href: '#cau-tra-loi' },
      { ok: ways.length > 0, done: 'Liên hệ người tư vấn', note: ways.join(', '), todo: 'Chưa có liên hệ người tư vấn', href: '#cau-tra-loi' }
    ];
    var ul = $('setup-list'); clear(ul);
    steps.forEach(function (s) {
      ul.appendChild(el('li', s.ok ? { class: 'done' } : {}, [UI.icon(s.ok ? 'check' : 'warn'),
        el('div', {}, [el('b', { text: s.ok ? s.done : s.todo }), s.ok && s.note ? el('small', { text: s.note }) : null]),
        s.ok ? null : el('a', { class: 'state', href: s.href, text: 'Thêm', 'aria-label': 'Thêm: ' + s.todo })]));
    });
  }

  /* ---------- mã nhúng ---------- */
  function attrText(v) { return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
  function textOn(hex) {  // cùng quy tắc với widget.js: nền sáng thì dùng chữ tối
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 1.05 / (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05) >= 4.5 ? '#fff' : '#111827';
  }
  function updateSnippet() {
    var title = $('look-title').value.trim(), welcome = $('look-welcome').value.trim().replace(/\s+/g, ' ');
    var color = $('look-color').value, side = $('look-side').value;
    var code = '<script src="' + location.origin + '/widget.js" data-key="' + (lastPk || 'pk_live_...') + '"';
    if (title) code += ' data-title="' + attrText(title) + '"';
    if (welcome) code += ' data-welcome="' + attrText(welcome) + '"';
    if (color !== '#1a4fcf') code += ' data-color="' + color + '"';
    if (side === 'left') code += ' data-position="left"';
    $('snippet').value = code + ' async></' + 'script>';
    $('snippet-hint').textContent = lastPk ? 'Đã điền khóa công khai bạn vừa tạo.'
      : 'Mã chưa có khóa nên chưa dùng được. Tạo khóa mới ở nút bên dưới, hoặc thay pk_live_... bằng khóa công khai bạn đang giữ.';
    $('copy-snippet').hidden = !lastPk; $('make-pk').hidden = !!lastPk;
    $('mock-title').textContent = title || $('look-title').placeholder;
    $('mock-scope').textContent = tenant ? tenant.fields.filter(function (f) { return f.enabled; }).map(function (f) { return f.name; }).join(', ') : '';
    $('mock-welcome').textContent = welcome || $('look-welcome').placeholder;
    $('mock-head').style.background = $('mock-btn').style.background = color;
    $('mock-title').style.color = $('mock-head').style.color = $('mock-btn').style.color = textOn(color);
    $('mock').className = 'mock ' + side;
    Array.prototype.forEach.call($('swatches').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-color') === color)); });
  }
  [['#1a4fcf', 'Xanh dương'], ['#0b6b4f', 'Xanh lá'], ['#7a1838', 'Đỏ mận'], ['#8a4b00', 'Nâu'], ['#26262b', 'Đen']].forEach(function (c) {
    var b = el('button', { type: 'button', 'data-color': c[0], 'aria-label': c[1], title: c[1] }); b.style.background = c[0];
    b.addEventListener('click', function () { $('look-color').value = c[0]; updateSnippet(); });
    $('swatches').appendChild(b);
  });
  $('stage').querySelector('.tabs').addEventListener('click', function (e) {
    var state = e.target.getAttribute('data-state'); if (!state) return;
    Array.prototype.forEach.call(this.children, function (b) { b.setAttribute('aria-pressed', String(b === e.target)); });
    Array.prototype.forEach.call($('mock').querySelectorAll('[data-show]'), function (b) { b.hidden = b.getAttribute('data-show') !== state; });
  });
  $('make-pk').addEventListener('click', function () {
    var b = this; b.disabled = true;
    guard(api('POST', '/v1/tenant/keys', { kind: 'pk', label: 'Khung chat' }).then(function (d) {
      lastPk = d.key; updateSnippet(); banner('Đã tạo khóa và điền vào mã nhúng.'); return loadKeys();
    })).then(function () { b.disabled = false; });
  });

  /* ---------- gói và hóa đơn ---------- */
  function renderBilling(b) {
    var names = {}, list = $('plan-list'), box = $('invoices'); clear(list); clear(box);
    b.plans.forEach(function (p) { names[p.code] = p.name; });
    var billed = b.invoices.some(function (v) { return v.status === 'unpaid' && v.plan === b.requested_plan; });
    $('price-note').hidden = !b.prices_provisional;
    $('plan-note').hidden = !b.requested_plan || billed;
    if (b.requested_plan) $('plan-note').textContent = 'Đã nhận yêu cầu chuyển sang gói ' + (names[b.requested_plan] || b.requested_plan) + '. Hóa đơn sẽ hiện bên dưới sau khi hai bên thống nhất.';
    $('tenant-plan').textContent = 'Gói ' + (names[b.plan] || b.plan);
    b.plans.forEach(function (p) {
      var state;
      if (p.code === b.plan) state = el('span', { class: 'badge verified', text: 'Đang dùng' });
      else if (p.code === b.requested_plan) state = el('span', { class: 'badge experimental', text: 'Đã yêu cầu' });
      else if (p.price_vnd_month !== 0) {
        state = el('button', { type: 'button', class: 'secondary', text: 'Yêu cầu gói này', 'aria-label': 'Yêu cầu gói ' + p.name });
        state.addEventListener('click', function () {
          state.disabled = true;
          guard(api('POST', '/v1/tenant/billing/plan-request', { plan: p.code }).then(function () {
            banner('Đã gửi yêu cầu gói ' + p.name + '.'); return loadBilling();
          })).then(function () { state.disabled = false; });
        });
      }
      var price = p.price_vnd_month === null ? 'Liên hệ báo giá' : p.price_vnd_month ? vnd(p.price_vnd_month) + '/tháng' : 'Miễn phí';
      list.appendChild(el('li', p.code === b.plan ? { class: 'now' } : {}, [el('b', { text: p.name }), el('span', { class: 'price', text: price }),
        el('p', { class: 'hint', text: p.summary }), state || null]));
    });
    if (!b.invoices.length) {
      box.appendChild(el('div', { class: 'empty' }, [el('p', { text: 'Chưa có hóa đơn. Hóa đơn xuất hiện ở đây khi bạn chuyển sang gói trả phí.' })]));
    }
    b.invoices.forEach(function (v) { box.appendChild(renderInvoice(v, names, b.bank)); });
  }
  function renderInvoice(v, names, bank) {
    var today = isoDay(new Date()), late = v.status === 'unpaid' && v.due_on < today;
    var card = el('section', { class: 'invoice', 'aria-label': 'Hóa đơn ' + v.code }, [
      el('div', { class: 'head' }, [
        el('div', {}, [el('b', { class: 'amount', text: vnd(v.amount_vnd) }), el('div', { class: 'hint', text: 'Gói ' + (names[v.plan] || v.plan) + ', hóa đơn ' + v.code })]),
        el('span', { class: 'badge ' + (v.status === 'paid' ? 'verified' : late ? 'late' : 'experimental'),
          text: v.status === 'paid' ? 'Đã thanh toán' : late ? 'Quá hạn' : 'Chờ thanh toán' })])]);
    if (v.status === 'paid') { card.appendChild(el('p', { class: 'hint', text: 'Nhận tiền ngày ' + new Date(v.paid_at).toLocaleDateString('vi-VN') })); return card; }
    card.appendChild(el('p', { text: 'Hạn thanh toán: ' + viDay(v.due_on) + '.' }));
    if (!bank) { card.appendChild(el('p', { class: 'hint', text: 'Thông tin chuyển khoản sẽ được gửi qua email.' })); return card; }
    var rows = [['Ngân hàng', bank.bank], ['Số tài khoản', bank.account, 1], ['Chủ tài khoản', bank.holder],
      ['Số tiền', vnd(v.amount_vnd), 1, String(v.amount_vnd)], ['Nội dung', v.code, 1]];
    card.appendChild(el('dl', { class: 'bank' }, rows.map(function (r) {
      var copy = null;
      if (r[2]) {
        copy = el('button', { type: 'button', class: 'link', text: 'Sao chép', 'aria-label': 'Sao chép ' + r[0].toLowerCase() });
        copy.addEventListener('click', function () { copyFrom(function () { return r[3] || r[1]; }, 'Đã sao chép ' + r[0].toLowerCase() + '.'); });
      }
      return el('div', {}, [el('dt', { text: r[0] }), el('dd', {}, [el('span', { text: r[1] }), copy])]);
    })));
    card.appendChild(el('p', { class: 'hint', text: 'Ghi đúng nội dung chuyển khoản để khớp hóa đơn. Gói được kích hoạt sau khi chúng tôi xác nhận đã nhận tiền.' }));
    return card;
  }

  /* ---------- tải dữ liệu ---------- */
  function refresh() {
    return api('GET', '/v1/tenant').then(renderTenant).then(function () {
      return Promise.all([loadKeys(), loadUsage(), loadBilling()]);
    });
  }
  // Chỉ vẽ lại domain để không xóa phần đang nhập dở ở biểu mẫu khác.
  function refreshOrigins() {
    return api('GET', '/v1/tenant').then(function (t) { tenant.origins = t.origins; renderOrigins(t.origins); renderSetup(); });
  }
  function loadKeys() { return api('GET', '/v1/tenant/keys').then(function (d) { renderKeys(d.keys); }); }
  function loadBilling() { return api('GET', '/v1/tenant/billing').then(renderBilling); }
  function loadUsage() { return api('GET', '/v1/tenant/usage?days=' + $('days').value * 2).then(renderUsage); }

  /* ---------- sự kiện ---------- */
  window.addEventListener('hashchange', route);
  $('look-form').addEventListener('input', updateSnippet);
  $('look-form').addEventListener('submit', function (e) { e.preventDefault(); });
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var key = $('sk').value.trim();
    if (key.indexOf('sk_') !== 0) { banner('Cần khóa bí mật bắt đầu bằng sk_ (khóa pk_ không đăng nhập được).', true); return; }
    store(KEY_STORE, key); banner('');
    var b = this.querySelector('button'); b.disabled = true; b.textContent = 'Đang đăng nhập…';
    refresh().catch(function (err) {
      if (err.message !== 'unauthorized') { banner(err.message, true); logout(err.message); }
    }).then(function () { b.disabled = false; b.textContent = 'Đăng nhập'; });
  });
  $('logout').addEventListener('click', function () { logout(''); });

  $('handoff-add').addEventListener('click', function () { addHandoffRow('', ''); });
  $('config-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var handoff = {};
    Array.prototype.forEach.call($('handoff-rows').children, function (row) {
      var k = row.children[0].value.trim(), v = row.children[1].value.trim();
      if (k && v) handoff[k] = v;
    });
    saving(this, api('PUT', '/v1/tenant/config', { tone: $('tone').value, disclaimer: $('disclaimer').value, handoff: handoff })
      .then(function (cfg) { tenant.config = cfg; renderSetup(); banner('Đã lưu cấu hình.'); }));
  });
  $('fields-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var codes = Array.prototype.filter.call($('fields-list').querySelectorAll('input[type=checkbox]'),
      function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-code'); });
    if (!codes.length) { banner('Cần bật ít nhất một lĩnh vực.', true); return; }
    saving(this, api('PUT', '/v1/tenant/fields', { fields: codes }).then(function () {
      tenant.fields.forEach(function (f) { f.enabled = codes.indexOf(f.code) >= 0; });
      renderSetup(); updateSnippet(); banner('Đã lưu lĩnh vực.');
    }));
  });
  $('origin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    saving(this, api('POST', '/v1/tenant/origins', { origin: $('origin').value.trim() }).then(function () {
      $('origin').value = ''; banner('Đã thêm trang web.'); return refreshOrigins();
    }));
  });
  $('key-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var kind = $('key-kind').value;
    saving(this, api('POST', '/v1/tenant/keys', { kind: kind, label: $('key-label').value }).then(function (d) {
      $('new-key-value').textContent = d.key; $('new-key').hidden = false; $('key-label').value = '';
      window.scrollTo(0, 0);
      if (kind === 'pk') { lastPk = d.key; updateSnippet(); }
      return loadKeys();
    }));
  });
  function copyFrom(getText, done) {
    var t = getText();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { banner(done); },
      function () { banner('Không sao chép được; hãy chọn và sao chép thủ công.', true); });
    else banner('Trình duyệt không cho sao chép tự động; hãy chọn và sao chép thủ công.', true);
  }
  $('copy-key').addEventListener('click', function () { copyFrom(function () { return $('new-key-value').textContent; }, 'Đã sao chép khóa.'); });
  $('copy-snippet').addEventListener('click', function () { copyFrom(function () { return $('snippet').value; }, 'Đã sao chép mã nhúng.'); });
  $('days').addEventListener('change', function () { guard(loadUsage()); });

  route();
  if (load(KEY_STORE)) refresh().catch(function (err) { if (err.message !== 'unauthorized') logout(err.message); });
})();
