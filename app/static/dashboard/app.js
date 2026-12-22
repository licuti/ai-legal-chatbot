/* Trang quản trị đối tác. Mọi nội dung hiển thị đặt bằng textContent (không chèn HTML) để tránh XSS. */
(function () {
  'use strict';
  var KEY_STORE = 'legal_dash_sk';
  var $ = function (id) { return document.getElementById(id); };
  var lastPk = null;

  function store(k, v) {
    try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* bỏ qua */ }
  }
  function load(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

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
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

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
    store(KEY_STORE, null); lastPk = null;
    $('app').hidden = true; $('who').hidden = true; $('login').hidden = false; $('sk').value = '';
    banner(message || '', !!message);
  }

  /* ---------- hiển thị ---------- */
  function renderTenant(t) {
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
    updateSnippet();
  }

  function renderHandoff(map) {
    var box = $('handoff-rows'); clear(box);
    Object.keys(map).forEach(function (k) { addHandoffRow(k, map[k]); });
  }
  function addHandoffRow(k, v) {
    var box = $('handoff-rows');
    if (box.children.length >= 10) { banner('Tối đa 10 kênh.', true); return; }
    var row = el('div', { class: 'row' }, [
      el('input', { 'aria-label': 'Tên kênh (ví dụ email)', placeholder: 'email', maxlength: '50', 'data-role': 'k' }),
      el('input', { 'aria-label': 'Giá trị', placeholder: 'hotro@congty.vn', maxlength: '300', 'data-role': 'v' }),
      el('button', { type: 'button', class: 'secondary', text: 'Xóa' })]);
    row.children[0].value = k || ''; row.children[1].value = v || '';
    row.children[2].addEventListener('click', function () { box.removeChild(row); });
    box.appendChild(row);
  }

  function renderOrigins(list) {
    var ul = $('origins'); clear(ul);
    if (!list.length) ul.appendChild(el('li', { class: 'hint', text: 'Chưa có domain nào; widget sẽ không chạy.' }));
    list.forEach(function (o) {
      var b = el('button', { type: 'button', class: 'secondary', text: 'Xóa' });
      b.addEventListener('click', function () {
        guard(api('DELETE', '/v1/tenant/origins?origin=' + encodeURIComponent(o)).then(refresh));
      });
      ul.appendChild(el('li', {}, [el('span', { text: o }), b]));
    });
  }

  function fmt(ts) { return ts ? new Date(ts).toLocaleString('vi-VN') : '-'; }

  function renderKeys(keys) {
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
      tb.appendChild(el('tr', {}, [el('td', { text: k.kind }), el('td', { text: k.prefix + '...' }),
        el('td', { text: k.label || '' }), el('td', { text: fmt(k.last_used_at) }), action]));
    });
  }

  function renderUsage(data) {
    var tb = $('usage').tBodies[0]; clear(tb);
    var total = 0, byStatus = {}, max = 1;
    data.rows.forEach(function (r) { total += r.n; byStatus[r.status] = (byStatus[r.status] || 0) + r.n; max = Math.max(max, r.n); });
    var sum = $('usage-summary'); clear(sum);
    var parts = Object.keys(byStatus).sort().map(function (s) { return s + ': ' + byStatus[s]; });
    sum.appendChild(el('p', { text: 'Tổng ' + total + ' lượt trong ' + data.days + ' ngày' + (parts.length ? ' (' + parts.join(', ') + ')' : '') + '.' }));
    data.rows.forEach(function (r) {
      var bar = el('span', { class: 'bar' }); bar.style.width = Math.max(4, Math.round(r.n / max * 120)) + 'px';
      tb.appendChild(el('tr', {}, [el('td', { text: r.day }), el('td', { text: r.status }),
        el('td', {}, [el('span', { text: String(r.n) + ' ' }), bar]), el('td', { text: String(r.avg_ms) })]));
    });
  }

  function updateSnippet() {
    var k = lastPk || 'pk_live_...';
    $('snippet').value = '<script src="' + location.origin + '/widget.js" data-key="' + k + '" async></' + 'script>';
  }

  /* ---------- tải dữ liệu ---------- */
  function refresh() {
    return api('GET', '/v1/tenant').then(renderTenant).then(function () {
      return Promise.all([loadKeys(), loadUsage()]);
    });
  }
  function loadKeys() { return api('GET', '/v1/tenant/keys').then(function (d) { renderKeys(d.keys); }); }
  function loadUsage() { return api('GET', '/v1/tenant/usage?days=' + encodeURIComponent($('days').value)).then(renderUsage); }

  /* ---------- sự kiện ---------- */
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var key = $('sk').value.trim();
    if (key.indexOf('sk_') !== 0) { banner('Cần khóa bí mật bắt đầu bằng sk_ (khóa pk_ không đăng nhập được).', true); return; }
    store(KEY_STORE, key); banner('');
    refresh().catch(function (err) {
      if (err.message !== 'unauthorized') { banner(err.message, true); logout(err.message); }
    });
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
    guard(api('PUT', '/v1/tenant/config', { tone: $('tone').value, disclaimer: $('disclaimer').value, handoff: handoff })
      .then(function () { banner('Đã lưu cấu hình.'); }));
  });
  $('fields-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var codes = Array.prototype.filter.call($('fields-list').querySelectorAll('input[type=checkbox]'),
      function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-code'); });
    if (!codes.length) { banner('Cần bật ít nhất một lĩnh vực.', true); return; }
    guard(api('PUT', '/v1/tenant/fields', { fields: codes }).then(function () { banner('Đã lưu lĩnh vực.'); }));
  });
  $('origin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    guard(api('POST', '/v1/tenant/origins', { origin: $('origin').value.trim() }).then(function () {
      $('origin').value = ''; banner('Đã thêm domain.'); return refresh();
    }));
  });
  $('key-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var kind = $('key-kind').value;
    guard(api('POST', '/v1/tenant/keys', { kind: kind, label: $('key-label').value }).then(function (d) {
      $('new-key-value').textContent = d.key; $('new-key').hidden = false; $('key-label').value = '';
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
  $('usage-form').addEventListener('submit', function (e) { e.preventDefault(); });

  if (load(KEY_STORE)) refresh().catch(function (err) { if (err.message !== 'unauthorized') logout(err.message); });
})();
