/* Mục Văn bản luật của /admin: tải file, rà soát, duyệt, đưa vào sử dụng. Dùng window.AdminUI của app.js.
   Mọi nội dung hiển thị đặt bằng textContent (không chèn HTML): chữ trong file tải lên là dữ liệu không tin cậy. */
var AdminLaws = (function () {
  'use strict';
  var UI = DashUI, el = UI.el, clear = UI.clear, A = window.AdminUI;
  var $ = function (id) { return document.getElementById(id); };
  var store = null;       // danh sách văn bản và bản nháp
  var up = null;          // văn bản đang mở
  var selected = '';      // mục đang chọn trong hàng rà soát
  var editing = false;    // đang mở ô sửa tay: không vẽ lại phần chi tiết
  var dirty = false;      // thông tin văn bản đã sửa mà chưa lưu
  var timer = null;
  var KIND = { structure: 'Số Điều', missing: 'Thiếu nội dung', reference: 'Dẫn chiếu', junk: 'Ký tự lạ', file: 'Lưu ý khi đọc file',
    amendment: 'Văn bản sửa đổi', replaced: 'Luật bị thay thế', typo: 'Chính tả', number: 'Con số', other: 'Khác' };

  function day(iso) { return iso ? UI.viDay(iso) : ''; }
  function name(u) { return u.title || u.filename; }
  function item(t, d) { return el('div', {}, [el('dt', { text: t }), el('dd', { text: d })]); }

  /* ---------- danh sách ---------- */
  function load() { return A.api('GET', '/laws').then(function (d) { store = d; renderList(); }); }
  function renderList() {
    var drafts = $('law-drafts'), body = $('law-store'); clear(drafts); clear(body);
    A.navCount('van-ban', store.drafts.length);
    $('law-drafts-card').hidden = !store.drafts.length;
    store.drafts.forEach(function (u) {
      var state = { running: 'AI đang rà soát', partial: 'AI rà chưa hết', done: 'AI đã rà' }[u.review_status] || 'AI chưa rà';
      drafts.appendChild(el('li', {}, [el('span', {}, [el('b', { text: name(u) }),
        el('small', { class: 'hint', text: [u.doc_number, state, u.open_findings ? 'còn ' + u.open_findings + ' mục cần xem' : 'không còn mục nào'].filter(Boolean).join(', ') })]),
        A.button(A.canEdit() ? 'Duyệt tiếp' : 'Xem', 'secondary', function () { return open(u.id); }, 'Mở ' + name(u))]));
    });
    store.documents.forEach(function (d) {
      var acts = el('td', { class: 'num' });
      if (d.upload_id) acts.appendChild(A.button('Xem', 'link', function () { return open(d.upload_id); }, 'Xem ' + d.title));
      if (A.canEdit()) acts.appendChild(A.button('Đổi ngày hết hiệu lực', 'link', function () { askEnd(d); }, 'Đổi ngày hết hiệu lực của ' + d.title + ' từ ' + day(d.effective_from)));
      body.appendChild(el('tr', {}, [
        el('td', { class: 'name' }, [el('b', { text: d.title }), el('div', { class: 'hint', text: d.doc_number + ', ' + d.articles + ' Điều' + (d.source_quality === 'ocr_unverified' ? ', từ bản quét' : '') })]),
        el('td', { 'data-label': 'Lĩnh vực', text: d.fields.join(', ') }),
        el('td', { 'data-label': 'Áp dụng', text: 'từ ' + day(d.effective_from) + (d.effective_to ? ' đến trước ' + day(d.effective_to) : '') }), acts]));
    });
    $('law-empty').hidden = store.documents.length > 0; $('law-table').hidden = !store.documents.length;
  }
  function askEnd(d) {
    var f = $('law-end'); f.hidden = false; f.dataset.id = d.id;
    $('law-end-name').textContent = d.title + ' (' + d.doc_number + '), áp dụng từ ' + day(d.effective_from);
    $('law-end-date').value = d.effective_to || ''; $('law-end-date').focus();
  }
  function closeEnd() { $('law-end').hidden = true; }

  /* ---------- mở và làm mới một văn bản ---------- */
  function show(detail) { $('law-list').hidden = detail; $('law-detail').hidden = !detail; }
  function open(id) {
    return A.api('GET', '/laws/uploads/' + id).then(function (d) {
      selected = ''; editing = false; closeEnd(); show(true); fillForm(d); set(d); window.scrollTo(0, 0); $('law-title').focus();
    });
  }
  function close() { clearTimeout(timer); up = null; editing = false; dirty = false; show(false); return A.guard(load()); }
  function set(d) { up = d; render(); watch(); }
  function watch() {  // hỏi lại máy chủ trong lúc AI rà
    clearTimeout(timer);
    if (!up || up.review_status !== 'running') return;
    var id = up.id;
    timer = setTimeout(function () {
      A.api('GET', '/laws/uploads/' + id).then(function (d) {
        if (!up || up.id !== id) return;
        if (d.review_status !== 'running') A.banner(d.review_status === 'done' ? 'AI đã rà xong.' : 'AI rà chưa hết văn bản. Bạn có thể bấm rà lại.', d.review_status !== 'done');
        set(d);
      }, function (e) { if (up && up.id === id && e.code !== 'login_required') watch(); });
    }, 3000);
  }
  function locked() { return !A.canEdit() || up.status === 'published'; }
  function render() {
    var safe = up.findings.filter(function (f) { return f.level === 'safe'; }).length, must = count('must'), pub = up.status === 'published', n = up.findings.length;
    $('law-title').textContent = name(up);
    $('law-sub').textContent = up.articles.length + ' Điều, tải lên bởi ' + up.uploaded_by + ' ' + UI.fmt(up.created_at);
    $('law-file').setAttribute('href', '/v1/admin/laws/uploads/' + up.id + '/file');
    var state = $('law-state'); clear(state); state.appendChild(A.badge(pub ? 'verified' : 'experimental', pub ? 'Bot đang dùng' : 'Bản nháp, bot chưa dùng'));
    Array.prototype.forEach.call($('law-form').elements, function (n) { n.disabled = locked(); });
    $('law-save').hidden = locked();

    var run = up.review_status === 'running';
    $('law-ai-text').textContent = run ? 'AI đang rà soát, đã xong ' + up.review_done + '/' + up.review_total + ' phần. Bạn có thể rời trang này.'
      : { none: 'AI chưa rà soát văn bản này. Nội dung văn bản sẽ được gửi tới nhà cung cấp AI.', done: 'AI đã rà toàn bộ văn bản. AI có thể bỏ sót, nên hãy đối chiếu những chỗ quan trọng với bản gốc.',
        partial: 'AI mới rà được ' + up.review_done + '/' + up.review_total + ' phần. Bấm rà lại để đọc các phần còn thiếu.' }[up.review_status];
    var bar = $('law-progress'); bar.hidden = !run; bar.max = up.review_total || 1; bar.value = up.review_done;
    var ai = $('law-ai'); ai.hidden = locked() || run; ai.textContent = up.review_status === 'none' ? 'Nhờ AI rà soát' : 'Rà lại';

    renderQueue(safe);
    if (!editing) renderDetail();

    $('law-ready').textContent = pub ? 'Bot đang trả lời theo văn bản này. Muốn sửa thì gỡ xuống trước.'
      : run ? 'Đợi AI rà xong rồi mới đưa vào sử dụng được.'
      : must ? 'Còn ' + must + ' mục bắt buộc xử lý trước khi đưa vào sử dụng.'
      : n ? 'Còn ' + n + ' mục chưa xem. Bạn vẫn có thể đưa vào sử dụng nếu chắc chắn.' : 'Không còn mục nào cần xem.';
    var others = up.other_versions.length ? ' Kho đã có ' + up.other_versions.length + ' phiên bản khác cùng số hiệu; phiên bản trước sẽ tự kết thúc vào ngày bản này có hiệu lực.' : '';
    if (!pub) $('law-ready').textContent += others;
    $('law-publish').hidden = locked(); $('law-publish').disabled = run || must > 0;
    $('law-delete').hidden = locked(); $('law-unpublish').hidden = !A.canEdit() || !pub;
  }
  function count(level) { return up.findings.filter(function (f) { return f.level === level; }).length; }

  /* ---------- thông tin văn bản ---------- */
  function fillForm(d) {
    var type = $('law-type'), box = $('law-fields'); clear(type); clear(box); dirty = false;
    store.doc_types.forEach(function (t) { type.appendChild(el('option', { value: t.code, text: t.name })); });
    store.fields.forEach(function (f) {
      var c = el('input', { type: 'checkbox', id: 'law-field-' + f.code, value: f.code }); c.checked = d.fields.indexOf(f.code) >= 0;
      box.appendChild(el('div', { class: 'field' }, [c, el('label', { for: 'law-field-' + f.code, text: f.name })]));
    });
    $('law-number').value = d.doc_number; $('law-name').value = d.title; type.value = d.doc_type; $('law-from').value = d.effective_from || '';
    $('law-url').value = d.source_url; $('law-quality').value = d.source_quality;
  }
  function saveForm() {
    var fields = Array.prototype.filter.call($('law-fields').querySelectorAll('input'), function (c) { return c.checked; }).map(function (c) { return c.value; });
    return A.api('PUT', '/laws/uploads/' + up.id, { doc_number: $('law-number').value, title: $('law-name').value, doc_type: $('law-type').value,
      effective_from: $('law-from').value || null, fields: fields, source_url: $('law-url').value, source_quality: $('law-quality').value })
      .then(function (d) { dirty = false; set(d); });
  }

  /* ---------- hàng rà soát ---------- */
  function rows(safe) {
    var list = up.findings.filter(function (f) { return f.level !== 'safe'; }).map(function (f) {
      return { id: 'f' + f.id, f: f, must: f.level === 'must', title: (f.article ? 'Điều ' + f.article + '. ' : '') + (KIND[f.kind] || KIND.other), note: f.reason };
    });
    var at = list.filter(function (r) { return r.must; }).length;
    if (safe) list.splice(at, 0, { id: 'safe', title: safe + ' chỗ chỉ sửa dấu', note: 'Xem nhanh rồi nhận tất cả một lần' });
    return list;
  }
  function renderQueue(safe) {
    var ul = $('law-queue'), list = rows(safe); clear(ul);
    if (selected.charAt(0) !== 'a' && !list.some(function (r) { return r.id === selected; }) && !editing) selected = list.length ? list[0].id : '';
    list.forEach(function (r) {
      var b = el('button', { type: 'button' }, [el('i', { class: r.must ? 'must' : '' }, [UI.icon(r.must ? 'warn' : r.id === 'safe' ? 'check' : 'file')]),
        el('span', {}, [el('b', { text: r.title }), el('small', { class: r.must ? 'late' : '', text: r.must ? 'Bắt buộc. ' + r.note : r.note })])]);
      if (r.id === selected) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', function () { if (leaveEditor()) pick(r.id); });
      ul.appendChild(el('li', {}, [b]));
    });
    $('law-none').hidden = list.length > 0;
    var s = $('law-article'), keep = selected.charAt(0) === 'a' ? selected.slice(1) : ''; clear(s);
    s.appendChild(el('option', { value: '', text: 'Xem một Điều bất kỳ' }));
    up.articles.forEach(function (a, i) { s.appendChild(el('option', { value: String(i), text: a.text.split('\n')[0].slice(0, 90) })); });
    s.value = keep;
  }
  function leaveEditor() {
    if (editing && !confirm('Bỏ phần đang sửa mà chưa lưu?')) return false;
    editing = false; return true;
  }
  function pick(id) {
    selected = id; render();
    var box = $('law-panel'); if (window.matchMedia('(max-width:1000px)').matches) box.scrollIntoView(); box.focus({ preventScroll: true });
  }
  function positionOf(f) {  // hai Điều trùng số thì lấy Điều có câu được trích
    var found = -1;
    up.articles.forEach(function (a, i) { if (a.article === f.article && (found < 0 || (f.quote && up.articles[found].text.indexOf(f.quote) < 0))) found = i; });
    return found;
  }
  function after(text) { return function (d) { editing = false; A.banner(text); set(d); $('law-panel').focus({ preventScroll: true }); }; }

  /* ---------- chi tiết ---------- */
  function articleText(text, quote) {
    var box = el('div', { class: 'lawtext', tabindex: '0', role: 'region', 'aria-label': 'Nội dung Điều' }), at = quote ? text.indexOf(quote) : -1;
    if (at < 0) { box.textContent = text; return box; }
    box.appendChild(document.createTextNode(text.slice(0, at))); box.appendChild(el('span', { class: 'spot', text: quote })); box.appendChild(document.createTextNode(text.slice(at + quote.length)));
    return box;
  }
  function editor(i) {
    var a = up.articles[i], t = el('textarea', { id: 'law-edit', rows: '16', 'aria-describedby': 'law-edit-hint' }), box = $('law-panel'); t.value = a.text; editing = true; clear(box);
    [el('h2', { text: 'Sửa Điều ' + a.article }), el('label', { for: 'law-edit', text: 'Nội dung' }), t,
      el('p', { id: 'law-edit-hint', class: 'hint', text: 'Dòng đầu là “Điều ' + a.article + '. Tiêu đề”. Muốn tách thành hai Điều, xuống dòng rồi viết “Điều N. Tiêu đề”.' }),
      el('div', { class: 'acts' }, [
        A.button('Lưu nội dung', '', function () {
          if (!t.value.trim()) { A.banner('Nội dung đang trống. Muốn bỏ hẳn Điều này thì bấm Xóa Điều.', true); return null; }
          return A.api('PUT', '/laws/uploads/' + up.id + '/articles/' + i, { article: a.article, text: t.value }).then(after('Đã lưu Điều ' + a.article + '.'));
        }),
        A.button('Không sửa nữa', 'secondary', function () { editing = false; render(); }),
        A.button('Xóa Điều', 'danger', function () {
          if (!confirm('Xóa Điều ' + a.article + ' khỏi bản nháp?')) return null;
          return A.api('PUT', '/laws/uploads/' + up.id + '/articles/' + i, { article: a.article, text: '' }).then(function (d) { selected = ''; after('Đã xóa Điều ' + a.article + ' khỏi bản nháp.')(d); });
        }, 'Xóa Điều ' + a.article)])].forEach(function (n) { box.appendChild(n); });
    t.focus();
    if (selected.charAt(0) === 'f') {
      var f = up.findings.filter(function (x) { return 'f' + x.id === selected; })[0], at = f && f.quote ? a.text.indexOf(f.quote) : -1;
      if (at >= 0) t.setSelectionRange(at, at + f.quote.length);
    }
  }
  function renderDetail() {
    var box = $('law-panel'), edit = !locked(); clear(box);
    function add(n) { if (n) box.appendChild(n); }
    if (selected === 'safe') {
      var list = up.findings.filter(function (f) { return f.level === 'safe'; });
      add(el('h2', { text: 'Các chỗ chỉ sửa dấu' }));
      add(el('p', { class: 'hint', text: 'AI đề xuất, máy đã kiểm tra là chỉ khác dấu tiếng Việt. Chỗ nào không đúng thì bỏ qua trước khi nhận tất cả.' }));
      add(el('div', { class: 'scroll lawmarks', tabindex: '0', role: 'region', 'aria-label': 'Danh sách sửa dấu' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Điều', 'Đang là', 'Sửa thành', ''].map(function (t) { return t ? el('th', { text: t }) : el('th', {}, [el('span', { class: 'sr', text: 'Thao tác' })]); }))]),
        el('tbody', {}, list.map(function (f) {
          return el('tr', {}, [el('td', { text: f.article }), el('td', { text: f.quote }), el('td', {}, [el('b', { text: f.suggestion })]),
            el('td', { class: 'num' }, [edit ? dismissButton(f, 'link') : null])]);
        }))])]));
      if (edit) add(el('div', { class: 'acts' }, [A.button('Nhận cả ' + list.length + ' chỗ', '', function () {
        return A.api('POST', '/laws/uploads/' + up.id + '/accept-safe').then(function (d) { after('Đã sửa dấu ' + d.accepted + ' chỗ.' + (d.accepted < list.length ? ' Các chỗ còn lại cần sửa tay.' : ''))(d); });
      })]));
      return;
    }
    var f = up.findings.filter(function (x) { return 'f' + x.id === selected; })[0], i = selected.charAt(0) === 'a' ? Number(selected.slice(1)) : f && f.article ? positionOf(f) : -1;
    if (!f && i < 0) { add(el('p', { class: 'none', text: 'Không còn mục nào. Chọn một Điều ở trên nếu muốn đọc lại.' })); return; }
    if (f) {
      add(el('div', {}, [A.badge(f.level === 'must' ? 'late' : 'experimental', f.level === 'must' ? 'Bắt buộc xử lý' : 'Nên xem'), A.badge('', f.source === 'ai' ? 'AI đánh dấu' : 'Máy kiểm tra')]));
      add(el('h2', { text: (f.article ? 'Điều ' + f.article + '. ' : '') + (KIND[f.kind] || KIND.other) }));
      add(el('p', { text: f.reason }));
      if (f.suggestion) add(el('dl', { class: 'facts' }, [item('Đang là', f.quote), item('Đề xuất', f.suggestion)]));
      if (f.suggestion && !f.can_accept) add(el('p', { class: 'hint', text: 'Đề xuất này đổi con số, nên bạn cần đối chiếu bản gốc và sửa tay.' }));
    }
    if (i >= 0 && up.articles[i]) {
      if (!f) add(el('h2', { text: 'Điều ' + up.articles[i].article }));
      if (up.articles[i].path.length) add(el('p', { class: 'hint', text: up.articles[i].path.join(', ') }));
      add(articleText(up.articles[i].text, f ? f.quote : ''));
    }
    var near = f && f.kind === 'structure' ? nearby(f.reason) : [];
    if (near.length && edit) add(el('p', { class: 'hint', text: 'Điều bị thiếu thường nằm lẫn trong Điều ngay trước. Mở Điều đó, bấm Sửa tay rồi tách ra, hoặc chép phần thiếu từ bản gốc.' }));
    if (edit) add(el('div', { class: 'acts' }, [
      f && f.can_accept ? A.button('Nhận đề xuất', '', function () { return A.api('POST', '/laws/findings/' + f.id + '/accept').then(after('Đã sửa theo đề xuất.')); }) : null,
      near[0] !== undefined ? openButton(near[0]) : null, near[1] !== undefined ? openButton(near[1]) : null,
      i >= 0 ? A.button('Sửa tay', f && f.can_accept ? 'secondary' : '', function () { editor(i); }) : null,
      f ? dismissButton(f, 'secondary') : null]));
    var spot = box.querySelector('.spot'), text = box.querySelector('.lawtext');
    if (spot) text.scrollTop = Math.max(0, spot.offsetTop - text.offsetTop - 60);
  }
  function nearby(reason) {  // vị trí các Điều được nhắc trong cảnh báo và có trong văn bản
    var out = [];
    (reason.match(/Điều \d+[a-zđ]?/g) || []).forEach(function (m) {
      up.articles.forEach(function (a, i) { if ('Điều ' + a.article === m && out.indexOf(i) < 0) out.push(i); });
    });
    return out;
  }
  function openButton(i) { return A.button('Mở Điều ' + up.articles[i].article, 'secondary', function () { pick('a' + i); }); }
  function dismissButton(f, cls) {
    return A.button('Bỏ qua', cls, function () {
      if (f.level === 'must' && !confirm('Mục này thuộc loại bắt buộc: ' + f.reason + '\n\nBạn đã đối chiếu bản gốc và chắc chắn không phải lỗi?')) return null;
      return A.api('POST', '/laws/findings/' + f.id + '/dismiss').then(after('Đã bỏ qua mục này.'));
    }, 'Bỏ qua ' + (f.quote || f.reason));
  }

  /* ---------- nút bấm cố định ---------- */
  function init() {
    $('law-pick').addEventListener('change', function (e) {
      var input = e.target, file = input.files[0]; input.value = '';
      if (!file) return;
      if (file.size > 20 * 1024 * 1024) { A.banner('File lớn hơn 20 MB.', true); return; }
      A.banner('Đang đọc ' + file.name + '…'); input.disabled = true;
      var done = function () { input.disabled = false; };
      A.guard(A.api('POST', '/laws/uploads?filename=' + encodeURIComponent(file.name), file).then(function (d) { return open(d.id); }).then(function () { A.banner('Đã đọc xong. Kiểm tra thông tin rồi rà soát.'); })).then(done, done);
    });
    $('law-back').addEventListener('click', function () {
      if (!leaveEditor() || (dirty && !confirm('Bỏ thông tin văn bản chưa lưu?'))) return;
      close();
    });
    $('law-form').addEventListener('input', function () { dirty = true; });
    $('law-form').addEventListener('submit', function (e) { e.preventDefault(); A.busy($('law-save'), saveForm().then(function () { A.banner('Đã lưu thông tin văn bản.'); })); });
    $('law-article').addEventListener('change', function (e) {
      if (!leaveEditor()) { e.target.value = selected.charAt(0) === 'a' ? selected.slice(1) : ''; return; }
      pick(e.target.value ? 'a' + e.target.value : '');
    });
    $('law-ai').addEventListener('click', function () {
      if (!leaveEditor()) return;
      A.busy($('law-ai'), A.api('POST', '/laws/uploads/' + up.id + '/review').then(function () { return A.api('GET', '/laws/uploads/' + up.id); }).then(set));
    });
    $('law-publish').addEventListener('click', function () {
      if (!leaveEditor()) return;
      var id = up.id;
      A.busy($('law-publish'), (dirty ? saveForm() : Promise.resolve()).then(function () {
        var n = up.findings.length;
        if (count('must')) throw new Error('Còn mục bắt buộc phải xử lý.');
        if (!confirm('Đưa ' + name(up) + ' vào sử dụng?\n\n' + (n ? 'Còn ' + n + ' mục chưa xem. ' : '') + 'Bot sẽ dùng văn bản này cho mọi khách có lĩnh vực tương ứng' + (up.effective_from ? ', với câu hỏi áp dụng từ ' + day(up.effective_from) : '') + '.')) return null;
        return A.api('POST', '/laws/uploads/' + id + '/publish', { accept_open: n > 0 }).then(function () { A.banner('Đã đưa vào sử dụng.'); return close(); });
      }));
    });
    $('law-unpublish').addEventListener('click', function () {
      if (!confirm('Gỡ ' + name(up) + ' xuống?\n\nBot thôi dùng văn bản này ngay. Bản nháp vẫn được giữ.')) return;
      var id = up.id;
      A.busy($('law-unpublish'), A.api('POST', '/laws/uploads/' + id + '/unpublish').then(function () { A.banner('Đã gỡ xuống. Bản nháp vẫn còn.'); return open(id); }));
    });
    $('law-delete').addEventListener('click', function () {
      if (!confirm('Xóa bản nháp ' + name(up) + '?\n\nFile gốc và các chỗ đã sửa sẽ mất, không khôi phục được.')) return;
      A.busy($('law-delete'), A.api('DELETE', '/laws/uploads/' + up.id).then(function () { A.banner('Đã xóa bản nháp.'); return close(); }));
    });
    $('law-end').addEventListener('submit', function (e) {
      e.preventDefault();
      A.busy($('law-end-save'), A.api('PUT', '/laws/documents/' + e.target.dataset.id + '/end', { effective_to: $('law-end-date').value || null }).then(function () { closeEnd(); A.banner('Đã đổi ngày hết hiệu lực.'); return load(); }));
    });
    $('law-end-cancel').addEventListener('click', closeEnd);
    window.addEventListener('beforeunload', function (e) { if (editing || dirty) { e.preventDefault(); e.returnValue = ''; } });
  }
  init();
  return { load: load };
})();
