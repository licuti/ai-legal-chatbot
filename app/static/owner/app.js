/* Trang quản trị của chủ hệ thống. Phiên nằm trong cookie HttpOnly nên script không giữ mật khẩu hay token.
   Mọi nội dung hiển thị đặt bằng textContent (không chèn HTML) để tránh XSS. */
(function () {
  'use strict';
  var UI = DashUI, el = UI.el, clear = UI.clear, vnd = UI.vnd;
  var $ = function (id) { return document.getElementById(id); };
  var user = null, plans = [], customers = [], signups = [], invoices = [], planNames = {}, selected = '', filter = '';

  var bannerTimer = null;
  function banner(text, isError) {
    var b = $('banner');
    b.textContent = text; b.className = 'banner' + (isError ? ' error' : ''); b.hidden = !text;
    clearTimeout(bannerTimer);
    if (text) bannerTimer = setTimeout(function () { b.hidden = true; }, isError ? 8000 : 4000);
  }

  function api(method, path, body) {
    var opts = { method: method, headers: { 'X-Admin': '1' }, cache: 'no-store', credentials: 'same-origin' };
    if (body instanceof Blob) opts.body = body;
    else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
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
  function showLogin() { user = null; customers = []; signups = []; invoices = []; selected = ''; hideIssued(); AdminAI.close(); $('password').value = ''; show('login'); }
  function start(me) {
    user = me; plans = me.plans; planNames = {};
    plans.forEach(function (p) { planNames[p.code] = p.name; });
    $('who-name').textContent = me.username; $('who-role').textContent = me.role === 'viewer' ? 'Chỉ xem' : 'Toàn quyền';
    $('today').textContent = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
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
  var VIEWS = ['viec', 'dang-ky', 'khach-hang', 'hoa-don', 'van-ban', 'ai', 'thong-ke', 'nhat-ky'];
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

  /* ---------- việc cần làm ---------- */
  function navCount(view, n) {
    var a = $('nav').querySelector('[href="#' + view + '"]'), old = a.querySelector('.count');
    if (old) a.removeChild(old);
    if (n) a.appendChild(el('span', { class: 'count', text: String(n) }));
  }
  // Mỗi việc: khóa để nhớ việc đang chọn, nhóm lọc, biểu tượng, chữ trong danh sách và hàm dựng phần chi tiết.
  function tasks() {
    var list = [];
    invoices.forEach(function (v) {
      if (v.status === 'unpaid') list.push({ id: 'hd:' + v.code, kind: 'tien', icon: 'card', name: v.customer, at: v.created_at,
        note: (v.overdue ? 'Hóa đơn quá hạn. ' : 'Chờ xác nhận tiền. ') + vnd(v.amount_vnd) + ', mã ' + v.code, late: v.overdue, show: function () { return invoiceDetail(v); } });
    });
    signups.forEach(function (s) {
      if (s.status === 'pending') list.push({ id: 'dk:' + s.id, kind: 'dang-ky', icon: 'users', name: s.org_name, at: s.created_at,
        note: 'Đăng ký mới. ' + (s.website || s.email), show: function () { return signupDetail(s); } });
    });
    customers.forEach(function (c) {
      if (c.requested_plan && !c.request_billed) list.push({ id: 'dg:' + c.id, kind: 'tien', icon: 'file', name: c.name, at: null,
        note: 'Yêu cầu đổi gói. ' + planName(c.plan) + ' lên ' + planName(c.requested_plan), show: function () { return planDetail(c); } });
    });
    return list.sort(function (a, b) { return (b.late ? 1 : 0) - (a.late ? 1 : 0); });
  }
  function renderQueue() {
    var all = tasks(), list = all.filter(function (t) { return !filter || t.kind === filter; }), ul = $('queue'), box = $('detail'); clear(ul); clear(box);
    navCount('viec', all.length);
    var now = list.filter(function (t) { return t.id === selected; })[0] || list[0];
    selected = now ? now.id : '';
    list.forEach(function (t) {
      var b = el('button', { type: 'button', 'data-id': t.id }, [el('i', { class: t.kind }, [UI.icon(t.icon)]),
        el('span', {}, [el('b', { text: t.name }), el('small', { class: t.late ? 'late' : '', text: t.note })]),
        t.at ? el('time', { datetime: t.at, text: new Date(t.at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) }) : null]);
      if (t === now) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', function () {
        selected = t.id; renderQueue();
        if (window.matchMedia('(max-width:1000px)').matches) $('detail').scrollIntoView(); else ul.querySelector('[aria-current]').focus();
      });
      ul.appendChild(el('li', {}, [b]));
    });
    if (now) now.show().forEach(function (n) { if (n) box.appendChild(n); });
    else box.appendChild(el('p', { class: 'none', text: all.length ? 'Không có việc nào thuộc nhóm này.' : 'Không có việc nào đang chờ.' }));
  }
  $('queue-filter').addEventListener('click', function (e) {
    var k = e.target.getAttribute('data-kind'); if (k === null) return;
    filter = k; Array.prototype.forEach.call(this.children, function (b) { b.setAttribute('aria-pressed', String(b === e.target)); });
    renderQueue();
  });
  function openTask(id) { selected = id; filter = ''; $('queue-filter').children[0].click(); location.hash = '#viec'; route(); $('detail').focus(); }
  function title(kind, tag, name, when) { return el('div', {}, [badge(kind, tag), el('h2', { text: name }), when ? el('p', { class: 'hint', text: when }) : null]); }
  function invoiceDetail(v) {
    var tick = el('input', { type: 'checkbox', id: 'seen' });
    var pay = button('Xác nhận đã nhận tiền', '', function () {
      return api('POST', '/invoices/' + v.code + '/paid').then(function () { banner('Đã xác nhận. Gói ' + planName(v.plan) + ' của ' + v.customer + ' đã kích hoạt.'); return reload(); });
    }, 'Xác nhận đã nhận tiền ' + v.code);
    pay.disabled = true; tick.addEventListener('change', function () { pay.disabled = !tick.checked; });
    return [title(v.overdue ? 'late' : 'experimental', v.overdue ? 'Hóa đơn quá hạn' : 'Hóa đơn chưa thanh toán', v.customer, 'Lập lúc ' + UI.fmt(v.created_at)),
      el('dl', { class: 'pay' }, [el('div', {}, [el('dt', { text: 'Số tiền' }), el('dd', { text: vnd(v.amount_vnd) })]), el('div', {}, [el('dt', { text: 'Nội dung chuyển khoản' }), el('dd', { text: v.code })])]),
      facts([['Gói sẽ kích hoạt', planName(v.plan)], ['Hạn thanh toán', UI.viDay(v.due_on)]]),
      canEdit() ? el('label', { class: 'tick' }, [tick, el('span', { text: 'Tôi đã thấy khoản tiền này trong tài khoản ngân hàng, đúng số tiền và nội dung. Xác nhận rồi thì không hoàn tác được.' })]) : null,
      canEdit() ? el('div', { class: 'acts' }, [pay, button('Hủy hóa đơn', 'danger', function () {
        if (!confirm('Hủy hóa đơn ' + v.code + ' của ' + v.customer + '?')) return null;
        return api('POST', '/invoices/' + v.code + '/void').then(function () { banner('Đã hủy hóa đơn ' + v.code + '.'); return reload(); });
      }, 'Hủy hóa đơn ' + v.code)]) : null];
  }
  function signupDetail(s) {
    return [title('', 'Đăng ký dùng thử', s.org_name, 'Gửi lúc ' + UI.fmt(s.created_at)),
      facts([['Người liên hệ', s.contact_name], ['Email', s.email], ['Điện thoại', s.phone], ['Trang web', s.website || 'Chưa khai'], ['Lĩnh vực', s.fields.join(', ')], ['Mục đích', s.note]]),
      canEdit() ? el('div', { class: 'acts' }, [
        button('Duyệt và tạo khóa', '', function () {
          return api('POST', '/signups/' + s.id + '/approve').then(function (k) {
            issue('Đã duyệt ' + s.org_name, k.email, welcomeText(s.contact_name, k.sk, k.pk)); return reload();
          });
        }, 'Duyệt ' + s.org_name),
        button('Từ chối', 'danger', function () {
          if (!confirm('Từ chối đăng ký của ' + s.org_name + '? Hệ thống không tự báo cho người đăng ký.')) return null;
          return api('POST', '/signups/' + s.id + '/reject').then(function () { banner('Đã từ chối ' + s.org_name + '.'); return reload(); });
        }, 'Từ chối ' + s.org_name)]) : null];
  }
  function planDetail(c) {
    var p = plans.filter(function (x) { return x.code === c.requested_plan; })[0];
    return [title('experimental', 'Yêu cầu đổi gói', c.name, ''),
      facts([['Gói hiện tại', planName(c.plan)], ['Gói muốn đổi', planName(c.requested_plan) + (p && p.price_vnd_month ? ', ' + vnd(p.price_vnd_month) + ' mỗi tháng' : '')], ['Email', c.email], ['Lượt hỏi 30 ngày', c.requests_30d.toLocaleString('vi-VN')]]),
      canEdit() ? el('div', { class: 'acts' }, [button('Lập hóa đơn', '', function () { prefillInvoice(c.id, c.requested_plan); }, 'Lập hóa đơn cho ' + c.name)]) : null];
  }
  function renderKpis() {
    var active = customers.filter(function (c) { return c.status !== 'suspended'; }), asked = 0, answered = 0, owed = 0, unpaid = 0, daily = [];
    customers.forEach(function (c) { asked += c.requests_30d; answered += c.answered_30d; c.daily.forEach(function (n, i) { daily[i] = (daily[i] || 0) + n; }); });
    invoices.forEach(function (v) { if (v.status === 'unpaid') { owed += v.amount_vnd; unpaid += 1; } });
    var box = $('kpis'); clear(box);
    box.appendChild(UI.tile('Khách đang mở', String(active.length), customers.length - active.length ? (customers.length - active.length) + ' khách tạm ngừng' : 'Không có khách tạm ngừng'));
    box.appendChild(UI.tile('Lượt hỏi 30 ngày', asked.toLocaleString('vi-VN'), 'Của mọi khách', daily));
    box.appendChild(UI.tile('Có căn cứ', UI.percent(answered, asked), answered.toLocaleString('vi-VN') + ' lượt trong 30 ngày'));
    box.appendChild(UI.tile('Chờ thanh toán', vnd(owed), unpaid + ' hóa đơn'));
  }

  /* ---------- thống kê ---------- */
  function renderStats(d, rows) {
    var days = Number($('days').value), p = UI.periods(rows, days);
    $('range').textContent = 'Từ ' + UI.viDay(p.from) + ' đến ' + UI.viDay(UI.isoDay(new Date()));
    UI.usageTiles($('tiles'), p);
    $('usage-empty').hidden = !!p.now.total; $('usage-data').hidden = !p.now.total;
    if (p.now.total) { UI.legend($('legend'), p); UI.renderChart($('chart'), $('chart-tip'), days, p.now.byDay); }
    var tb = $('top').tBodies[0]; clear(tb);
    d.top.forEach(function (r) {
      tb.appendChild(el('tr', {}, [el('td', {}, [el('b', { text: r.name })]), el('td', { class: 'num', text: r.n.toLocaleString('vi-VN') }),
        el('td', { class: 'num', text: UI.percent(r.answered, r.n) }),
        el('td', { class: 'num', text: (r.avg_ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' giây' })]));
    });
  }

  /* ---------- đăng ký ---------- */
  function facts(rows) {
    var dl = el('dl', { class: 'facts' });
    rows.forEach(function (r) { if (r[1]) dl.appendChild(el('div', {}, [el('dt', { text: r[0] }), el('dd', { text: r[1] })])); });
    return dl;
  }
  function renderSignups() {
    var done = $('signups-done'), waiting = 0; clear(done);
    signups.forEach(function (s) {
      if (s.status === 'pending') { waiting += 1; return; }
      done.appendChild(el('li', {}, [el('span', { text: s.org_name + ', ' + s.email }),
        badge(s.status === 'approved' ? 'verified' : '', s.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối')]));
    });
    navCount('dang-ky', waiting);
    $('signups-waiting').hidden = !waiting; $('signups-waiting').firstChild.textContent = waiting + ' đăng ký đang chờ duyệt.';
    if (!done.children.length) done.appendChild(el('li', { class: 'hint', text: 'Chưa xử lý đăng ký nào.' }));
  }

  /* ---------- khóa vừa cấp ---------- */
  function siteUrl() {  // mở qua đường hầm SSH thì địa chỉ là localhost, không gửi cho khách được
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? '[ĐIỀN ĐỊA CHỈ TRANG]' : location.origin;
  }
  function welcomeText(name, sk, pk) {
    return 'Chào ' + name + ',\n\nTài khoản dùng thử của bạn đã sẵn sàng.\n\n1. Mở ' + siteUrl() + '/dashboard và đăng nhập bằng khóa bí mật:\n' + sk +
      '\n\n2. Lấy mã nhúng ở mục Khung chat. Khóa công khai để gắn vào trang web:\n' + pk +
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
  var opened = {};  // giữ khách đang mở chi tiết khi tải lại
  function renderCustomers() {
    var table = $('customers'), q = $('find').value.trim().toLowerCase();
    while (table.tBodies.length) table.removeChild(table.tBodies[0]);
    var list = customers.filter(function (c) { return !q || (c.name + ' ' + (c.email || '')).toLowerCase().indexOf(q) >= 0; });
    list.sort(function (a, b) { return (b.requested_plan ? 1 : 0) - (a.requested_plan ? 1 : 0); });  // khách chờ đổi gói lên đầu
    list.forEach(function (c) { table.appendChild(customerRow(c)); });
    $('customer-count').textContent = customers.length + ' khách';
    table.hidden = !list.length; $('customers-empty').hidden = !!list.length;
    $('customers-empty').firstChild.textContent = q ? 'Không có khách nào khớp với từ tìm kiếm.' : 'Chưa có khách hàng. Duyệt một đăng ký để tạo khách đầu tiên.';
  }
  function customerState(c) {
    if (c.status === 'suspended') return badge('late', 'Tạm ngừng');
    if (c.requested_plan) return badge('experimental', c.request_billed ? 'Chờ thanh toán' : 'Muốn đổi gói');
    return c.requests_30d ? badge('verified', 'Đang dùng') : badge('', c.last_request_at ? 'Không dùng 30 ngày' : 'Chưa dùng');
  }
  function cell(label, cls, body) { return el('td', { class: cls, 'data-label': label }, [typeof body === 'string' ? el('span', { text: body }) : body]); }
  function customerRow(c) {
    var off = c.status === 'suspended', body = el('tbody', { class: 'item' }), id = 'kh-' + c.id;
    var more = el('button', { type: 'button', class: 'more', 'aria-expanded': String(!!opened[c.id]), 'aria-controls': id, 'aria-label': 'Chi tiết ' + c.name }, [UI.icon('down')]);
    var extra = el('tr', { id: id, class: 'extra' }, [el('td', { colspan: '7' }, [
      facts([['Liên hệ', c.contact_name], ['Email', c.email], ['Điện thoại', c.phone], ['Trang web', c.origins.join(', ') || 'Chưa khai'],
        ['Hỏi gần nhất', c.last_request_at ? UI.fmt(c.last_request_at) : 'Chưa có'], ['Tạo lúc', UI.fmt(c.created_at)]]),
      keyList(c), canEdit() ? customerActions(c, off) : null])]);
    extra.hidden = !opened[c.id];
    more.addEventListener('click', function () { opened[c.id] = !opened[c.id]; extra.hidden = !opened[c.id]; more.setAttribute('aria-expanded', String(!!opened[c.id])); });
    body.appendChild(el('tr', {}, [cell('', 'name', el('b', { text: c.name })), cell('Gói', '', planName(c.plan)), cell('Lượt hỏi 30 ngày', 'num', c.requests_30d.toLocaleString('vi-VN')),
      cell('', 'trend', UI.spark(c.daily)), cell('Có căn cứ', 'num', c.requests_30d ? UI.percent(c.answered_30d, c.requests_30d) : 'Chưa có'), cell('', 'state', customerState(c)), cell('', 'open', more)]));
    body.appendChild(extra);
    return body;
  }
  function keyList(c) {  // máy chủ chỉ lưu bản băm nên chỉ hiện được phần đầu của khóa
    var live = c.keys.filter(function (k) { return !k.revoked_at; }).length;
    return el('div', { class: 'custkeys' }, [el('h3', { text: 'Khóa (' + live + ' đang dùng được)' }),
      el('p', { class: 'hint', text: 'Chỉ hiện phần đầu để nhận ra khóa. Khóa đầy đủ chỉ hiện một lần lúc tạo; khách làm mất thì cấp khóa mới.' }),
      el('ul', { class: 'plain' }, c.keys.map(function (k) {
        var secret = k.kind === 'sk', what = secret ? 'Khóa bí mật, để đăng nhập và gọi API' : 'Khóa công khai, để gắn khung chat';
        return el('li', {}, [el('div', {}, [el('code', { text: k.prefix + '…' }), badge(k.revoked_at ? '' : 'verified', k.revoked_at ? 'Đã thu hồi' : 'Đang dùng được'),
          el('div', { class: 'hint', text: what + (k.label ? ' (' + k.label + ')' : '') + '. Tạo ' + UI.fmt(k.created_at) + (k.revoked_at ? ', thu hồi ' + UI.fmt(k.revoked_at) : k.last_used_at ? ', dùng gần nhất ' + UI.fmt(k.last_used_at) : ', chưa dùng') + '.' })]),
          canEdit() && !k.revoked_at ? button('Thu hồi', 'danger', function () { return revokeKey(c, k, secret); }, 'Thu hồi khóa ' + k.prefix + ' của ' + c.name) : null]);
      }))]);
  }
  function revokeKey(c, k, secret) {
    var last = c.keys.filter(function (x) { return x.kind === k.kind && !x.revoked_at; }).length === 1;
    if (!confirm('Thu hồi khóa ' + k.prefix + '… của ' + c.name + '?\n\n' + (secret ? 'Phần mềm đang dùng khóa này sẽ ngừng gọi được API ngay.' : 'Khung chat đang dùng khóa này sẽ ngừng chạy ngay.') +
      (last ? (secret ? ' Đây là khóa bí mật cuối cùng, khách sẽ không đăng nhập được cho tới khi bạn cấp khóa mới.' : ' Đây là khóa công khai cuối cùng, khách phải tạo khóa mới rồi thay mã nhúng.') : '') + ' Không hoàn tác được.')) return null;
    return api('POST', '/customers/' + c.id + '/keys/' + k.id + '/revoke').then(function () { banner('Đã thu hồi khóa ' + k.prefix + '….'); return reload(); });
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
        if (!confirm('Tạo thêm một khóa bí mật cho ' + c.name + '? Khóa cũ vẫn dùng được tới khi bị thu hồi.')) return null;
        return api('POST', url + '/login-key').then(function (k) {
          issue('Khóa mới cho ' + c.name, c.email, 'Khóa đăng nhập mới của bạn:\n' + k.sk + '\n\nĐăng nhập ở ' + siteUrl() +
            '/dashboard. Nếu khóa cũ bị lộ, hãy thu hồi khóa đó ở mục Khóa và API.');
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
    showDue();
    $('inv-due').min = UI.isoDay(new Date());
  }
  // Ô ngày hiện theo ngôn ngữ trình duyệt, nên ghi thêm ngày kiểu Việt Nam bên dưới.
  function showDue() { $('inv-due-vi').textContent = $('inv-due').value ? 'Tức là ngày ' + UI.viDay($('inv-due').value) : ''; }
  $('inv-due').addEventListener('input', showDue);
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
      $('inv-customer').value = ''; banner('Đã lập hóa đơn ' + r.code + '. Khách thấy ở mục Gói và hóa đơn.'); return reload();
    }));
  });
  function renderInvoices() {
    var box = $('invoices'); clear(box);
    invoices.forEach(function (v) {
      var open = v.status === 'unpaid';
      var state = { paid: ['verified', 'Đã thanh toán'], void: ['', 'Đã hủy'] }[v.status] || (v.overdue ? ['late', 'Quá hạn'] : ['experimental', 'Chờ thanh toán']);
      var acts = el('div', { class: 'acts' }, [button('Đối chiếu tiền', 'secondary', function () { openTask('hd:' + v.code); }, 'Đối chiếu tiền cho hóa đơn ' + v.code)]);
      box.appendChild(el('section', { class: 'item', 'aria-label': 'Hóa đơn ' + v.code }, [
        el('div', { class: 'head' }, [el('div', {}, [el('b', { class: 'big', text: vnd(v.amount_vnd) }),
          el('div', { text: v.customer }), el('div', { class: 'hint', text: 'Gói ' + planName(v.plan) + ', nội dung chuyển khoản ' + v.code })]),
          el('div', { class: 'badges' }, [badge(state[0], state[1])])]),
        el('p', { class: 'hint', text: v.status === 'paid' ? 'Nhận tiền ' + UI.fmt(v.paid_at) : 'Hạn thanh toán ' + UI.viDay(v.due_on) }),
        open && canEdit() ? acts : null]));
    });
    if (!invoices.length) box.appendChild(empty('Chưa có hóa đơn nào.'));
  }

  /* ---------- nhật ký ---------- */
  var ACTIONS = { login: 'đăng nhập', approve_signup: 'duyệt đăng ký', reject_signup: 'từ chối đăng ký', set_plan: 'đổi gói', suspend: 'tạm ngừng',
    activate: 'mở lại', new_login_key: 'cấp khóa đăng nhập mới cho', revoke_key: 'thu hồi khóa', create_invoice: 'lập hóa đơn', mark_paid: 'xác nhận đã nhận tiền', void_invoice: 'hủy hóa đơn',
    upload_law: 'tải lên văn bản', edit_law: 'sửa thông tin văn bản', edit_law_article: 'sửa nội dung', review_law: 'nhờ AI rà soát', fix_law_marks: 'nhận sửa dấu',
    accept_law_fix: 'nhận đề xuất sửa trong', dismiss_law_finding: 'bỏ qua mục rà soát ở', publish_law: 'đưa vào sử dụng', unpublish_law: 'gỡ xuống', delete_law_draft: 'xóa bản nháp',
    end_law: 'đổi ngày hết hiệu lực của', save_ai: 'lưu cấu hình AI', check_ai: 'chạy câu hỏi mẫu với', apply_ai: 'cho bot dùng', undo_ai: 'quay lại dùng',
    backup_ai: 'đặt làm AI dự phòng', no_backup_ai: 'bỏ AI dự phòng', limit_ai: 'đặt giới hạn chi phí AI', delete_ai: 'xóa cấu hình AI' };
  function renderLog(list) {
    var ul = $('log'); clear(ul);
    list.forEach(function (r) {
      var target = r.action === 'set_plan' ? r.target.replace(/[^ ]+$/, planName) : r.target;
      ul.appendChild(el('li', {}, [el('span', {}, [el('b', { text: r.username }), el('span', { text: ' ' + (ACTIONS[r.action] || r.action) + (target ? ' ' + target : '') })]),
        el('time', { datetime: r.created_at, text: UI.fmt(r.created_at) })]));
    });
  }

  /* ---------- tải dữ liệu ---------- */
  function loadStats() {  // hai kỳ liền nhau để so với kỳ trước; bảng xếp hạng chỉ tính kỳ này
    var days = Number($('days').value);
    return Promise.all([api('GET', '/overview?days=' + days), api('GET', '/overview?days=' + days * 2)]).then(function (d) { renderStats(d[0], d[1].rows); });
  }
  function reload() {
    return Promise.all([loadStats(), AdminLaws.load(), AdminAI.load(),
      api('GET', '/log').then(function (d) { renderLog(d.log); }),
      Promise.all([api('GET', '/signups'), api('GET', '/customers'), api('GET', '/invoices')]).then(function (d) {
        signups = d[0].signups; customers = d[1].customers; invoices = d[2].invoices;
        renderQueue(); renderKpis(); renderSignups(); renderCustomers(); fillInvoiceCustomers(); renderInvoices();
        navCount('hoa-don', invoices.filter(function (v) { return v.overdue && v.status === 'unpaid'; }).length);
      })]);
  }
  $('days').addEventListener('change', function () { guard(loadStats()); });

  // Mục Văn bản luật nằm ở laws.js, mục Nhà cung cấp AI nằm ở ai.js, nạp ngay sau file này.
  window.AdminUI = { api: api, guard: guard, busy: busy, button: button, banner: banner, badge: badge, empty: empty, canEdit: canEdit, navCount: navCount };

  api('GET', '/me').then(start, function (e) {
    if (e.code === 'login_required') { show('login'); return; }
    $('blocked-text').textContent = e.message; show('blocked');
  });
})();
