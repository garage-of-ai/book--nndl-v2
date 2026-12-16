(function () {
  "use strict";

  var root = document.documentElement;
  var body = document.body;
  var $ = function (id) { return document.getElementById(id); };
  var bar = $("bar"), toc = $("toc"), display = $("display"), peek = $("peek");
  var tocButton = $("toc-button"), displayButton = $("display-button");
  var returnButton = $("return"), zoom = $("zoom"), running = $("running"), cover = $("cover");
  var pages = Array.from(document.querySelectorAll(".chapter"));

  var KEY = (root.dataset.book || "book") + ":";
  var store = {
    get: function (key) {
      try { return JSON.parse(localStorage.getItem(KEY + key)); } catch (e) { return null; }
    },
    set: function (key, value) {
      try { localStorage.setItem(KEY + key, JSON.stringify(value)); } catch (e) { /* bộ nhớ bị chặn */ }
    }
  };

  /* Vị trí đọc được ghi theo đoạn văn, nên đổi cỡ chữ hay xoay máy vẫn đúng chỗ. */
  var LINE = 72;
  function readingPlace() {
    if (pages[0].getBoundingClientRect().top > LINE) return null;
    var x = window.innerWidth / 2;
    for (var y = LINE; y < window.innerHeight; y += 24) {
      var hit = document.elementsFromPoint(x, y).find(function (n) { return n.closest(".chapter"); });
      var el = hit && hit.closest("p[id], figure[id], li[id], section[id], details[id]");
      if (el && !el.matches("section")) {
        var box = el.getBoundingClientRect();
        return { id: el.id, at: (LINE - box.top) / box.height };
      }
    }
    return null;
  }
  function goTo(place) {
    var el = place && $(place.id);
    if (!el) return;
    var box = el.getBoundingClientRect();
    window.scrollTo(0, window.scrollY + box.top + box.height * place.at - LINE);
  }
  function keepPlace(change) {
    var place = readingPlace();
    closePeek();
    change();
    goTo(place);
  }

  /* Hiển thị */
  var settings = store.get("display") || {};
  var size = $("size");
  function showSize() { $("size-value").textContent = size.value; }
  size.value = parseFloat(getComputedStyle(root).getPropertyValue("--text-size"));
  showSize();
  size.addEventListener("input", function () {
    keepPlace(function () { root.style.setProperty("--text-size", size.value + "px"); });
    settings.size = Number(size.value);
    store.set("display", settings);
    showSize();
  });
  display.querySelectorAll('input[type="radio"]').forEach(function (input) {
    var name = input.name;
    input.checked = input.value === (settings[name] || (name === "font" ? "latex" : ""));
    input.addEventListener("change", function () {
      settings[name] = input.value;
      store.set("display", settings);
      function apply() {
        if (input.value) root.dataset[name] = input.value; else delete root.dataset[name];
      }
      if (name === "font") {
        var place = readingPlace();
        apply();
        /* Phông mới có thể chưa tải xong, nên chỉnh lại vị trí thêm một lần. */
        goTo(place);
        document.fonts.ready.then(function () { goTo(place); });
      } else apply();
    });
  });

  /* Thanh mục lục và bảng hiển thị */
  function toggle(panel, button, open) {
    if (panel.hidden === !open) return;
    function apply() {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (panel === toc) body.classList.toggle("toc-open", open);
    }
    if (panel === toc) keepPlace(apply); else apply();
  }
  /* Thanh mục lục bắt đầu từ chương 1: cuộn lên bìa thì nó trôi xuống theo, không đè lên bìa */
  var firstPage = document.querySelector(".chapter");
  function placeToc() {
    toc.style.top = Math.max(bar.offsetHeight, firstPage.getBoundingClientRect().top) + "px";
  }
  function reveal(panel, el) {
    if (!el || panel.hidden) return;
    var a = el.getBoundingClientRect(), b = panel.getBoundingClientRect();
    /* Khối chương đang mở dính ở mép trên, nên chừa chỗ cho nó. */
    if (a.top < b.top + 96 || a.bottom > b.bottom - 72) panel.scrollTop += a.top - b.top - b.height * 0.35;
  }
  tocButton.addEventListener("click", function () {
    toggle(display, displayButton, false);
    /* Còn ở bìa hay trang mục lục thì chưa có chỗ cho thanh bên: đưa đến mục lục toàn sách */
    if (firstPage.getBoundingClientRect().top > window.innerHeight / 2) {
      $("contents").scrollIntoView();
      return;
    }
    toggle(toc, tocButton, toc.hidden);
    placeToc();
    reveal(toc, toc.querySelector(".sections [aria-current]") || toc.querySelector("[aria-current]"));
  });
  displayButton.addEventListener("click", function () {
    toggle(display, displayButton, display.hidden);
  });

  /* Màn hình đủ rộng thì mục lục không che chữ, nên cứ để mở. */
  var roomForToc = window.matchMedia("(min-width: 1240px)");
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!display.contains(t) && !bar.contains(t)) toggle(display, displayButton, false);
    if (!roomForToc.matches && !toc.contains(t) && !bar.contains(t)) toggle(toc, tocButton, false);
    if (!peek.hidden && !peek.contains(t) && !t.closest("a.cite, a.note, .gloss")) closePeek();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || zoom.open) return;
    if (!peek.hidden) {
      var source = peekSource;
      closePeek();
      source.focus({ preventScroll: true });
      return;
    }
    [[display, displayButton], [toc, tocButton]].some(function (pair) {
      if (pair[0].hidden) return false;
      toggle(pair[0], pair[1], false);
      pair[1].focus();
      return true;
    });
  });
  function followed(e) {
    var link = e.target.closest("a");
    if (!link) return;
    var toContents = link.hash === "#contents";
    if (toContents) origin = readingPlace();
    returnButton.hidden = !(toContents && origin);
    openDetails(linkTarget(link));
    if (!roomForToc.matches) toggle(toc, tocButton, false);
  }
  toc.addEventListener("click", followed);

  /* Mũi tên trên khối chương: xem các mục của chương đó mà không rời chỗ đang đọc */
  var items = Array.from(toc.querySelectorAll(".side-chapter"));
  function openItem(item, open) {
    item.querySelector(".sections").hidden = !open;
    item.querySelector("button").setAttribute("aria-expanded", String(open));
  }
  items.forEach(function (item) {
    var button = item.querySelector("button");
    button.addEventListener("click", function () {
      openItem(item, button.getAttribute("aria-expanded") === "false");
    });
  });
  $("contents").addEventListener("click", followed);

  var expand = $("expand");
  if (expand) expand.addEventListener("click", function () {
    var all = Array.from(document.querySelectorAll("details.entry"));
    var open = all.some(function (d) { return !d.open; });
    all.forEach(function (d) { d.open = open; });
    expand.textContent = open ? "Thu gọn" : "Mở tất cả";
  });

  /* Trích dẫn và chú thích mở ngay cạnh chữ, không rời chỗ đang đọc */
  var peekSource = null;
  function closePeek() { peek.hidden = true; peekSource = null; glossPinned = false; peek.classList.remove("gloss-peek", "pinned"); }
  function openPeek(link, source) {
    peek.textContent = "";
    source.childNodes.forEach(function (n) { peek.appendChild(n.cloneNode(true)); });
    peek.querySelectorAll("[id]").forEach(function (n) { n.removeAttribute("id"); });
    peek.hidden = false;
    peek.scrollTop = 0;
    var rects = link.getClientRects(), box = rects[rects.length - 1];
    var width = peek.offsetWidth, height = peek.offsetHeight;
    var left = Math.min(Math.max(16, box.left + box.width / 2 - width / 2), root.clientWidth - width - 16);
    var top = box.bottom + 8;
    if (top + height > window.innerHeight - 8 && box.top - height - 8 > 8) top = box.top - height - 8;
    peek.style.left = left + window.scrollX + "px";
    peek.style.top = top + window.scrollY + "px";
    peekSource = link;
    peek.focus({ preventScroll: true });
  }
  /* Giải thích của người dịch: bấm vào thuật ngữ gạch chân để mở, không đánh số, không vào danh sách chú thích.
     Muốn thêm thuật ngữ: thêm một mục vào GLOSS (khóa là cách viết trong sách, không phân biệt hoa thường). */
  var GLOSS = {};
  var glossKeys = Object.keys(GLOSS);
  if (glossKeys.length) {
    var glossRx = new RegExp("(" + glossKeys.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|") + ")", "gi");
    var walker = document.createTreeWalker(document.getElementById("book"), NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.parentElement.closest(".chapter") || n.parentElement.closest("h1,h2,h3,h4,h5,h6,math,pre,code,svg,a,details.references,.gloss")) return NodeFilter.FILTER_REJECT;
        glossRx.lastIndex = 0;
        return glossRx.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var found = [];
    while (walker.nextNode()) found.push(walker.currentNode);
    found.forEach(function (n) {
      var frag = document.createDocumentFragment();
      n.nodeValue.split(glossRx).forEach(function (part, i) {
        if (i % 2 === 0) { if (part) frag.appendChild(document.createTextNode(part)); return; }
        var g = document.createElement("span");
        g.className = "gloss";
        g.dataset.gloss = part.toLowerCase();
        g.setAttribute("role", "button");
        g.setAttribute("tabindex", "0");
        g.textContent = part;
        frag.appendChild(g);
      });
      n.parentNode.replaceChild(frag, n);
    });
  }
  /* Rê chuột: hiện thử (nhạt); bấm: ghim lại (rõ), bấm lần nữa thì đóng. */
  var glossPinned = false, glossTimer = null;
  function showGloss(g, pin) {
    clearTimeout(glossTimer);
    if (peekSource !== g) {
      var box = document.createElement("div");
      box.innerHTML = '<p class="gloss-label">Ghi chú của người dịch</p>' + GLOSS[g.dataset.gloss];
      openPeek(g, box);
    }
    glossPinned = pin;
    peek.classList.add("gloss-peek");
    peek.classList.toggle("pinned", pin);
  }
  function hideGlossSoon() {
    clearTimeout(glossTimer);
    glossTimer = setTimeout(function () {
      if (!glossPinned && peekSource && peekSource.classList && peekSource.classList.contains("gloss")) closePeek();
    }, 250);
  }
  var hoverable = window.matchMedia("(hover: hover)");
  document.addEventListener("mouseover", function (e) {
    if (!hoverable.matches) return;
    var g = e.target.closest(".gloss");
    if (g && !(glossPinned && peekSource === g)) { if (!glossPinned) showGloss(g, false); }
    else if (peek.contains(e.target)) clearTimeout(glossTimer);
  });
  document.addEventListener("mouseout", function (e) {
    var from = e.target.closest(".gloss") || (peek.contains(e.target) && peek);
    if (!from || from.contains(e.relatedTarget)) return;
    if (e.relatedTarget && (peek.contains(e.relatedTarget) || (peekSource && peekSource.contains && peekSource.contains(e.relatedTarget)))) return;
    hideGlossSoon();
  });
  function clickGloss(g) {
    if (peekSource === g && glossPinned) { closePeek(); return; }
    showGloss(g, true);
  }
  document.addEventListener("click", function (e) {
    var g = e.target.closest(".gloss");
    if (g) { e.preventDefault(); clickGloss(g); }
  });
  document.addEventListener("keydown", function (e) {
    var g = e.target.closest && e.target.closest(".gloss");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); clickGloss(g); }
  });

  function openDetails(el) {
    var d = el && el.closest("details");
    if (d) d.open = true;
  }
  function linkTarget(link) { return $(decodeURIComponent(link.hash.slice(1))); }

  var origin = null;
  document.addEventListener("click", function (e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    var link = e.target.closest('.chapter a[href^="#"], .peek a[href^="#"]');
    var target = link && linkTarget(link);
    if (!target) return;
    if (link.matches(".cite, .note")) {
      e.preventDefault();
      if (peekSource === link) closePeek();
      else openPeek(peek.contains(link) ? peekSource : link, target);
      return;
    }
    closePeek();
    origin = readingPlace();
    openDetails(target);
    returnButton.hidden = !origin;
  });
  returnButton.addEventListener("click", function () {
    returnButton.hidden = true;
    goTo(origin);
  });

  /* Phóng to hình */
  document.querySelectorAll("figure img").forEach(function (img) {
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    function open() {
      var big = img.cloneNode();
      ["id", "tabindex", "role", "loading"].forEach(function (a) { big.removeAttribute(a); });
      zoom.replaceChildren(big);
      zoom.showModal();
    }
    img.addEventListener("click", open);
    img.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
    });
  });
  zoom.addEventListener("click", function () { zoom.close(); });

  /* Khi cuộn: cập nhật tên mục, đánh dấu trong mục lục, ghi vị trí đọc */
  var links = Array.from(toc.querySelectorAll(".sections a"));
  var marks = links.map(linkTarget);
  var current = -2, currentPage = null, timer = 0, ticking = false, ready = false;

  /* Phần tử cuối cùng có mép trên đã đi qua vạch đọc. Danh sách xếp theo thứ tự trong sách. */
  function lastAbove(list, line) {
    var lo = 0, hi = list.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (list[mid].getBoundingClientRect().top <= line) lo = mid + 1; else hi = mid;
    }
    return lo - 1;
  }
  function showChapter(page) {
    currentPage = page;
    items.forEach(function (item) {
      var here = Boolean(page) && item.dataset.chapter === page.dataset.chapter;
      var link = item.querySelector(".block a");
      openItem(item, here);
      if (here) link.setAttribute("aria-current", "true"); else link.removeAttribute("aria-current");
    });
  }
  function showSection(at, page) {
    current = at;
    var here = at >= 0 && page && page.contains(marks[at]) ? links[at] : null;
    var parent = here && here.closest("ol").closest("li");
    var section = parent ? parent.querySelector("a") : here;
    links.forEach(function (a) {
      a.classList.toggle("here", Boolean(here) && (a === here || a === section));
      if (a === here) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
    running.textContent = section ? linkTarget(section).dataset.title : page ? page.dataset.title : "";
    reveal(toc, here || toc.querySelector("[aria-current]"));
  }
  function update() {
    ticking = false;
    placeToc();
    body.classList.toggle("on-cover", window.scrollY < cover.offsetHeight - bar.offsetHeight);
    var line = window.innerHeight * 0.3;
    var page = pages[lastAbove(pages, line)] || null;
    var at = lastAbove(marks, line);
    var changed = page !== currentPage;
    if (changed || current === -2) showChapter(page);
    if (changed || at !== current) showSection(at, page);
    clearTimeout(timer);
    if (ready) timer = setTimeout(function () { store.set("place", readingPlace()); }, 250);
  }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  window.addEventListener("resize", closePeek);
  window.addEventListener("resize", placeToc);

  /* In ra giấy thì mở hết tài liệu tham khảo */
  window.addEventListener("beforeprint", function () {
    document.querySelectorAll("details").forEach(function (d) { d.open = true; });
  });

  /* Mở lại đúng chỗ đọc dở */
  var nav = performance.getEntriesByType("navigation")[0];
  var resume = !location.hash || (nav && nav.type === "reload");
  if (resume) history.scrollRestoration = "manual";
  document.fonts.ready.then(function () {
    if (resume) goTo(store.get("place"));
    requestAnimationFrame(function () {
      history.scrollRestoration = "auto";
      ready = true;
      update();
    });
  });
})();

/* Ô tìm trong bảng thuật ngữ, chỉ mục: lọc các dòng [data-entry], không phân biệt dấu */
function filterTerms(id, q) {
  var box = document.getElementById(id);
  if (!box) return;
  var norm = function (s) { return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d"); };
  var n = 0, key = norm(q);
  box.querySelectorAll("[data-entry]").forEach(function (r) {
    var show = norm(r.textContent).indexOf(key) >= 0;
    r.hidden = !show;
    if (show) n++;
  });
  var out = document.getElementById(id + "-count");
  if (out) out.textContent = n + " mục";
}
