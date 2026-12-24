/* Trang công khai. Mọi nội dung từ máy chủ đặt bằng textContent. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, props, children) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (p) {
      if (p === 'text') n.textContent = props[p]; else n.setAttribute(p, props[p]);
    });
    (children || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  var STATUS = { not_available: 'Chưa mở', experimental: 'Thử nghiệm', verified: 'Đã kiểm định' };

  function price(v) { return v === null ? 'Liên hệ' : v === 0 ? 'Miễn phí' : v.toLocaleString('vi-VN') + ' đ'; }
  var SVG = 'http://www.w3.org/2000/svg';
  function icon(name, cls) {
    var s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use');
    s.setAttribute('class', cls || 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/brand/icons.svg#' + name); s.appendChild(u); return s;
  }
  var DRAWN = ['lao_dong', 'bao_hiem_xa_hoi', 'dat_dai'];

  // Mỗi gói ghi "Mọi thứ trong ..." rồi tới phần thêm; bảng gộp lại để so từng tính năng.
  function renderPlans(table, plans) {
    var rows = [], has = {};
    plans.forEach(function (p, i) {
      p.features.forEach(function (f) {
        if (/^Mọi thứ trong/.test(f)) { rows.forEach(function (r) { if (has[r][i - 1]) has[r][i] = true; }); return; }
        if (!has[f]) { rows.push(f); has[f] = {}; }
        has[f][i] = true;
      });
    });
    var cls = function (i) { return i === 1 ? { 'class': 'hl2' } : {}; };
    clear(table);
    table.appendChild(el('thead', {}, [el('tr', {}, [el('th', {}, [el('span', { 'class': 'sr', text: 'Tính năng' })])].concat(plans.map(function (p, i) {
      return el('th', Object.assign({ scope: 'col' }, cls(i)), [el('b', { text: p.name }), el('span', { 'class': 'p', text: price(p.price_vnd_month) }),
        el('span', { text: p.price_vnd_month ? 'mỗi tháng' : '' })]);
    })))]));
    var asked = el('tr', {}, [el('th', { scope: 'row', text: 'Số câu hỏi mỗi ngày' })].concat(plans.map(function (p, i) {
      return el('td', cls(i), [el('b', { text: p.daily_questions.toLocaleString('vi-VN') })]);
    })));
    table.appendChild(el('tbody', {}, [asked].concat(rows.map(function (f) {
      return el('tr', {}, [el('th', { scope: 'row', text: f })].concat(plans.map(function (p, i) {
        return el('td', cls(i), has[f][i] ? [icon('check'), el('span', { 'class': 'sr', text: 'Có' })] : [el('span', { 'class': 'sr', text: 'Không' })]);
      })));
    })).concat(el('tr', {}, [el('td')].concat(plans.map(function (p, i) {
      return el('td', cls(i), [el('a', { 'class': 'btn' + (i === 1 ? '' : ' alt'), href: '/dang-ky', text: 'Dùng thử', 'aria-label': 'Dùng thử trước khi chọn gói ' + p.name })]);
    }))))));
  }

  function renderHome(info) {
    clear($('fields'));
    info.fields.forEach(function (f) {
      var open = f.status !== 'not_available';
      $('fields').appendChild(el('li', open ? { 'class': 'on' } : {}, [icon('il-' + (DRAWN.indexOf(f.code) < 0 ? 'khac' : f.code), 'il'),
        el('b', { text: f.name }), el('small', { text: open ? 'Đã có dữ liệu luật' : 'Chưa có dữ liệu' }),
        el('span', { 'class': 'tag ' + ({ not_available: 'off', experimental: 'warn' }[f.status] || 'ok'), text: STATUS[f.status] || f.status })]));
    });
    $('price-note').hidden = !info.prices_provisional;
    renderPlans($('plans'), info.plans);
    if (info.demo_key) loadDemo(info.demo_key);
  }

  // Khung chat thật kèm nút nổi. Ô "Hỏi thử" ở đầu trang chỉ hiện khi widget đã tải xong.
  function loadDemo(key) {
    var s = el('script', { src: '/widget.js', 'data-key': key, 'data-title': 'Hỏi thử Rõ Luật', 'data-label': 'Hỏi thử ngay', 'data-signup': '/dang-ky' });
    s.onload = function () { if (window.LegalChatWidget) $('try').hidden = false; };
    document.body.appendChild(s);
    $('try').addEventListener('submit', function (e) {
      e.preventDefault();
      var q = $('try-q').value.trim() || $('try-q').placeholder;
      $('try-q').value = ''; window.LegalChatWidget.ask(q);
    });
  }

  /* ---------- đăng ký ---------- */
  var INPUTS = ['org_name', 'contact_name', 'email', 'phone', 'website', 'note'];
  function renderFieldChoices(info) {
    var box = $('signup-fields'); clear(box);
    info.fields.forEach(function (f) {
      if (f.status === 'not_available') return;
      var cb = el('input', { type: 'checkbox', id: 'f-' + f.code, name: 'fields', value: f.code }); cb.checked = true;
      box.appendChild(el('div', { 'class': 'check' }, [cb,
        el('label', { 'for': 'f-' + f.code, text: f.name + (f.status === 'experimental' ? ' (thử nghiệm)' : '') })]));
    });
  }
  function chosen() {
    return Array.prototype.map.call(document.querySelectorAll('input[name=fields]:checked'), function (c) { return c.value; });
  }
  function setError(input, message) {
    var wrap = input.closest('.f'), old = wrap.querySelector('.err');
    if (old) wrap.removeChild(old);
    if (message) {
      wrap.appendChild(el('p', { 'class': 'err', id: input.id + '-err', text: message }));
      input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', input.id + '-err');
    } else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
  }
  function problem(input) {
    var v = input.value.trim();
    if (input.id === 'accept_terms') return input.checked ? '' : 'Bạn cần đồng ý để đăng ký.';
    if (input.required && v.length < 2) return 'Hãy điền mục này.';
    if (input.id === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Email chưa đúng, ví dụ ten@congty.vn.';
    if (input.id === 'phone' && v && !/^\+?[\d\s().-]{8,20}$/.test(v)) return 'Số điện thoại cần ít nhất 8 chữ số.';
    if (input.id === 'website' && v && !/^https?:\/\/[^\s/]+\/?$/i.test(v)) return 'Cần có dạng https://www.congty.vn, không kèm đường dẫn.';
    return '';
  }
  function setupSignup(form) {
    var all = INPUTS.concat('accept_terms').map($), alertBox = $('signup-error'), btn = form.querySelector('button');
    // Người dùng hay gõ thiếu https://: điền giúp khi rời ô.
    $('website').addEventListener('blur', function () {
      var v = this.value.trim(); if (v && !/^[a-z]+:\/\//i.test(v)) this.value = 'https://' + v;
    });
    all.forEach(function (i) {
      i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', function () { if (i.getAttribute('aria-invalid')) setError(i, problem(i)); });
      i.addEventListener('blur', function () { if (i.type !== 'checkbox' && i.value.trim()) setError(i, problem(i)); });
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); alertBox.hidden = true;
      var bad = all.filter(function (i) { var m = problem(i); setError(i, m); return m; });
      if (bad.length) { bad[0].focus(); return; }
      function fail(message) { alertBox.textContent = message; alertBox.hidden = false; alertBox.scrollIntoView({ block: 'center' }); }
      if (!chosen().length) { fail('Hãy chọn ít nhất một lĩnh vực.'); return; }
      var body = { fields: chosen(), accept_terms: true };
      INPUTS.forEach(function (k) { body[k] = $(k).value; });
      btn.disabled = true; btn.textContent = 'Đang gửi…';
      fetch('/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (d) {
            if (!r.ok) throw new Error((d.error && d.error.message) || 'Chưa gửi được đăng ký. Hãy thử lại sau ít phút.');
          });
        }, function () { throw new Error('Không kết nối được. Hãy kiểm tra mạng rồi gửi lại.'); })
        .then(function () {
          $('done-email').textContent = body.email.trim();
          form.hidden = true; $('signup-intro').hidden = true; $('signup-done').hidden = false; $('signup-done').focus();
          window.scrollTo(0, 0);
        })
        .catch(function (err) { fail(err.message); })
        .then(function () { btn.disabled = false; btn.textContent = 'Gửi đăng ký'; });
    });
  }

  if ($('signup')) setupSignup($('signup'));
  if ($('plans') || $('signup')) {
    fetch('/v1/site').then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (info) { if ($('plans')) renderHome(info); else renderFieldChoices(info); })
      .catch(function () {
        var box = $('fields') || $('signup-fields'); clear(box);
        box.appendChild(el($('fields') ? 'li' : 'p', { text: 'Chưa tải được danh sách. Hãy tải lại trang.' }));
      });
  }
})();
