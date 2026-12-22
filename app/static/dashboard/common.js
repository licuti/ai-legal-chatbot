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

  function vnd(n) { return n.toLocaleString('vi-VN') + ' đ'; }

  return { el: el, clear: clear, fmt: fmt, GROUPS: GROUPS, groupOf: groupOf, isoDay: isoDay, viDay: viDay, percent: percent,
    renderChart: renderChart, vnd: vnd };
})();
