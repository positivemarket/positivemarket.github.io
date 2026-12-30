/* special-deals-extras.js
   필요 조건: 기존 메인 IIFE 끝에서 window.SD 를 노출하고, cardEl()에서 window.SDX.decorateCard 를 호출.

   [TOP 10 운영 흐름] 정적 사이트라 방문자 전체 집계는 이 코드에 없습니다.
   1) 상품 클릭 시 GA4(G-3PVN4R08DS)로 select_item 이벤트를 보냅니다.
   2) 운영자가 주기적으로(예: 매주) GA4 > 탐색 > 자유 형식에서
      측정기준 '항목 ID', 측정항목 '목록에서 클릭한 항목(Items clicked in list)', 최근 7일로 뽑습니다.
   3) 상위 번호를 아래 GA_TOP_NUMS 에, 집계 기간을 GA_TOP_PERIOD 에 적고 다시 배포합니다.
   표시 우선순위: 오늘 이 브라우저의 클릭 → GA_TOP_NUMS → HOT_NUMS(최신 번호순, 인기순 아님).
   순위 변동 표시는 근거 데이터가 없어 넣지 않습니다. */
(function () {
  "use strict";

  /* ===== 운영자 설정 ===== */
  var GA_TOP_NUMS = [];        // 예: [229, 224, 214]  (GA4에서 뽑은 순서대로)
  var GA_TOP_PERIOD = "";      // 예: "1/1~1/7"
  var PLACE_NEAR_TOP = true;   // true: '오늘의 추천' 위로 이동 / false: HTML을 붙인 위치 그대로
  var MAX_RECENT = 10, MAX_PLANS = 4;

  var SD = window.SD;
  if (!SD || !document.getElementById("sdxExtras")) {
    if (window.console) console.warn("[sdx] window.SD 또는 HTML 스니펫이 없어 실행하지 않습니다.");
    return;
  }

  var byN = {};
  SD.PRODUCTS.forEach(function (p) { byN[p.n] = p; });

  /* ===== 저장소 (차단되면 메모리 폴백) ===== */
  var mem = {};
  function get(k) {
    if (Object.prototype.hasOwnProperty.call(mem, k)) return mem[k];
    try { return window.localStorage.getItem(k); } catch (e) { return null; }
  }
  function set(k, v) {
    try { window.localStorage.setItem(k, v); delete mem[k]; } catch (e) { mem[k] = v; }
  }
  function del(k) {
    try { window.localStorage.removeItem(k); delete mem[k]; } catch (e) { mem[k] = null; }
  }
  function getJSON(k, fallback) {
    try { var v = JSON.parse(get(k)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }

  /* ===== 작은 도구 ===== */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text != null) x.textContent = text;
    return x;
  }
  function icon(id) {
    var NS = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    s.setAttribute("aria-hidden", "true");
    u.setAttribute("href", "#" + id);
    s.appendChild(u);
    return s;
  }
  function digits(s) { return String(s == null ? "" : s).replace(/\D/g, "").slice(0, 9); }
  function comma(d) { return d === "" ? "" : Number(d).toLocaleString("ko-KR"); }
  function money(v) { return SD.won(Math.round(v)); }
  function priceText(p) {
    var v = SD.priceInfo(p).price;
    return v == null ? "실시간 특가 확인" : SD.won(v);
  }
  // 쉼표를 넣으면서 커서 위치 유지
  function formatInput(input) {
    var pos = input.selectionStart == null ? input.value.length : input.selectionStart;
    var before = input.value.slice(0, pos).replace(/\D/g, "").length;
    var out = comma(digits(input.value));
    input.value = out;
    var i = 0, seen = 0;
    while (i < out.length && seen < before) { if (/\d/.test(out.charAt(i))) seen++; i++; }
    try { input.setSelectionRange(i, i); } catch (e) {}
  }
  function announce(msg, region) {
    var r = region || $("sdxLive");
    r.textContent = "";
    setTimeout(function () { r.textContent = msg; }, 30);
  }
  function productLink(p, cls) {
    var a = el("a", cls);
    a.href = p.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.setAttribute("data-sd-n", p.n);
    return a;
  }
  function thumb(p) {
    var img = el("img");
    img.src = p.img; img.alt = ""; img.loading = "lazy"; img.decoding = "async";
    img.width = 124; img.height = 124;
    return img;
  }

  /* ==========================================================================
     1. 대화상자 공통 (ESC·배경 닫기, 스크롤 잠금, 포커스 이동·가두기)
     ========================================================================== */
  var overlays = [$("sdxWish"), $("sdxAlarm")];
  overlays.forEach(function (o) { document.body.appendChild(o); }); // inert 처리를 위해 body 직속으로
  document.body.appendChild($("sdxLive"));
  var open = null; // { root, returnTo: function }

  function setInert(on) {
    Array.prototype.forEach.call(document.body.children, function (c) {
      if (!open || c === open.root || c.tagName === "SCRIPT") return;
      if (on && !c.hasAttribute("inert")) { c.setAttribute("inert", ""); c.setAttribute("data-sdx-inert", ""); }
      if (!on && c.hasAttribute("data-sdx-inert")) { c.removeAttribute("inert"); c.removeAttribute("data-sdx-inert"); }
    });
  }
  function openDialog(root, focusEl, returnTo) {
    if (open) closeDialog();
    open = { root: root, returnTo: returnTo };
    root.hidden = false;
    document.documentElement.classList.add("sdx-lock");
    setInert(true);
    (focusEl || root.querySelector(".sdx-dialog")).focus();
  }
  function closeDialog() {
    if (!open) return;
    var cur = open;
    setInert(false);
    cur.root.hidden = true;
    document.documentElement.classList.remove("sdx-lock");
    open = null;
    var t = cur.returnTo && cur.returnTo();
    if (t && t.focus) t.focus({ preventScroll: true });
  }
  overlays.forEach(function (o) {
    o.addEventListener("click", function (e) {
      if (e.target === o || e.target.closest("[data-sdx-close]")) closeDialog();
    });
  });
  document.addEventListener("keydown", function (e) {
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); closeDialog(); return; }
    if (e.key !== "Tab") return;
    var f = Array.prototype.filter.call(
      open.root.querySelectorAll("a[href], button:not([disabled]), input, select"),
      function (x) { return x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || !open.root.contains(a) || a.classList.contains("sdx-dialog"))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !open.root.contains(a))) { e.preventDefault(); first.focus(); }
  });

  /* ==========================================================================
     2. 찜 드로어
     ========================================================================== */
  var wishBtn = el("button", "sdx-btn sdx-open-wish");
  wishBtn.type = "button";
  wishBtn.setAttribute("aria-haspopup", "dialog");
  var wishCount = el("span", "sdx-badge", "0");
  wishBtn.appendChild(icon("sd-heart-fill"));
  wishBtn.appendChild(el("span", null, "찜"));
  wishBtn.appendChild(wishCount);
  var tabWrap = document.querySelector(".tabbar .wrap");
  tabWrap.classList.add("sdx-tabwrap");
  tabWrap.appendChild(wishBtn);

  function favList() {
    return SD.PRODUCTS.filter(function (p) { return SD.isFav(p.n); })
      .sort(function (a, b) { return b.n - a.n; });
  }
  function updateCount() {
    var n = favList().length;
    wishCount.textContent = n;
    wishBtn.setAttribute("aria-label", "찜한 상품 " + n + "개 보기");
  }
  var clearArmed = false, clearTimer = null;
  function disarmClear() {
    clearArmed = false;
    clearTimeout(clearTimer);
    $("sdxWishClear").textContent = "전체 비우기";
  }
  function renderWish() {
    var list = favList(), ul = $("sdxWishList");
    ul.innerHTML = "";
    $("sdxWishClear").disabled = !list.length;
    if (!list.length) {
      ul.appendChild(el("li", "sdx-empty", "아직 찜한 상품이 없습니다. 카드의 하트를 눌러 담아 보세요."));
      return;
    }
    list.forEach(function (p) {
      var li = el("li", "sdx-wish-item");
      li.appendChild(thumb(p));
      var info = el("div", "sdx-wish-info");
      info.appendChild(el("p", "sdx-wish-name", "#" + p.n + " " + p.name));
      var price = el("p", "sdx-wish-price", priceText(p));
      if (isHit(p)) price.appendChild(el("small", null, "목표가 이하"));
      info.appendChild(price);
      var a = productLink(p, "sdx-btn");
      a.textContent = (SD.SHOPS[p.shop] || {}).cta || "판매처에서 보기";
      info.appendChild(a);
      li.appendChild(info);
      var x = el("button", "sdx-icon-btn");
      x.type = "button";
      x.setAttribute("aria-label", "찜 해제: #" + p.n + " " + p.name);
      x.appendChild(icon("sd-x"));
      x.addEventListener("click", function () {
        var idx = Array.prototype.indexOf.call(ul.children, li);
        SD.setFav(p.n, false);
        SD.render(); updateCount(); renderWish();
        var rest = ul.querySelectorAll(".sdx-icon-btn");
        (rest[Math.min(idx, rest.length - 1)] || document.querySelector("#sdxWish .sdx-dialog")).focus();
        announce("#" + p.n + " 찜을 해제했습니다.", $("sdxWishLive"));
      });
      li.appendChild(x);
      ul.appendChild(li);
    });
  }
  wishBtn.addEventListener("click", function () {
    disarmClear(); renderWish();
    openDialog($("sdxWish"), null, function () { return wishBtn; });
  });
  // 확인창(confirm)은 일부 인앱 브라우저에서 막힐 수 있어 두 번 누르기로 확인
  $("sdxWishClear").addEventListener("click", function () {
    if (!clearArmed) {
      clearArmed = true;
      this.textContent = "한 번 더 누르면 모두 비웁니다";
      announce("한 번 더 누르면 찜 목록을 모두 비웁니다.", $("sdxWishLive"));
      clearTimer = setTimeout(disarmClear, 5000);
      return;
    }
    disarmClear();
    favList().forEach(function (p) { SD.setFav(p.n, false); });
    SD.render(); updateCount(); renderWish();
    document.querySelector("#sdxWish .sdx-dialog").focus();
    announce("찜 목록을 모두 비웠습니다.", $("sdxWishLive"));
  });
  // 카드 하트: 기존 핸들러가 저장·다시 그린 뒤 개수만 갱신
  document.addEventListener("click", function (e) {
    var fav = e.target.closest && e.target.closest(".fav");
    if (!fav) return;
    updateCount();
    var n = Number(fav.dataset.n);
    announce("#" + n + (SD.isFav(n) ? " 찜했습니다." : " 찜을 해제했습니다."));
  });

  /* ==========================================================================
     3. 목표가 (localStorage sd_target_<n>)
     ========================================================================== */
  function target(n) { var v = Number(get("sd_target_" + n)); return v > 0 ? v : null; }
  function isHit(p) {
    var t = target(p.n), price = SD.priceInfo(p).price;
    return t != null && price != null && price <= t;
  }
  function decorateCard(art, p) {
    art.setAttribute("data-sdx-n", p.n);
    var old = art.querySelector(".sdx-bell");
    if (old) old.parentNode.removeChild(old);
    var oldHit = art.querySelector(".sdx-hit");
    if (oldHit) oldHit.parentNode.removeChild(oldHit);
    var t = target(p.n);
    var b = el("button", "sdx-bell");
    b.type = "button";
    b.setAttribute("data-n", p.n);
    b.setAttribute("data-on", t != null ? "true" : "false");
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-label", "가격 알림 목표가 " + (t != null ? "수정(" + SD.won(t) + "): " : "설정: ") + "#" + p.n + " " + p.name);
    b.appendChild(icon("sdx-bell"));
    art.appendChild(b);
    if (isHit(p)) art.querySelector(".thumb").appendChild(el("span", "sdx-hit", "목표가 이하"));
  }

  var alarmN = null;
  function openAlarm(n, opener) {
    var p = byN[n];
    if (!p) return;
    alarmN = n;
    var price = SD.priceInfo(p).price, t = target(n);
    var gridId = opener.closest(".grid") && opener.closest(".grid").id;
    $("sdxAlarmName").textContent = "#" + p.n + " " + p.name;
    $("sdxAlarmNow").textContent = price == null
      ? "현재가: 등록된 가격이 없어 '목표가 이하' 배지는 표시되지 않습니다. 판매처에서 확인해 주세요."
      : "현재가(사이트 등록가): " + SD.won(price);
    $("sdxAlarmInput").value = t == null ? "" : comma(String(t));
    $("sdxAlarmError").hidden = true;
    $("sdxAlarmRemove").disabled = t == null;
    openDialog($("sdxAlarm"), $("sdxAlarmInput"), function () {
      // 저장 후 카드가 다시 그려지므로 같은 번호의 버튼을 새로 찾음
      return (gridId && document.querySelector("#" + gridId + ' .sdx-bell[data-n="' + n + '"]')) || wishBtn;
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".sdx-bell");
    if (b) openAlarm(Number(b.getAttribute("data-n")), b);
  });
  $("sdxAlarmInput").addEventListener("input", function () { formatInput(this); $("sdxAlarmError").hidden = true; });
  $("sdxAlarmForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = Number(digits($("sdxAlarmInput").value));
    if (!(v > 0)) {
      $("sdxAlarmError").textContent = "1원 이상의 목표가를 입력해 주세요.";
      $("sdxAlarmError").hidden = false;
      $("sdxAlarmInput").focus();
      return;
    }
    set("sd_target_" + alarmN, String(v));
    var hit = isHit(byN[alarmN]);
    SD.render(); closeDialog();
    announce("목표가 " + SD.won(v) + "을 저장했습니다." + (hit ? " 현재 등록가가 목표가 이하입니다." : ""));
  });
  $("sdxAlarmRemove").addEventListener("click", function () {
    del("sd_target_" + alarmN);
    SD.render(); closeDialog();
    announce("목표가를 해제했습니다.");
  });

  /* ==========================================================================
     4. 여행 경비 계산기
     숙소비 = 1박 객실 단가 × 박수 × 객실 수
     총액   = 숙소비 + (1인 투어비 + 1인 왕복 항공비) × 인원수
     1인당  = 총액 ÷ 인원수
     1인당 1박(가성비) = 1인당 ÷ 박수  (박수 0이면 계산 안 함)
     ========================================================================== */
  var TRAVEL = SD.PRODUCTS.filter(function (p) {
    return p.cat === "🇰🇷 국내여행" || p.cat === "🌍 해외여행";
  }).sort(function (a, b) { return b.n - a.n; });
  var PLACES = ["오사카·교토", "다낭", "오사카", "후쿠오카", "전주", "통영", "경주", "강릉", "제주", "부산", "여수", "속초"];
  function isTour(p) { return /투어/.test(p.name); }
  function placeOf(p) {
    for (var i = 0; i < PLACES.length; i++) if (p.name.indexOf(PLACES[i]) >= 0) return PLACES[i];
    return p.name.split(" (")[0];
  }
  var seq = 0;
  function newPlan() {
    return { id: ++seq, label: "", people: "2", nights: "1", rooms: "1", lodging: "", tour: "", flight: "", lodgingN: null, tourN: null };
  }
  var saved = getJSON("sd_calc", []);
  var plans = (Array.isArray(saved) ? saved : []).slice(0, MAX_PLANS).map(function (s) {
    var d = newPlan(), id = d.id;
    for (var k in d) if (s && s[k] != null) d[k] = s[k];
    d.id = id;
    return d;
  });
  if (!plans.length) plans.push(newPlan());
  var active = plans[0].id;

  function savePlans() { set("sd_calc", JSON.stringify(plans)); }
  function clamp(v, min, max, dflt) {
    if (v === "") return dflt;
    return Math.min(max, Math.max(min, Number(v)));
  }
  function calc(d) {
    var people = clamp(d.people, 1, 99, 1), nights = clamp(d.nights, 0, 60, 0), rooms = clamp(d.rooms, 1, 20, 1);
    var lodging = Number(d.lodging) * nights * rooms;
    var total = lodging + (Number(d.tour) + Number(d.flight)) * people;
    var per = total / people;
    return { people: people, nights: nights, lodging: lodging, total: total, per: per, perNight: nights ? per / nights : null };
  }
  function planName(d, i) { return d.label || "카드 " + (i + 1); }

  function sourceLine(box, d) {
    box.innerHTML = "";
    [["숙소", d.lodgingN], ["투어", d.tourN]].forEach(function (s) {
      var p = s[1] != null && byN[s[1]];
      if (!p) return;
      var a = productLink(p);
      a.textContent = s[0] + " #" + p.n + " 판매처에서 확인";
      box.appendChild(a);
      box.appendChild(document.createTextNode(" "));
    });
  }
  function setActive(id) {
    active = id;
    Array.prototype.forEach.call($("sdxPlans").children, function (c) {
      var on = Number(c.getAttribute("data-id")) === id;
      c.classList.toggle("sdx-active", on);
      var b = c.querySelector("[data-pick]");
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = (on ? "담을 카드 " : "여기에 담기 ") + (Array.prototype.indexOf.call(c.parentNode.children, c) + 1);
    });
  }
  function updateResults() {
    var cards = $("sdxPlans").children, done = [];
    plans.forEach(function (d, i) {
      var r = calc(d), dd = cards[i].querySelectorAll("dd");
      dd[0].textContent = money(r.lodging);
      dd[1].textContent = money(r.total);
      dd[2].textContent = money(r.per);
      dd[3].textContent = r.perNight == null ? "당일 (계산 안 함)" : money(r.perNight);
      if (r.total > 0) {
        var missing = [];
        if (!Number(d.lodging) && r.nights) missing.push("숙소");
        if (!Number(d.tour)) missing.push("투어");
        if (!Number(d.flight)) missing.push("항공");
        done.push({ name: planName(d, i), r: r, missing: missing });
      }
    });
    var text;
    if (!done.length) text = "금액을 입력하면 비교 요약이 표시됩니다.";
    else if (done.length === 1) text = done[0].name + ": 1인당 " + money(done[0].r.per) + "\n카드를 2개 이상 채우면 최저·최고를 비교합니다.";
    else {
      var s = done.slice().sort(function (a, b) { return a.r.per - b.r.per; });
      var lo = s[0], hi = s[s.length - 1];
      text = "1인당 최저: " + lo.name + " " + money(lo.r.per) +
        "\n1인당 최고: " + hi.name + " " + money(hi.r.per) +
        "\n차이: " + money(hi.r.per - lo.r.per) + " (입력한 값 기준)";
      if (done.some(function (x) { return x.r.nights !== done[0].r.nights; })) text += "\n박수가 서로 달라 1인당 1박 비용도 함께 비교해 주세요.";
    }
    done.forEach(function (x) {
      if (x.missing.length) text += "\n" + x.name + ": " + x.missing.join("·") + "비 0원으로 계산됨";
    });
    $("sdxSummary").textContent = text;
  }
  function field(d, key, label, isMoney) {
    var l = el("label", "sdx-field", label), inp = el("input");
    inp.type = "text";
    inp.autocomplete = "off";
    inp.setAttribute("data-key", key);
    if (key !== "label") inp.inputMode = "numeric";
    inp.value = isMoney ? comma(d[key]) : d[key];
    inp.addEventListener("input", function () {
      if (isMoney) { formatInput(inp); d[key] = digits(inp.value); }
      else if (key === "label") d[key] = inp.value;
      else { inp.value = digits(inp.value).slice(0, 2); d[key] = inp.value; }
      // 직접 고친 금액은 더 이상 상품 가격이 아니므로 출처 표시 해제
      if (key === "lodging" || key === "tour") {
        d[key + "N"] = null;
        sourceLine(inp.closest(".sdx-plan").querySelector(".sdx-source"), d);
      }
      savePlans(); updateResults();
    });
    if (key !== "label" && !isMoney) inp.addEventListener("blur", function () {
      var range = key === "people" ? [1, 99] : key === "rooms" ? [1, 20] : [0, 60];
      d[key] = String(clamp(d[key], range[0], range[1], range[0]));
      inp.value = d[key];
      savePlans(); updateResults();
    });
    l.appendChild(inp);
    return l;
  }
  function renderPlans() {
    var wrap = $("sdxPlans");
    wrap.innerHTML = "";
    plans.forEach(function (d, i) {
      var c = el("div", "sdx-plan");
      c.setAttribute("data-id", d.id);
      c.setAttribute("role", "group");
      c.setAttribute("aria-label", "비교 카드 " + (i + 1));
      var head = el("div", "sdx-plan-head");
      var pick = el("button", "sdx-btn"); pick.type = "button"; pick.setAttribute("data-pick", "");
      pick.addEventListener("click", function () { setActive(d.id); });
      var rm = el("button", "sdx-icon-btn"); rm.type = "button";
      rm.setAttribute("aria-label", "비교 카드 " + (i + 1) + " 삭제");
      rm.appendChild(icon("sd-x"));
      rm.disabled = plans.length === 1;
      rm.addEventListener("click", function () {
        plans.splice(plans.indexOf(d), 1);
        if (active === d.id) active = plans[0].id;
        savePlans(); renderPlans();
        $("sdxAdd").focus();
        announce("비교 카드를 삭제했습니다.");
      });
      head.appendChild(pick); head.appendChild(rm);
      c.appendChild(head);
      c.appendChild(field(d, "label", "여행지"));
      var row = el("div", "sdx-row3");
      row.appendChild(field(d, "people", "인원수"));
      row.appendChild(field(d, "nights", "박수"));
      row.appendChild(field(d, "rooms", "객실 수"));
      c.appendChild(row);
      c.appendChild(field(d, "lodging", "1박 객실 단가 (원)", true));
      c.appendChild(field(d, "tour", "투어비 · 1인 (원)", true));
      c.appendChild(field(d, "flight", "항공비 · 1인 왕복 (원)", true));
      var src = el("p", "sdx-source"); sourceLine(src, d); c.appendChild(src);
      var dl = el("dl", "sdx-result");
      ["숙소비", "총액", "1인당 비용", "1인당 1박 (가성비)"].forEach(function (t) {
        var r = el("div"); r.appendChild(el("dt", null, t)); r.appendChild(el("dd")); dl.appendChild(r);
      });
      c.appendChild(dl);
      c.addEventListener("focusin", function (e) { if (e.target.tagName === "INPUT") setActive(d.id); });
      wrap.appendChild(c);
    });
    $("sdxAdd").disabled = plans.length >= MAX_PLANS;
    setActive(active);
    updateResults();
  }
  function loadProduct(p) {
    var d = plans.filter(function (x) { return x.id === active; })[0] || plans[0];
    var price = SD.priceInfo(p).price;
    if (price == null) { announce("#" + p.n + "은 등록된 가격이 없습니다."); return; }
    var key = isTour(p) ? "tour" : "lodging";
    d[key] = String(price);
    d[key + "N"] = p.n;
    if (!d.label) d.label = placeOf(p);
    savePlans(); renderPlans();
    announce("카드 " + (plans.indexOf(d) + 1) + "의 " + (key === "tour" ? "투어비" : "1박 숙소 단가") + "에 " + SD.won(price) + "을 넣었습니다.");
  }
  TRAVEL.forEach(function (p) {
    var b = el("button", "sdx-btn", "#" + p.n + " " + placeOf(p) + " · " + (isTour(p) ? "투어 " : "1박 ") + priceText(p));
    b.type = "button";
    b.title = p.name;
    b.setAttribute("aria-label", "#" + p.n + " " + p.name + ", " + (isTour(p) ? "1인 " : "1박 ") + priceText(p) + " 불러오기");
    b.addEventListener("click", function () { loadProduct(p); });
    $("sdxPicks").appendChild(b);
  });
  $("sdxAdd").addEventListener("click", function () {
    if (plans.length >= MAX_PLANS) return;
    var d = newPlan(); plans.push(d); active = d.id;
    savePlans(); renderPlans();
    $("sdxPlans").lastChild.querySelector("input").focus();
  });
  $("sdxSort").addEventListener("click", function () {
    // 금액이 비어 있는 카드는 맨 뒤로
    plans.sort(function (a, b) {
      var x = calc(a), y = calc(b);
      return (x.total ? x.per : Infinity) - (y.total ? y.per : Infinity) || 0;
    });
    savePlans(); renderPlans();
    announce("1인당 총액이 낮은 순으로 정렬했습니다.");
  });
  $("sdxCalcToggle").addEventListener("click", function () {
    var body = $("sdxCalcBody");
    body.hidden = !body.hidden;
    this.setAttribute("aria-expanded", body.hidden ? "false" : "true");
    this.textContent = body.hidden ? "열기" : "접기";
  });

  /* ==========================================================================
     5. 최근 본 상품 · TOP 10
     ========================================================================== */
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }
  // 날짜가 바뀌면 클릭 수를 비워 '오늘' 표기를 사실로 유지
  function rollDay() {
    if (get("sd_click_day") === today()) return;
    SD.PRODUCTS.forEach(function (p) { if (get("sd_click_" + p.n) != null) del("sd_click_" + p.n); });
    set("sd_click_day", today());
  }
  function recentNums() {
    var a = getJSON("sd_recent", []);
    return (Array.isArray(a) ? a : []).filter(function (n) { return byN[n]; }).slice(0, MAX_RECENT);
  }
  function railItem(p, rank, metaText) {
    var li = el("li"), a = productLink(p, "sdx-rail-link");
    a.appendChild(thumb(p));
    var meta = el("span", "sdx-rail-meta");
    if (rank) meta.appendChild(el("span", "sdx-rank", rank));
    meta.appendChild(el("span", null, metaText));
    a.appendChild(meta);
    a.appendChild(el("span", "sdx-rail-name", p.name));
    li.appendChild(a);
    return li;
  }
  function renderRecent() {
    var nums = recentNums(), ul = $("sdxRecentList");
    $("sdxRecent").hidden = !nums.length;
    ul.innerHTML = "";
    nums.forEach(function (n) { ul.appendChild(railItem(byN[n], 0, "#" + n)); });
  }
  function renderTop() {
    rollDay();
    var picked = [], used = {};
    function push(n, why) {
      if (picked.length < 10 && byN[n] && !used[n]) { used[n] = 1; picked.push({ n: n, why: why }); }
    }
    var mine = SD.PRODUCTS.map(function (p) { return { n: p.n, c: Number(get("sd_click_" + p.n)) || 0 }; })
      .filter(function (x) { return x.c > 0; })
      .sort(function (a, b) { return b.c - a.c || b.n - a.n; });
    mine.forEach(function (x) { push(x.n, "오늘 " + x.c + "회"); });
    var mineN = picked.length;
    GA_TOP_NUMS.forEach(function (n) { push(n, "GA4 집계"); });
    var gaN = picked.length - mineN;
    SD.HOT_NUMS.forEach(function (n) { push(n, "편집 추천"); });

    var title, note;
    if (mineN) {
      title = "오늘 많이 누른 TOP 10";
      note = "오늘 이 브라우저에서 누른 횟수 순입니다. 다른 방문자의 클릭은 포함되지 않습니다.";
      if (mineN < picked.length) note += " 나머지는 " + (gaN ? "GA4 집계와 " : "") + "HOT_NUMS 기준 편집 추천으로 채웠습니다.";
    } else if (gaN) {
      title = "인기 TOP 10";
      note = "GA4 클릭 집계" + (GA_TOP_PERIOD ? "(" + GA_TOP_PERIOD + ")" : "") + " 기준입니다." +
        (gaN < picked.length ? " 나머지는 HOT_NUMS 기준 편집 추천입니다." : "");
    } else {
      title = "추천 TOP 10";
      note = "HOT_NUMS 기준 편집 추천입니다. 인기 순위가 아닙니다.";
    }
    $("sdxTopTitle").textContent = title;
    $("sdxTopNote").textContent = note + " 가격·재고는 판매처에서 확인해 주세요.";
    var ol = $("sdxTopList");
    ol.innerHTML = "";
    picked.forEach(function (x, i) { ol.appendChild(railItem(byN[x.n], i + 1, "#" + x.n + " · " + x.why)); });
  }
  $("sdxRecentClear").addEventListener("click", function () {
    del("sd_recent"); renderRecent();
    $("sdxTopTitle").setAttribute("tabindex", "-1");
    $("sdxTopTitle").focus({ preventScroll: true });
    announce("최근 본 상품을 지웠습니다.");
  });

  var last = { n: null, at: 0 }, redraw = null;
  function record(n, listName) {
    var p = byN[n], now = Date.now();
    if (!p || (last.n === n && now - last.at < 800)) return; // 가장자리 클릭 → a.click() 중복 방지
    last = { n: n, at: now };
    rollDay();
    var list = recentNums().filter(function (x) { return x !== n; });
    list.unshift(n);
    set("sd_recent", JSON.stringify(list.slice(0, MAX_RECENT)));
    set("sd_click_" + n, String((Number(get("sd_click_" + n)) || 0) + 1));
    if (typeof window.gtag === "function") {
      var item = { item_id: String(n), item_name: p.name, item_category: p.cat, affiliation: p.shop };
      var price = SD.priceInfo(p).price;
      if (price != null) item.price = price;
      window.gtag("event", "select_item", { item_list_id: listName, item_list_name: listName, items: [item] });
    }
    // 누른 링크가 이동을 끝내기 전에 DOM을 바꾸지 않도록 늦게 다시 그림
    clearTimeout(redraw);
    redraw = setTimeout(function () { renderRecent(); renderTop(); }, 400);
  }
  // 캡처 단계에서 '읽기만' 함: preventDefault/stopPropagation 없음 → 기존 인앱 링크 핸들러와 충돌 없음
  function onProductClick(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    var t = e.target;
    if (!t || !t.closest || t.closest("button, input, select, textarea, label")) return;
    var box = t.closest("[data-sd-n], .card");
    if (!box) return;
    var n = box.getAttribute("data-sd-n") || box.getAttribute("data-sdx-n");
    var list = t.closest("#hotGrid") ? "hot" : t.closest("#grid") ? "shelf" :
      t.closest("#sdxWish") ? "wishlist" : t.closest("#sdxRecent") ? "recent" :
      t.closest("#sdxTop") ? "top10" : "calculator";
    record(Number(n), list);
  }
  document.addEventListener("click", onProductClick, true);
  document.addEventListener("auxclick", onProductClick, true);

  /* ==========================================================================
     6. 시작
     ========================================================================== */
  var extras = $("sdxExtras"), hot = $("hotSection");
  if (PLACE_NEAR_TOP && hot) {
    hot.parentNode.insertBefore(extras, hot);
    // 검색·카테고리 필터 중에는 '오늘의 추천'처럼 함께 숨김
    var sync = function () { extras.hidden = hot.hidden; };
    new MutationObserver(sync).observe(hot, { attributes: true, attributeFilter: ["hidden"] });
  }
  window.SDX = { decorateCard: decorateCard };
  SD.render();                 // 이미 그려진 카드에 종 버튼 붙이기
  extras.hidden = PLACE_NEAR_TOP && hot ? hot.hidden : false;
  updateCount(); renderPlans(); renderRecent(); renderTop();

  // 다른 탭에서 바뀐 값 반영
  window.addEventListener("storage", function (e) {
    if (!e.key || !/^sd_(fav_|target_|recent|click_)/.test(e.key)) return;
    if (/^sd_(fav_|target_)/.test(e.key)) { SD.render(); updateCount(); if (open && open.root.id === "sdxWish") renderWish(); }
    else { renderRecent(); renderTop(); }
  });
})();
