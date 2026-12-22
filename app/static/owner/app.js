/* Trang quản trị của chủ hệ thống. Phiên nằm trong cookie HttpOnly nên script không giữ mật khẩu hay token.
   Mọi nội dung hiển thị đặt bằng textContent (không chèn HTML) để tránh XSS. */
(function () {
  'use strict';
  var UI = DashUI, el = UI.el, clear = UI.clear, vnd = UI.vnd;
  var $ = function (id) { return document.getElementById(id); };
  var user = null, plans = [], customers = [], planNames = {};

  var bannerTimer = null;
  function banner(text, isError) {
    var b = $('banner');
    b.textContent = text; b.className = 'banner' + (isError ? ' error' : ''); b.hidden = !text;
    clearTimeout(bannerTimer);
    if (text) bannerTimer = setTimeout(function () { b.hidden = true; }, isError ? 8000 : 4000);
  }

  function api(method, path, body) {
    var opts = { method: method, headers: { 'X-Admin': '1' }, cache: 'no-store', credentials: 'same-origin' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch('/v1/admin' + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.ok) return data;
        var err = new Error((data.error && data.error.message) || (r.status === 422 ? 'Dữ liệu chưa hợp lệ.' : 'Lỗi ' + r.status));
        err.code = data.error && data.error.code;
        if (err.code === 'login_required' && user) { showLogin(); banner('Phiên đã hết hạn, hãy đăng nhập lại.', true); }
        throw err;
      });
    }, function () { throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'); });
  }
  function guard(p) { return p.catch(function (e) { if (e.code !== 'login_required') banner(e.message, true); }); }
  // Khóa nút trong lúc chờ để không gửi hai lần.
  function busy(button, p) {
    button.disabled = true;
    var done = function () { button.disabled = false; };
    p.then(done, done); return guard(p);
  }
  function button(text, cls, run, label) {
    var b = el('button', { type: 'button', class: cls || '', text: text });
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', function () { var p = run(); if (p) busy(b, p); });
    return b;
  }
  function empty(text) { return el('div', { class: 'empty' }, [el('p', { text: text })]); }
  function badge(kind, text) { return el('span', { class: 'badge ' + kind, text: text }); }
  function planName(code) { return planNames[code] || code; }
  function canEdit() { return user && user.role === 'owner'; }

  /* ---------- đăng nhập ---------- */
  function show(id) { ['login', 'blocked', 'app'].forEach(function (v) { $(v).hidden = v !== id; }); $('who').hidden = id !== 'app'; }
  function showLogin() { user = null; customers = []; hideIssued(); $('password').value = ''; show('login'); }
  function start(me) {
    user = me; plans = me.plans; planNames = {};
    plans.forEach(function (p) { planNames[p.code] = p.name; });
    $('who-name').textContent = me.username + (me.role === 'viewer' ? ' (chỉ xem)' : '');
    Array.prototype.forEach.call(document.querySelectorAll('[data-owner]'), function (n) { n.hidden = !canEdit(); });
    fillInvoicePlans(); show('app'); route();
    return guard(reload());
  }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = { username: $('username').value, password: $('password').value };
    busy(e.target.querySelector('button'), api('POST', '/login', body).then(function (me) {
      $('password').value = ''; banner(''); return start(me);
    }));
  });
  $('logout').addEventListener('click', function () { guard(api('POST', '/logout').then(showLogin)); });

  /* ---------- điều hướng ---------- */
  var VIEWS = ['tong-quan', 'dang-ky', 'khach-hang', 'hoa-don', 'nhat-ky'];
  function route() {
    var id = location.hash.slice(1);
    if (VIEWS.indexOf(id) < 0) id = VIEWS[0];
    VIEWS.forEach(function (v) { $(v).hidden = v !== id; });
    Array.prototype.forEach.call($('nav').children, function (a) {
      if (a.getAttribute('href') === '#' + id) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', function () { banner(''); route(); });

  /* ---------- tổng quan ---------- */
  function navCount(view, n) {
    var a = $('nav').querySelector('[href="#' + view + '"]'), old = a.querySelector('.count');
    if (old) a.removeChild(old);
    if (n) a.appendChild(el('span', { class: 'count', text: String(n) }));
  }
  function renderOverview(d) {
    var t = d.todo, ul = $('todo'); clear(ul);
    navCount('dang-ky', t.signups); navCount('khach-hang', t.plan_requests); navCount('hoa-don', t.overdue);
    [[t.signups, ' đăng ký chờ duyệt', '#dang-ky', 'Duyệt'], [t.plan_requests, ' khách yêu cầu đổi gói', '#khach-hang', 'Xem'],
      [t.unpaid, ' hóa đơn chưa thanh toán' + (t.overdue ? ', ' + t.overdue + ' quá hạn' : ''), '#hoa-don', 'Xem']].forEach(function (r) {
      if (r[0]) ul.appendChild(el('li', {}, [el('b', { text: r[0] + r[1] }), el('a', { class: 'state', href: r[2], text: r[3], 'aria-label': r[3] + r[1] })]));
    });
    if (!ul.children.length) ul.appendChild(el('li', { class: 'done', text: 'Không có việc nào đang chờ.' }));

    var total = 0, sums = {}, byDay = {}, helpful = 0, votes = 0;
    UI.GROUPS.forEach(function (g) { sums[g.id] = 0; });
    d.rows.forEach(function (r) {
      var g = UI.groupOf(r.status).id, day = byDay[r.day] || (byDay[r.day] = { total: 0 });
      total += r.n; sums[g] += r.n; day.total += r.n; day[g] = (day[g] || 0) + r.n;
      helpful += r.helpful; votes += r.helpful + r.unhelpful;
    });
    $('usage-empty').hidden = !!total; $('usage-data').hidden = !total;
    if (!total) return;
    var tiles = $('tiles'); clear(tiles);
    [['Tổng lượt hỏi', total.toLocaleString('vi-VN'), ''],
      ['Trả lời có căn cứ', UI.percent(sums.answered, total), sums.answered.toLocaleString('vi-VN') + ' lượt'],
      ['Lỗi hoặc bị dừng', UI.percent(sums.failed, total), sums.failed.toLocaleString('vi-VN') + ' lượt'],
      ['Đánh giá hữu ích', UI.percent(helpful, votes), votes ? helpful + ' trên ' + votes + ' đánh giá' : 'Chưa có đánh giá']].forEach(function (r) {
      tiles.appendChild(el('div', {}, [el('dt', { text: r[0] }), el('dd', {}, [el('span', { text: r[1] }), r[2] ? el('small', { text: r[2] }) : null])]));
    });
    var legend = $('legend'); clear(legend);
    UI.GROUPS.forEach(function (g) { if (sums[g.id]) legend.appendChild(el('li', {}, [el('i', { class: g.id }), el('span', { text: g.name })])); });
    UI.renderChart($('chart'), $('chart-tip'), d.days, byDay);
    var tb = $('top').tBodies[0]; clear(tb);
    d.top.forEach(function (r) {
      tb.appendChild(el('tr', {}, [el('td', { text: r.name }), el('td', { class: 'num', text: r.n.toLocaleString('vi-VN') }),
        el('td', { class: 'num', text: UI.percent(r.answered, r.n) }),
        el('td', { class: 'num', text: (r.avg_ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' giây' })]));
    });
  }

  /* ---------- đăng ký ---------- */
  function facts(rows) {
    var dl = el('dl', { class: 'facts' });
    rows.forEach(function (r) { if (r[1]) { dl.appendChild(el('dt', { text: r[0] })); dl.appendChild(el('dd', { text: r[1] })); } });
    return dl;
  }
  function renderSignups(list) {
    var box = $('signups-pending'), done = $('signups-done'); clear(box); clear(done);
    list.forEach(function (s) {
      if (s.status !== 'pending') {
        done.appendChild(el('li', {}, [el('span', { text: s.org_name + ', ' + s.email }),
          badge(s.status === 'approved' ? 'verified' : '', s.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối')]));
        return;
      }
      var acts = el('div', { class: 'acts' }, [
        button('Duyệt và tạo khóa', '', function () {
          return api('POST', '/signups/' + s.id + '/approve').then(function (k) {
            issue('Đã duyệt ' + s.org_name, k.email, welcomeText(s.contact_name, k.sk, k.pk)); return reload();
          });
        }, 'Duyệt ' + s.org_name),
        button('Từ chối', 'danger', function () {
          if (!confirm('Từ chối đăng ký của ' + s.org_name + '? Hệ thống không tự báo cho người đăng ký.')) return null;
          return api('POST', '/signups/' + s.id + '/reject').then(function () { banner('Đã từ chối ' + s.org_name + '.'); return reload(); });
        }, 'Từ chối ' + s.org_name)]);
      box.appendChild(el('section', { class: 'item', 'aria-label': s.org_name }, [
        el('b', { class: 'big', text: s.org_name }),
        facts([['Liên hệ', s.contact_name], ['Email', s.email], ['Điện thoại', s.phone], ['Trang web', s.website],
          ['Lĩnh vực', s.fields.join(', ')], ['Mục đích', s.note], ['Gửi lúc', UI.fmt(s.created_at)]]),
        canEdit() ? acts : null]));
    });
    if (!box.children.length) box.appendChild(empty('Không có đăng ký nào đang chờ. Đăng ký mới từ trang giới thiệu sẽ hiện ở đây.'));
    if (!done.children.length) done.appendChild(el('li', { class: 'hint', text: 'Chưa xử lý đăng ký nào.' }));
  }

  /* ---------- khóa vừa cấp ---------- */
  function siteUrl() {  // mở qua đường hầm SSH thì địa chỉ là localhost, không gửi cho khách được
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? '[ĐIỀN ĐỊA CHỈ TRANG]' : location.origin;
  }
  function welcomeText(name, sk, pk) {
    return 'Chào ' + name + ',\n\nTài khoản dùng thử của bạn đã sẵn sàng.\n\n1. Mở ' + siteUrl() + '/dashboard và đăng nhập bằng khóa bí mật:\n' + sk +
      '\n\n2. Lấy mã nhúng ở mục Widget. Khóa công khai để gắn vào trang web:\n' + pk +
      '\n\nKhóa bí mật giống như mật khẩu: chỉ giữ cho mình và không gắn vào trang web.';
  }
  function issue(title, email, text) {
    $('issued-title').textContent = title;
    $('issued-to').textContent = email ? 'Gửi tới ' + email : 'Nội dung gửi khách';
    $('issued-text').value = text; $('issued').hidden = false;
    $('issued-hint').hidden = text.indexOf('[ĐIỀN') < 0;
    location.hash = '#dang-ky'; route(); $('issued').focus();
  }
  function hideIssued() { $('issued').hidden = true; $('issued-text').value = ''; }
  $('issued-close').addEventListener('click', hideIssued);
  $('issued-copy').addEventListener('click', function () {
    var t = $('issued-text'), ok = function () { banner('Đã sao chép nội dung.'); };
    var manual = function () { t.focus(); t.select(); banner('Trình duyệt chặn sao chép. Nhấn Ctrl+C để chép phần đã chọn.', true); };
    if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(ok, manual); else manual();
  });
  window.addEventListener('beforeunload', function (e) { if (!$('issued').hidden) e.preventDefault(); });

  /* ---------- khách hàng ---------- */
  function renderCustomers() {
    var box = $('customers'), q = $('find').value.trim().toLowerCase(); clear(box);
    var list = customers.filter(function (c) { return !q || (c.name + ' ' + (c.email || '')).toLowerCase().indexOf(q) >= 0; });
    // Khách đang chờ đổi gói lên đầu.
    list.sort(function (a, b) { return (b.requested_plan ? 1 : 0) - (a.requested_plan ? 1 : 0); });
    list.forEach(function (c) { box.appendChild(customerCard(c)); });
    if (!list.length) box.appendChild(empty(q ? 'Không có khách nào khớp với từ tìm kiếm.' : 'Chưa có khách hàng. Duyệt một đăng ký để tạo khách đầu tiên.'));
  }
  function customerCard(c) {
    var off = c.status === 'suspended';
    var card = el('section', { class: 'item', 'aria-label': c.name }, [
      el('div', { class: 'head' }, [
        el('div', {}, [el('b', { class: 'big', text: c.name }), el('div', { class: 'hint', text: c.requests_30d.toLocaleString('vi-VN') + ' lượt hỏi trong 30 ngày' +
          (c.last_request_at ? ', gần nhất ' + UI.fmt(c.last_request_at) : '') })]),
        el('div', { class: 'badges' }, [badge('', 'Gói ' + planName(c.plan)), off ? badge('late', 'Tạm ngừng') : null])])]);
    if (c.requested_plan) {
      card.appendChild(el('div', { class: 'acts' }, [badge('experimental', 'Yêu cầu chuyển sang gói ' + planName(c.requested_plan)),
        c.request_billed ? el('a', { href: '#hoa-don', text: 'Đã lập hóa đơn, chờ thanh toán' })
          : canEdit() ? button('Lập hóa đơn', '', function () { prefillInvoice(c.id, c.requested_plan); }, 'Lập hóa đơn cho ' + c.name) : null]));
    }
    var more = el('details', {}, [el('summary', { text: canEdit() ? 'Chi tiết và thay đổi' : 'Chi tiết' }),
      facts([['Liên hệ', c.contact_name], ['Email', c.email], ['Điện thoại', c.phone], ['Domain', c.origins.join(', ') || 'Chưa đăng ký'],
        ['Tạo lúc', UI.fmt(c.created_at)]])]);
    if (canEdit()) more.appendChild(customerActions(c, off));
    card.appendChild(more);
    return card;
  }
  function customerActions(c, off) {
    var url = '/customers/' + c.id;
    var pick = el('select', { 'aria-label': 'Gói của ' + c.name }, plans.map(function (p) { return el('option', { value: p.code, text: 'Gói ' + p.name }); }));
    pick.value = c.plan;
    return el('div', { class: 'acts' }, [pick,
      button('Đổi gói', 'secondary', function () {
        if (pick.value === c.plan) { banner('Khách đang dùng gói này.', true); return null; }
        if (!confirm('Chuyển ' + c.name + ' sang gói ' + planName(pick.value) + ' ngay, không qua hóa đơn?')) return null;
        return api('PUT', url + '/plan', { plan: pick.value }).then(function () { banner('Đã đổi gói của ' + c.name + '.'); return reload(); });
      }),
      button('Cấp khóa đăng nhập mới', 'secondary', function () {
        if (!confirm('Tạo thêm một khóa bí mật cho ' + c.name + '? Khóa cũ vẫn dùng được tới khi khách thu hồi.')) return null;
        return api('POST', url + '/login-key').then(function (k) {
          issue('Khóa mới cho ' + c.name, c.email, 'Khóa đăng nhập mới của bạn:\n' + k.sk + '\n\nĐăng nhập ở ' + siteUrl() +
            '/dashboard. Nếu khóa cũ bị lộ, hãy thu hồi khóa đó ở mục Khóa API.');
          return reload();
        });
      }),
      button(off ? 'Mở lại' : 'Tạm ngừng', off ? 'secondary' : 'danger', function () {
        if (!off && !confirm('Tạm ngừng ' + c.name + '? Widget, API và trang quản trị của khách dừng ngay. Dữ liệu được giữ lại.')) return null;
        return api('PUT', url + '/status', { status: off ? 'active' : 'suspended' }).then(function () {
          banner((off ? 'Đã mở lại ' : 'Đã tạm ngừng ') + c.name + '.'); return reload();
        });
      })]);
  }
  $('find').addEventListener('input', renderCustomers);

  /* ---------- hóa đơn ---------- */
  function fillInvoicePlans() {
    var s = $('inv-plan'); clear(s);
    plans.forEach(function (p) { if (p.price_vnd_month !== 0) s.appendChild(el('option', { value: p.code, text: p.name })); });
    suggestAmount();
  }
  function fillInvoiceCustomers() {
    var s = $('inv-customer'), keep = s.value; clear(s);
    s.appendChild(el('option', { value: '', text: 'Chọn khách hàng' }));
    customers.forEach(function (c) { s.appendChild(el('option', { value: c.id, text: c.name })); });
    s.value = customers.some(function (c) { return c.id === keep; }) ? keep : '';
  }
  function amount() { return parseInt($('inv-amount').value.replace(/\D/g, ''), 10) || 0; }
  function setAmount(n) { $('inv-amount').value = n ? n.toLocaleString('vi-VN') : ''; }
  function suggestAmount() {  // điền sẵn giá một tháng của gói và hạn 7 ngày, vẫn sửa được
    var p = plans.filter(function (x) { return x.code === $('inv-plan').value; })[0], d = new Date();
    setAmount(p && p.price_vnd_month);
    d.setDate(d.getDate() + 7);
    if (!$('inv-due').value) $('inv-due').value = UI.isoDay(d);
    $('inv-due').min = UI.isoDay(new Date());
  }
  function prefillInvoice(id, plan) {
    $('inv-customer').value = id; $('inv-plan').value = plan; suggestAmount();
    location.hash = '#hoa-don'; route(); $('inv-amount').focus();
  }
  $('inv-plan').addEventListener('change', suggestAmount);
  $('inv-amount').addEventListener('blur', function () { setAmount(amount()); });
  $('invoice-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!amount()) { banner('Nhập số tiền lớn hơn 0.', true); $('inv-amount').focus(); return; }
    var body = { customer_id: $('inv-customer').value, plan: $('inv-plan').value, amount_vnd: amount(), due_on: $('inv-due').value };
    busy(e.target.querySelector('button'), api('POST', '/invoices', body).then(function (r) {
      $('inv-customer').value = ''; banner('Đã lập hóa đơn ' + r.code + '. Khách thấy ở mục Gói và thanh toán.'); return reload();
    }));
  });
  function renderInvoices(list) {
    var box = $('invoices'); clear(box);
    list.forEach(function (v) {
      var open = v.status === 'unpaid';
      var state = { paid: ['verified', 'Đã thanh toán'], void: ['', 'Đã hủy'] }[v.status] || (v.overdue ? ['late', 'Quá hạn'] : ['experimental', 'Chờ thanh toán']);
      var acts = el('div', { class: 'acts' }, [
        button('Xác nhận đã nhận tiền', '', function () {
          if (!confirm('Đã nhận ' + vnd(v.amount_vnd) + ' từ ' + v.customer + ' với nội dung ' + v.code + '?\n\nGói ' + planName(v.plan) + ' được kích hoạt ngay và không hoàn tác được.')) return null;
          return api('POST', '/invoices/' + v.code + '/paid').then(function () { banner('Đã xác nhận. Gói ' + planName(v.plan) + ' của ' + v.customer + ' đã kích hoạt.'); return reload(); });
        }, 'Xác nhận đã nhận tiền ' + v.code),
        button('Hủy hóa đơn', 'danger', function () {
          if (!confirm('Hủy hóa đơn ' + v.code + ' của ' + v.customer + '?')) return null;
          return api('POST', '/invoices/' + v.code + '/void').then(function () { banner('Đã hủy hóa đơn ' + v.code + '.'); return reload(); });
        }, 'Hủy hóa đơn ' + v.code)]);
      box.appendChild(el('section', { class: 'item', 'aria-label': 'Hóa đơn ' + v.code }, [
        el('div', { class: 'head' }, [el('div', {}, [el('b', { class: 'big', text: vnd(v.amount_vnd) }),
          el('div', { text: v.customer }), el('div', { class: 'hint', text: 'Gói ' + planName(v.plan) + ', nội dung chuyển khoản ' + v.code })]),
          el('div', { class: 'badges' }, [badge(state[0], state[1])])]),
        el('p', { class: 'hint', text: v.status === 'paid' ? 'Nhận tiền ' + UI.fmt(v.paid_at) : 'Hạn thanh toán ' + UI.viDay(v.due_on) }),
        open && canEdit() ? acts : null]));
    });
    if (!list.length) box.appendChild(empty('Chưa có hóa đơn nào.'));
  }

  /* ---------- nhật ký ---------- */
  var ACTIONS = { login: 'đăng nhập', approve_signup: 'duyệt đăng ký', reject_signup: 'từ chối đăng ký', set_plan: 'đổi gói', suspend: 'tạm ngừng',
    activate: 'mở lại', new_login_key: 'cấp khóa đăng nhập mới cho', create_invoice: 'lập hóa đơn', mark_paid: 'xác nhận đã nhận tiền', void_invoice: 'hủy hóa đơn' };
  function renderLog(list) {
    var ul = $('log'); clear(ul);
    list.forEach(function (r) {
      var target = r.action === 'set_plan' ? r.target.replace(/[^ ]+$/, planName) : r.target;
      ul.appendChild(el('li', {}, [el('span', {}, [el('b', { text: r.username }), el('span', { text: ' ' + (ACTIONS[r.action] || r.action) + (target ? ' ' + target : '') })]),
        el('time', { datetime: r.created_at, text: UI.fmt(r.created_at) })]));
    });
  }

  /* ---------- tải dữ liệu ---------- */
  function loadOverview() { return api('GET', '/overview?days=' + encodeURIComponent($('days').value)).then(renderOverview); }
  function reload() {
    return Promise.all([loadOverview(),
      api('GET', '/signups').then(function (d) { renderSignups(d.signups); }),
      api('GET', '/customers').then(function (d) { customers = d.customers; renderCustomers(); fillInvoiceCustomers(); }),
      api('GET', '/invoices').then(function (d) { renderInvoices(d.invoices); }),
      api('GET', '/log').then(function (d) { renderLog(d.log); })]);
  }
  $('days').addEventListener('change', function () { guard(loadOverview()); });

  api('GET', '/me').then(start, function (e) {
    if (e.code === 'login_required') { show('login'); return; }
    $('blocked-text').textContent = e.message; show('blocked');
  });
})();
