/* Hàm dùng chung của trang quản trị khách (/dashboard) và trang của chủ hệ thống (/admin). */
var DashUI = (function () {
  'use strict';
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
  var SVG = 'http://www.w3.org/2000/svg';
  function icon(name) {
    var s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use');
    s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/brand/icons.svg#' + name);
    s.appendChild(u); return s;
  }
  function spark(values) {
    var s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'polyline'), max = Math.max.apply(null, values.concat(1));
    s.setAttribute('class', 'spark'); s.setAttribute('viewBox', '0 0 100 32'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('points', values.map(function (v, i) { return (i / Math.max(1, values.length - 1) * 96 + 2).toFixed(1) + ',' + (29 - v / max * 26).toFixed(1); }).join(' '));
    p.setAttribute('vector-effect', 'non-scaling-stroke'); s.appendChild(p); return s;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  function fmt(ts) { return ts ? new Date(ts).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : 'Chưa dùng'; }

  // Màu gắn cố định với từng nhóm kết quả (biến --s-* trong app.css), không đổi theo thứ hạng.
  var GROUPS = [
    { id: 'answered', name: 'Trả lời có căn cứ', statuses: ['answered'] },
    { id: 'nobasis', name: 'Chưa đủ căn cứ', statuses: ['insufficient_basis'] },
    { id: 'clarify', name: 'Hỏi lại để làm rõ', statuses: ['needs_clarification'] },
    { id: 'smalltalk', name: 'Chào hỏi', statuses: ['small_talk'] },
    { id: 'handoff', name: 'Nên gặp người tư vấn', statuses: ['handoff_recommended'] },
    { id: 'failed', name: 'Lỗi hoặc bị dừng', statuses: [] }
  ];
  function groupOf(status) {
    return GROUPS.filter(function (g) { return g.statuses.indexOf(status) >= 0; })[0] || GROUPS[GROUPS.length - 1];
  }
  function isoDay(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function viDay(iso) { return iso.split('-').reverse().join('/'); }
  function percent(n, total) { return total ? Math.round(n / total * 100) + '%' : '–'; }

  // chart, tip: phần tử vẽ biểu đồ và dòng chú thích bên dưới.
  function renderChart(chart, tip, days, byDay) {
    var max = 1, list = [], d = new Date();
    clear(chart);
    for (var i = days - 1; i >= 0; i--) list.push(isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i)));
    // Ngày tính theo múi giờ máy chủ nên có thể lệch một ngày so với máy này: không bỏ sót dữ liệu.
    Object.keys(byDay).forEach(function (k) { if (list.indexOf(k) < 0) list.push(k); max = Math.max(max, byDay[k].total); });
    list.sort();
    var idle = 'Từ ' + viDay(list[0]) + ' đến ' + viDay(list[list.length - 1]) + '. Chọn từng cột để xem chi tiết.';
    tip.textContent = idle;
    chart.onmouseleave = function () { tip.textContent = idle; };
    chart.appendChild(el('span', { class: 'max', text: String(max) }));
    list.forEach(function (day) {
      var v = byDay[day] || { total: 0 }, col = el('div', { class: 'day' });
      GROUPS.slice().reverse().forEach(function (g) {
        if (!v[g.id]) return;
        var part = el('i', { class: g.id }); part.style.height = 'calc(' + (v[g.id] / max * 100) + '% - 2px)'; col.appendChild(part);
      });
      var show = function () {
        tip.textContent = viDay(day) + ': ' + (v.total ? v.total + ' lượt (' + GROUPS.filter(function (g) { return v[g.id]; })
          .map(function (g) { return g.name.toLowerCase() + ' ' + v[g.id]; }).join(', ') + ')' : 'không có lượt hỏi');
      };
      col.addEventListener('mouseenter', show); col.addEventListener('click', show);
      chart.appendChild(col);
    });
  }

  // Gộp số liệu theo kỳ: `rows` phủ hai kỳ liền nhau, mỗi kỳ `days` ngày lịch, để so kỳ này với kỳ trước.
  function periods(rows, days) {
    var t = new Date(), from = isoDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() - days + 1)),
      before = isoDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 2 * days + 1));
    function blank() { return { total: 0, sums: {}, byDay: {}, helpful: 0, votes: 0, rows: [] }; }
    var now = blank(), prev = blank();
    rows.forEach(function (r) {
      if (r.day < before) return;
      var p = r.day >= from ? now : prev, g = groupOf(r.status).id, day = p.byDay[r.day] || (p.byDay[r.day] = { total: 0 });
      p.rows.push(r); p.total += r.n; p.sums[g] = (p.sums[g] || 0) + r.n; day.total += r.n; day[g] = (day[g] || 0) + r.n;
      p.helpful += r.helpful; p.votes += r.helpful + r.unhelpful;
    });
    now.list = [];
    for (var i = days - 1; i >= 0; i--) now.list.push(isoDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() - i)));
    return { now: now, prev: prev, from: from };
  }
  // So với kỳ trước. `goodUp`: tăng là tốt (true), xấu (false) hoặc không đánh giá (null).
  function delta(now, prev, unit, goodUp) {
    if (prev === null || now === null) return null;
    var d = unit === '%' ? (prev ? Math.round((now - prev) / prev * 100) : null) : Math.round(now * 100) - Math.round(prev * 100);
    if (d === null) return null;
    if (!d) return el('small', { text: 'Bằng kỳ trước' });
    return el('small', { class: goodUp === null ? '' : (d > 0) === goodUp ? 'up' : 'down',
      text: (d > 0 ? 'Tăng ' : 'Giảm ') + Math.abs(d) + (unit === '%' ? '%' : ' điểm') + ' so với kỳ trước' });
  }
  function tile(label, value, note, values) {
    return el('div', {}, [el('dt', { text: label }), el('dd', {}, [el('span', { class: value.length > 8 ? 'long' : '', text: value }), values ? spark(values) : null,
      typeof note === 'string' ? el('small', { text: note }) : note])]);
  }
  function ratio(a, b) { return b ? a / b : null; }
  function usageTiles(box, p) {  // bốn ô số liệu chung của trang đối tác và trang chủ hệ thống
    var now = p.now, prev = p.prev, sum = function (x, g) { return x.sums[g] || 0; };
    var daily = function (f) { return now.list.map(function (d) { return now.byDay[d] ? f(now.byDay[d]) : 0; }); };
    clear(box);
    box.appendChild(tile('Lượt hỏi', now.total.toLocaleString('vi-VN'), delta(now.total, prev.total || null, '%', true), daily(function (d) { return d.total; })));
    box.appendChild(tile('Có căn cứ', percent(sum(now, 'answered'), now.total), delta(ratio(sum(now, 'answered'), now.total), ratio(sum(prev, 'answered'), prev.total), 'điểm', true) ||
      sum(now, 'answered').toLocaleString('vi-VN') + ' lượt', daily(function (d) { return d.answered || 0; })));
    box.appendChild(tile('Chuyển người tư vấn', sum(now, 'handoff').toLocaleString('vi-VN'), delta(sum(now, 'handoff'), sum(prev, 'handoff') || null, '%', null), daily(function (d) { return d.handoff || 0; })));
    box.appendChild(tile('Đánh giá hữu ích', percent(now.helpful, now.votes), now.votes ? now.helpful + ' trên ' + now.votes + ' đánh giá' : 'Chưa có đánh giá'));
  }
  function legend(ul, p) {
    clear(ul);
    GROUPS.forEach(function (g) { if (p.now.sums[g.id]) ul.appendChild(el('li', {}, [el('i', { class: g.id }), el('span', { text: g.name })])); });
  }

  function vnd(n) { return n.toLocaleString('vi-VN') + ' đ'; }

  return { el: el, clear: clear, fmt: fmt, GROUPS: GROUPS, groupOf: groupOf, isoDay: isoDay, viDay: viDay, percent: percent,
    renderChart: renderChart, vnd: vnd, icon: icon, spark: spark, periods: periods, tile: tile, usageTiles: usageTiles, legend: legend };
})();
