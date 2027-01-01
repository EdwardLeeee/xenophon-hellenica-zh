"use strict";
// 講義的閱讀控制：各節收合、顯示設定、點術語或註解編號浮出的小視窗、課末的上一課／下一課連結。
// 設定只記在這台裝置的瀏覽器裡（localStorage），各課共用。
// 原始碼是這個檔；reader.js 由它編譯，不要直接改 reader.js：
//   npx -p typescript tsc --strict --target es2020 --lib es2020,dom reader.ts
// 每一課和目錄都在 <head> 裡、style.css 之後載入 reader.js（不加 defer），
// 讓顯示設定在畫面出現之前就生效。人名和術語直接從本課小卡取得。
// 存的是「關掉的項目」：設定面板裡沒勾的那些。
const PREFS_KEY = "history-" + document.documentElement.dataset.book + "-reader-hidden";
// 關掉 = 開頁時各節展開。
const FOLD_KEY = "fold";
// 每一項都可以關掉；勾選 = 顯示。關掉時 <html> 加上 hide-<key>，樣式在 style.css。
const OPTIONS = [
    ["notes", "白話註解（右欄）"],
    ["n", "正文裡的註解編號"],
    ["mark", "螢光標記"],
    ["bold", "粗體強調"],
    ["tags", "一句話標籤"],
    ["grc", "希臘原文"],
    ["en", "英文對照"],
    ["orig", "原註與補註"],
    ["diff", "譯文對照說明"],
];
// ---- 字級、外觀、註解和術語的顯示方式：每一項選一個 ----
const LOOK_KEY = "history-" + document.documentElement.dataset.book + "-reader-look";
const SIZES = [["小", 0.9], ["標準", 1], ["大", 1.15], ["特大", 1.3]];
const THEMES = [["跟系統", "auto"], ["淺色", "light"], ["深色", "dark"]];
const NOTE_MODES = [["直接顯示", "show"], ["點編號才看", "tap"]];
const TERM_MODES = [["點了看", "tap"], ["加寫外文", "write"], ["不標", "none"]];
const DARK = window.matchMedia("(prefers-color-scheme: dark)");
// 讀 localStorage 裡的一份 JSON；沒有、壞掉或瀏覽器不給讀，都當作沒有。
function readStore(key) {
    try {
        return JSON.parse(localStorage.getItem(key) ?? "null");
    }
    catch {
        return null;
    }
}
function writeStore(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    }
    catch {
        // 瀏覽器不讓存就算了，這一頁照樣生效。
    }
}
function loadLook() {
    const raw = (readStore(LOOK_KEY) ?? {});
    const known = (list, v, other) => list.find(([, x]) => x === v)?.[1] ?? other;
    return {
        size: known(SIZES, raw.size, 1),
        theme: known(THEMES, raw.theme, "auto"),
        notes: known(NOTE_MODES, raw.notes, "show"),
        terms: known(TERM_MODES, raw.terms, "tap"),
    };
}
function applyLook(look) {
    const root = document.documentElement;
    root.style.setProperty("--fs", String(look.size));
    root.dataset.theme = look.theme !== "auto" ? look.theme : DARK.matches ? "dark" : "light";
    root.classList.toggle("notes-tap", look.notes === "tap");
    root.classList.toggle("terms-write", look.terms === "write");
    root.classList.toggle("terms-none", look.terms === "none");
    for (const mark of document.querySelectorAll(".term")) {
        mark.tabIndex = look.terms === "none" ? -1 : 0;
        if (look.terms === "none") {
            mark.removeAttribute("role");
            mark.removeAttribute("aria-haspopup");
        }
        else {
            mark.setAttribute("role", "button");
            mark.setAttribute("aria-haspopup", "dialog");
        }
    }
}
function loadOff() {
    const list = readStore(PREFS_KEY);
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
}
function saveOff(off) {
    writeStore(PREFS_KEY, [...off]);
}
function applyHidden(off) {
    const root = document.documentElement;
    for (const [key] of OPTIONS)
        root.classList.toggle("hide-" + key, off.has(key));
}
// ---- 收合 ----
function setOpen(sec, open) {
    const body = sec.querySelector(":scope > .fold-body");
    const btn = sec.querySelector(":scope > h2 > .fold-btn");
    if (!body || !btn)
        return;
    sec.classList.toggle("open", open);
    if (open)
        body.removeAttribute("hidden");
    else
        body.setAttribute("hidden", "until-found"); // 瀏覽器的頁內搜尋仍找得到，找到就展開
    btn.setAttribute("aria-expanded", String(open));
}
// 有 h2 的 section 都可收合：收合時只留標題和緊接在後的「一句話」。
function buildFolds(startClosed) {
    let n = 0;
    for (const sec of document.querySelectorAll("section")) {
        const h2 = sec.firstElementChild;
        if (!(h2 instanceof HTMLHeadingElement) || h2.tagName !== "H2")
            continue;
        const gist = h2.nextElementSibling;
        const keepUntil = gist && gist.classList.contains("gist") ? gist : h2;
        const body = document.createElement("div");
        body.className = "fold-body";
        body.id = "fold-" + ++n;
        while (keepUntil.nextSibling)
            body.appendChild(keepUntil.nextSibling);
        sec.appendChild(body);
        body.addEventListener("beforematch", () => setOpen(sec, true));
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fold-btn";
        btn.setAttribute("aria-controls", body.id);
        while (h2.firstChild)
            btn.appendChild(h2.firstChild);
        h2.appendChild(btn);
        btn.addEventListener("click", () => setOpen(sec, !sec.classList.contains("open")));
        sec.classList.add("fold");
        setOpen(sec, !startClosed);
    }
    document.documentElement.classList.remove("fold-pending");
}
// 全部展開或收合，並讓讀者正在讀的那一節留在原位，畫面不跳走。
function setAllOpen(open) {
    const navBottom = document.querySelector("nav.toc")?.getBoundingClientRect().bottom ?? 0;
    const secs = [...document.querySelectorAll("section.fold")];
    const current = secs.filter((s) => s.getBoundingClientRect().top <= navBottom + 1).pop();
    const h2 = current?.querySelector(":scope > h2");
    const before = h2?.getBoundingClientRect().top;
    for (const sec of secs)
        setOpen(sec, open);
    if (h2 && before !== undefined) {
        // 收合時，標題若已捲出畫面，就把標題放回頂端。
        const want = open ? before : Math.max(before, navBottom);
        window.scrollBy({ top: h2.getBoundingClientRect().top - want, behavior: "instant" });
    }
}
// 連到收合區裡的錨點（目錄、本章地圖、註解編號、別課的連結）時，先展開那一節。
function reveal(id, scroll) {
    const target = document.getElementById(id);
    if (!target)
        return;
    for (let root = target; root; root = root.parentElement) {
        if (root instanceof HTMLDetailsElement)
            root.open = true;
    }
    const sec = target.closest("section.fold");
    if (sec && !sec.classList.contains("open"))
        setOpen(sec, true);
    if (scroll)
        target.scrollIntoView({ behavior: "instant" }); // 頁面設了 smooth，載入時的平滑捲動會被打斷
}
function idFromHash(hash) {
    try {
        return decodeURIComponent(hash.slice(1));
    }
    catch {
        return hash.slice(1);
    }
}
function wireAnchors() {
    document.addEventListener("click", (e) => {
        const a = e.target?.closest('a[href^="#"]');
        if (a)
            reveal(idFromHash(a.hash), false); // 展開後交給瀏覽器照常捲動
    }, true);
    window.addEventListener("hashchange", () => reveal(idFromHash(location.hash), true));
    if (location.hash)
        reveal(idFromHash(location.hash), true);
}
// ---- 顯示設定 ----
// 打開的面板不超過 bar 下方剩下的畫面；在頁首時導覽列還沒黏到頂端，位置比較低。
function fitPanel(panel, bar, most = 1) {
    const fit = () => {
        if (panel.hidden)
            return;
        const room = window.innerHeight - bar.getBoundingClientRect().bottom - 20;
        panel.style.maxHeight = Math.max(240, Math.min(room, window.innerHeight * most)) + "px";
    };
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return fit;
}
// 一排互斥的按鈕，選中的那顆 aria-pressed="true"。
function segment(name, choices, current, pick) {
    const row = document.createElement("div");
    row.className = "seg";
    const title = document.createElement("span");
    title.textContent = name;
    const group = document.createElement("div");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", name);
    for (const [label, value] of choices) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.setAttribute("aria-pressed", String(value === current));
        b.addEventListener("click", () => {
            for (const x of group.children)
                x.setAttribute("aria-pressed", String(x === b));
            pick(value);
        });
        group.appendChild(b);
    }
    row.append(title, group);
    return row;
}
// 放在課文的導覽列；名詞對照表沒有導覽列，放在頁首，只留字級和深淺色。
function buildPrefs(off, look) {
    const lesson = document.querySelector("nav.toc");
    const toc = lesson ?? document.querySelector("header.top");
    if (!toc)
        return;
    const wrap = document.createElement("div");
    wrap.className = "prefs";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "prefs-btn";
    btn.textContent = "顯示設定";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "prefs-panel");
    const panel = document.createElement("div");
    panel.className = "prefs-panel";
    panel.id = "prefs-panel";
    panel.hidden = true;
    const change = (part) => {
        Object.assign(look, part);
        applyLook(look);
        writeStore(LOOK_KEY, look);
    };
    panel.append(segment("字級", SIZES, look.size, (size) => change({ size })), segment("外觀", THEMES, look.theme, (theme) => change({ theme })));
    if (lesson) {
        panel.append(segment("註解", NOTE_MODES, look.notes, (notes) => change({ notes })), segment("名詞", TERM_MODES, look.terms, (terms) => change({ terms })), document.createElement("hr"));
        buildLessonPrefs(panel, off);
    }
    const fit = fitPanel(panel, wrap);
    const show = (open) => {
        panel.hidden = !open;
        btn.setAttribute("aria-expanded", String(open));
        fit();
    };
    btn.addEventListener("click", () => show(panel.hidden !== false));
    document.addEventListener("click", (e) => {
        if (!panel.hidden && !wrap.contains(e.target))
            show(false);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !panel.hidden) {
            show(false);
            btn.focus();
        }
    });
    wrap.append(btn, panel);
    toc.appendChild(wrap);
}
// 只有課文才有的設定：收合，和每一項要不要顯示。
function buildLessonPrefs(panel, off) {
    const foldRow = document.createElement("label");
    const foldBox = document.createElement("input");
    foldBox.type = "checkbox";
    foldBox.checked = !off.has(FOLD_KEY);
    foldBox.addEventListener("change", () => {
        if (foldBox.checked)
            off.delete(FOLD_KEY);
        else
            off.add(FOLD_KEY);
        saveOff(off);
    });
    foldRow.append(foldBox, "開頁時各節收合");
    const allRow = document.createElement("div");
    allRow.className = "prefs-all";
    for (const [label, open] of [["全部展開", true], ["全部收合", false]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.addEventListener("click", () => setAllOpen(open));
        allRow.appendChild(b);
    }
    panel.append(foldRow, allRow, document.createElement("hr"));
    const boxes = new Map();
    const syncDisabled = () => {
        const n = boxes.get("n");
        if (n)
            n.disabled = off.has("notes"); // 註解欄關掉時，編號跟著隱藏
    };
    for (const [key, label] of OPTIONS) {
        const controls = { mark: ".src mark", tags: ".gist", grc: "details.grc", en: "details.en", orig: ".fn-orig", diff: ".diff", notes: ".nt", n: ".nt" };
        if (controls[key] && !document.querySelector(controls[key]))
            continue;
        const row = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !off.has(key);
        box.addEventListener("change", () => {
            if (box.checked)
                off.delete(key);
            else
                off.add(key);
            applyHidden(off);
            saveOff(off);
            syncDisabled();
        });
        boxes.set(key, box);
        row.append(box, label);
        panel.appendChild(row);
    }
    syncDisabled();
}
// ---- 本課目錄：導覽列的完整標題太長，收成一顆按鈕，點開才列出 ----
// 窄螢幕一律收起。寬螢幕在頁首整排列出，往下讀、導覽列黏到頂端之後才收起（nav.toc 加上 stuck）。
// 和 style.css 的窄螢幕規則同一個界線。
const NARROW = window.matchMedia("(max-width:860px)");
// 正在讀的那一節：開頭已經越過「閱讀線」的最後一節。閱讀線放在導覽列下方可見區域的三分之一處，
// 剛從目錄跳過去（標題停在導覽列下方一點）時也算在那一節。
function currentSection() {
    const navBottom = document.querySelector("nav.toc")?.getBoundingClientRect().bottom ?? 0;
    const line = navBottom + (window.innerHeight - navBottom) / 3;
    return [...document.querySelectorAll("section")]
        .filter((s) => s.getBoundingClientRect().top <= line)
        .pop();
}
// 跳到錨點時要讓出的高度（style.css 裡跳轉目標的 scroll-margin-top）：導覽列高度改變時跟著變。
// 寬螢幕在頁首整排展開的高度不算：一跳進正文，導覽列就收起了。
function trackNavHeight() {
    const nav = document.querySelector("nav.toc");
    if (!nav)
        return;
    const sync = () => {
        if (!NARROW.matches && !nav.classList.contains("stuck"))
            return;
        document.documentElement.style.setProperty("--nav-h", Math.ceil(nav.getBoundingClientRect().height) + "px");
    };
    sync();
    if (typeof ResizeObserver !== "undefined")
        new ResizeObserver(sync).observe(nav);
}
function buildToc() {
    const nav = document.querySelector("nav.toc");
    if (!nav)
        return;
    const links = [...nav.querySelectorAll(":scope > a[href]")];
    if (links.length === 0)
        return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toc-btn";
    btn.textContent = "本課目錄";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "toc-panel");
    const panel = document.createElement("div");
    panel.className = "toc-panel";
    panel.id = "toc-panel";
    panel.hidden = true;
    for (const a of links)
        panel.appendChild(a.cloneNode(true));
    const fit = fitPanel(panel, nav, 0.7);
    const show = (open) => {
        if (open) {
            // 標出正在讀的那一節
            const cur = currentSection();
            for (const a of panel.querySelectorAll("a")) {
                const sec = document.getElementById(idFromHash(a.hash))?.closest("section");
                const here = !!cur && sec === cur;
                a.classList.toggle("cur", here);
                if (here)
                    a.setAttribute("aria-current", "location");
                else
                    a.removeAttribute("aria-current");
            }
        }
        panel.hidden = !open;
        btn.setAttribute("aria-expanded", String(open));
        fit();
    };
    btn.addEventListener("click", () => show(panel.hidden !== false));
    panel.addEventListener("click", (e) => {
        if (e.target?.closest("a"))
            show(false); // 跳過去之後收起清單
    });
    document.addEventListener("click", (e) => {
        if (!panel.hidden && !btn.contains(e.target) && !panel.contains(e.target))
            show(false);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !panel.hidden) {
            show(false);
            btn.focus();
        }
    });
    nav.prepend(btn);
    nav.appendChild(panel);
    // 寬螢幕：導覽列黏到頂端就收起，捲回頁首再整排展開。
    // mark 留在導覽列原本的位置，它碰到畫面頂端時導覽列就黏住了。
    // 收起後少掉的高度由 spacer 補回來，正文位置不動，畫面不會跳。
    // 不能改用導覽列的下邊距來補：它會和下一塊的上邊距合併，正文還是會移動，導覽列就在界線上反覆收起又展開。
    const mark = document.createElement("div");
    nav.before(mark);
    const spacer = document.createElement("div");
    nav.after(spacer);
    const setStuck = (stuck) => {
        if (stuck === nav.classList.contains("stuck"))
            return;
        if (stuck) {
            const full = nav.getBoundingClientRect().height;
            nav.classList.add("stuck");
            spacer.style.height = full - nav.getBoundingClientRect().height + "px";
        }
        else {
            show(false);
            nav.classList.remove("stuck");
            spacer.style.height = "";
        }
    };
    const update = () => setStuck(!NARROW.matches && mark.getBoundingClientRect().top <= 0);
    update();
    window.addEventListener("scroll", update, { passive: true });
    // 換了寬度，整排的行數可能不同，補回的高度要重算；清單開著就讓它繼續開著。
    let width = window.innerWidth;
    window.addEventListener("resize", () => {
        if (window.innerWidth === width)
            return;
        width = window.innerWidth;
        const wasOpen = !panel.hidden;
        setStuck(false);
        update();
        if (wasOpen && (NARROW.matches || nav.classList.contains("stuck")))
            show(true);
    });
}
// ---- 浮出的小視窗：點術語看解釋，點註解編號看註解 ----
// 寬螢幕開在點的位置旁邊；窄螢幕固定在畫面底部，正文留在原地。
function el(tag, className = "", ...children) {
    const node = document.createElement(tag);
    if (className)
        node.className = className;
    node.append(...children);
    return node;
}
function buildPeek() {
    const title = el("div", "peek-title");
    const shut = el("button", "peek-close", "×");
    shut.type = "button";
    shut.setAttribute("aria-label", "關閉");
    const body = el("div", "peek-body");
    const box = el("div", "peek", el("div", "peek-head", title, shut), body);
    box.hidden = true;
    box.tabIndex = -1;
    box.setAttribute("role", "dialog");
    document.body.appendChild(box);
    let from;
    const close = () => {
        if (box.hidden)
            return;
        const inside = box.contains(document.activeElement);
        box.hidden = true;
        from?.classList.remove("on");
        if (inside)
            from?.focus({ preventScroll: true }); // 鍵盤使用者回到剛才點的地方
        from = undefined;
    };
    const place = () => {
        if (!from || box.hidden)
            return;
        const a = from.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        if (NARROW.matches) {
            // 視窗在底部：點的字若會被蓋住，就把頁面往上推到剛好露出來
            const hidden = a.bottom + 16 - (window.innerHeight - b.height);
            if (hidden > 0)
                window.scrollBy({ top: hidden, behavior: "smooth" });
            return;
        }
        const below = a.bottom + 8 + b.height <= window.innerHeight;
        const top = below || a.top < b.height + 8 ? a.bottom + 8 : a.top - b.height - 8;
        const left = Math.max(12, Math.min(a.left, document.documentElement.clientWidth - b.width - 12));
        box.style.setProperty("--x", left + window.scrollX + "px");
        box.style.setProperty("--y", top + window.scrollY + "px");
    };
    const open = (target, heading, content) => {
        if (from === target)
            return close(); // 再點一次就收起
        from?.classList.remove("on");
        from = target;
        target.classList.add("on");
        title.textContent = heading;
        box.setAttribute("aria-label", heading);
        body.replaceChildren(...content);
        body.scrollTop = 0;
        box.hidden = false;
        place();
        box.focus({ preventScroll: true });
    };
    shut.addEventListener("click", close);
    document.addEventListener("click", (e) => {
        const t = e.target;
        if (box.hidden || !document.contains(t))
            return;
        if (box.contains(t) ? t.closest("a") : !from?.contains(t))
            close(); // 點旁邊，或點了小視窗裡的連結
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape")
            close();
    });
    // 手機：在標題列往下滑也能關
    let startY = 0;
    box.addEventListener("touchstart", (e) => { startY = e.touches[0].clientY; }, { passive: true });
    box.addEventListener("touchend", (e) => {
        if (NARROW.matches && body.scrollTop <= 0 && e.changedTouches[0].clientY - startY > 60)
            close();
    }, { passive: true });
    NARROW.addEventListener("change", close);
    return open;
}
// 只配對本課的人物與名詞。帝王、將領常與前人同名，跨課查找交給對照表。
function buildTerms(openPeek) {
    const cards = new Map();
    const ambiguous = new Set();
    for (const card of document.querySelectorAll(".card[id]")) {
        const name = card.querySelector("b")?.textContent ?? "";
        for (const alias of name.split(/[、；／]/)) {
            const key = alias.replace(/（[^）]*）$/u, "").trim();
            if (key.length < 2 || !/\p{Script=Han}/u.test(key))
                continue;
            if (cards.has(key) && cards.get(key) !== card)
                ambiguous.add(key);
            cards.set(key, card);
        }
    }
    for (const name of ambiguous)
        cards.delete(name);
    const keys = [...cards.keys()].sort((a, b) => b.length - a.length);
    if (!keys.length)
        return;
    const pattern = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gu");
    for (const section of document.querySelectorAll("section")) {
        const seen = new Set();
        for (const src of section.querySelectorAll(".src")) {
            const walk = document.createTreeWalker(src, NodeFilter.SHOW_TEXT);
            const nodes = [];
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                if (!n.parentElement?.closest("a,button,sup,.sn,.la,svg,.fns,.term,code"))
                    nodes.push(n);
            }
            for (const n of nodes) {
                const frag = document.createDocumentFragment();
                let pos = 0;
                for (const hit of n.data.matchAll(pattern)) {
                    const word = hit[0];
                    if (seen.has(word))
                        continue;
                    seen.add(word);
                    const card = cards.get(word);
                    const name = el("span", "term", word);
                    frag.append(n.data.slice(pos, hit.index), name);
                    const orig = card.querySelector(".o")?.textContent;
                    if (orig && !/[、；／]/.test(card.querySelector("b").textContent ?? "")) {
                        frag.append(el("span", "term-en", "（" + orig + "）"));
                    }
                    pos = hit.index + word.length;
                }
                if (pos) {
                    frag.append(n.data.slice(pos));
                    n.replaceWith(frag);
                }
            }
        }
    }
    const show = (target) => {
        const key = target.textContent ?? "";
        const card = cards.get(key);
        if (!card || target.tabIndex < 0)
            return;
        const words = el("p", "peek-words");
        for (const span of card.querySelectorAll(".o, .gk"))
            words.append(span.cloneNode(true));
        const source = el("a", "", "本課小卡");
        source.href = "#" + card.id;
        const all = el("a", "", "查全書");
        all.href = "名詞對照表.html?q=" + encodeURIComponent(key);
        const body = [...card.querySelectorAll("p")].map((p) => p.cloneNode(true));
        openPeek(target, card.querySelector("b")?.textContent ?? key, [words, ...body, el("p", "peek-more", source, all)]);
    };
    document.addEventListener("click", (e) => {
        const target = e.target.closest(".term");
        if (target)
            show(target);
    });
    document.addEventListener("keydown", (e) => {
        const target = e.target.closest?.(".term");
        if (!target || target.tabIndex < 0 || !["Enter", " "].includes(e.key))
            return;
        e.preventDefault();
        show(target);
    });
}
// 讓原地圖留在原位，另在可捲動的對話框查看等比例放大的副本。
function buildMaps() {
    const maps = document.querySelectorAll("figure.gmapbox svg.gmap");
    if (!maps.length || typeof HTMLDialogElement === "undefined")
        return;
    const dialog = el("dialog", "atlas");
    if (!dialog.showModal)
        return;
    const title = el("strong", "atlas-title");
    const closer = el("button", "", "關閉");
    const smaller = el("button", "", "縮小");
    const larger = el("button", "", "放大");
    const area = el("div", "atlas-view");
    const controls = el("div", "atlas-bar", title, smaller, larger, closer);
    dialog.append(controls, area);
    document.body.append(dialog);
    let width = 0, minWidth = 0;
    const resize = (next) => {
        const x = (area.scrollLeft + area.clientWidth / 2) / Math.max(1, width);
        const y = (area.scrollTop + area.clientHeight / 2) / Math.max(1, width);
        width = Math.max(minWidth, Math.min(next, minWidth * 5));
        area.firstElementChild.style.width = width + "px";
        area.scrollLeft = x * width - area.clientWidth / 2;
        area.scrollTop = y * width - area.clientHeight / 2;
        smaller.disabled = width <= minWidth;
        larger.disabled = width >= minWidth * 5;
    };
    larger.onclick = () => resize(width * 1.4);
    smaller.onclick = () => resize(width / 1.4);
    closer.onclick = () => dialog.close();
    dialog.addEventListener("close", () => area.replaceChildren());
    for (const map of maps) {
        const launch = el("button", "zoom", "放大地圖");
        launch.setAttribute("aria-haspopup", "dialog");
        const open = () => {
            title.textContent = map.getAttribute("aria-label") || "地圖";
            dialog.setAttribute("aria-label", title.textContent);
            const copy = map.cloneNode(true);
            copy.removeAttribute("id");
            for (const node of copy.querySelectorAll("[id]"))
                node.removeAttribute("id");
            area.replaceChildren(copy);
            dialog.showModal();
            minWidth = area.clientWidth;
            width = minWidth;
            resize(Math.max(minWidth, map.viewBox.baseVal.width * 1.45));
            area.scrollTop = 0;
            area.scrollLeft = (width - minWidth) / 2;
            closer.focus();
        };
        launch.onclick = open;
        map.addEventListener("click", open);
        map.after(launch);
    }
}
// 註解編號：寬螢幕的註解就在右邊，標亮它、必要時才捲動；
// 窄螢幕，或設定成「點編號才看」時，在小視窗裡看，正文不動。
function buildNotes(openPeek) {
    const copy = (note) => {
        const inner = note.classList.contains("nt") ? note.lastElementChild ?? note : note;
        const box = inner.cloneNode(true);
        box.removeAttribute("id");
        box.classList.add("peek-text");
        for (const x of box.querySelectorAll("[id]"))
            x.removeAttribute("id");
        return [box];
    };
    // 作者原註與編者補註有獨立的方括號編號，點開時不離開所在段落。
    document.addEventListener("click", (e) => {
        const num = e.target.closest('sup.g a[href^="#"]');
        const note = num && document.getElementById(idFromHash(num.hash));
        if (!num || !note)
            return;
        e.preventDefault();
        openPeek(num, note.classList.contains("ed") ? "編者補註" : "原註", copy(note));
    });
    const inPeek = () => NARROW.matches || document.documentElement.classList.contains("notes-tap");
    document.addEventListener("click", (e) => {
        const num = e.target.closest('a.n[href^="#"]');
        const note = num && document.getElementById(idFromHash(num.hash));
        if (!num || !note)
            return;
        if (inPeek()) {
            e.preventDefault();
            openPeek(num, /^\d+$/.test(num.textContent ?? "") ? `註解 ${num.textContent}` : num.textContent ?? "", copy(note));
            return;
        }
        e.preventDefault();
        note.scrollIntoView({ block: "nearest", behavior: "smooth" });
        note.classList.remove("hit");
        requestAnimationFrame(() => note.classList.add("hit"));
    });
    document.addEventListener("animationend", (e) => e.target.classList.remove("hit"));
    // 整條都在講英譯差異的註解：關掉「英譯校對」時，連同正文裡的編號一起收起
    for (const note of document.querySelectorAll(".nt")) {
        const parts = [...note.querySelectorAll("p")];
        if (!parts.length || !parts.every((p) => p.querySelector(":scope > .diff")))
            continue;
        note.classList.add("diff-only");
        if (note.id)
            document.querySelector(`a.n[href="#${note.id}"]`)?.classList.add("diff-only");
    }
    const linked = new Set([...document.querySelectorAll("a.n")].map(a => idFromHash(a.hash)));
    // 沒有編號的補充註解：「點編號才看」時，在那一段的最後放一顆按鈕
    for (const row of document.querySelectorAll(".row")) {
        const extra = [...row.querySelectorAll(".nt")].filter((n) => !linked.has(n.id));
        const last = row.querySelector(".src > p:not(.fn-orig):last-of-type, .src > blockquote:last-child > p:last-child") ?? row.querySelector(".src");
        if (extra.length === 0 || !last)
            continue;
        const btn = el("button", "n-more", "＋補充");
        btn.type = "button";
        btn.addEventListener("click", () => openPeek(btn, "補充", extra.flatMap(copy)));
        last.appendChild(btn);
    }
}
// ---- 名詞對照表：輸入什麼，就只留下中、英、德文裡有那個字的列 ----
function buildFind() {
    const input = document.querySelector(".find");
    const none = document.querySelector(".none");
    if (!input || !none)
        return;
    const rows = [...document.querySelectorAll(".glossary tbody tr")];
    const query = new URLSearchParams(location.search).get("q");
    if (query)
        input.value = query;
    const count = document.querySelector(".result-count");
    const normalize = (s) => s.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "").replace(/ς/g, "σ");
    const words = rows.map((r) => normalize([...r.cells].slice(0, 2).map((c) => c.textContent).join(" ")));
    const find = () => {
        const want = normalize(input.value.trim());
        rows.forEach((r, i) => { r.hidden = !words[i].includes(want); });
        const matches = rows.filter((r) => !r.hidden).length;
        none.hidden = matches > 0;
        if (count)
            count.textContent = want && matches ? "找到 " + matches + " 張小卡" : "";
    };
    input.addEventListener("input", find);
    find(); // 按上一頁回來時，瀏覽器會留著剛才輸入的字
}
// ---- 課末導覽：複製頁首那一排，放在頁尾之前 ----
function buildEndNav() {
    const nav = document.querySelector("header.top .lessonnav");
    const footer = document.querySelector("footer");
    if (!nav || !footer)
        return;
    const copy = nav.cloneNode(true);
    copy.classList.add("end");
    footer.before(copy);
}
// ---- 啟動 ----
const offPrefs = loadOff();
const look = loadLook();
applyHidden(offPrefs);
applyLook(look);
DARK.addEventListener("change", () => applyLook(look));
// 目錄和名詞對照表在 <html> 上有 data-page；它們沒有要收合的節，也沒有導覽列。
const isLesson = !document.documentElement.dataset.page;
if (isLesson) {
    if (!offPrefs.has(FOLD_KEY))
        document.documentElement.classList.add("fold-pending");
    document.documentElement.classList.add("toc-js");
}
document.addEventListener("DOMContentLoaded", () => {
    if (!isLesson) {
        if (document.documentElement.dataset.page === "terms" || document.documentElement.dataset.page === "index") {
            buildPrefs(offPrefs, look);
            buildFind();
        }
        return;
    }
    buildFolds(!offPrefs.has(FOLD_KEY));
    buildToc();
    trackNavHeight();
    buildEndNav();
    const openPeek = buildPeek();
    buildTerms(openPeek);
    buildNotes(openPeek);
    buildMaps();
    buildPrefs(offPrefs, look);
    applyLook(look); // 頁面內容出現之後再套一次，術語才能用鍵盤選到
    wireAnchors();
});

/* Five-book library | generated by build.py */
window.ReadingBooks=[{"slug":"xenophon-hellenica-zh","name":"希臘史","author":"色諾芬","count":47,"lessons":[[0,"00-導論.html","導論：開讀之前（色諾芬、伯羅奔尼撒戰爭、全書地圖）"],[1,"01-卷1-第1章.html","卷一（一） 接續修昔底德：阿拜多斯與庫濟庫斯兩場海戰（1.1.1–1.1.37，前 411–410 年）"],[2,"02-卷1-第2章-第3章.html","卷一（二） 特拉敘洛斯敗於以弗所；卡爾西頓的協議與拜占庭的陷落（1.2.1–1.3.22，前 409–408 年）"],[3,"03-卷1-第4章-第5章.html","卷一（三） 居魯士南下、阿爾基比亞德斯回到雅典、諾提昂之敗（1.4.1–1.5.21，前 407–406 年）"],[4,"04-卷1-第6章.html","卷一（四） 卡利克拉提達斯：不向蠻族低頭的艦隊統帥；阿吉紐西海戰（1.6.1–1.6.38，前 406 年）"],[5,"05-卷1-第7章.html","卷一（五） 打贏了海戰的將軍們被處死：阿吉紐西審判（1.7.1–1.7.35，前 406 年）"],[6,"06-卷2-第1章.html","卷二（一） 呂山德歸來；羊河之戰，雅典艦隊覆滅（2.1.1–2.1.32，前 406–405 年）"],[7,"07-卷2-第2章.html","卷二（二） 「那一夜沒有一個人睡覺」：雅典被圍與投降（2.2.1–2.2.24，前 405–404 年）"],[8,"08-卷2-第3章之一.html","卷二（三） 三十人：從清除告密者到為錢殺人（2.3.1–2.3.23，前 404 年）"],[9,"09-卷2-第3章之二.html","卷二（四） 「高底靴」：特拉門尼斯受審與處死（2.3.24–2.3.56，前 404/3 年冬）"],[10,"10-卷2-第4章之一.html","卷二（五） 費勒與穆尼基亞：流亡者打回來，克里提亞斯戰死（2.4.1–2.4.23，前 404/3 年冬至前 403 年春）"],[11,"11-卷2-第4章之二.html","卷二（六） 斯巴達的兩條路線；雅典的和解與大赦（2.4.24–2.4.43，前 403–401 年）"],[12,"12-卷3-第1章.html","卷三（一） 斯巴達出兵亞洲：提布隆、德居利達斯與女總督瑪妮亞（3.1.1–3.1.28，前 401–399 年）"],[13,"13-卷3-第2章.html","卷三（二） 德居利達斯的休戰與橫牆；斯巴達懲罰埃利斯（3.2.1–3.2.31，前 399–397 年）"],[14,"14-卷3-第3章.html","卷三（三） 「跛腳的王權」：阿格西勞斯即位；基納東的陰謀（3.3.1–3.3.11，前 400–399 年前後）"],[15,"15-卷3-第4章.html","卷三（四） 阿格西勞斯在亞洲：與呂山德決裂、「戰爭的工坊」、提薩斐尼之死（3.4.1–3.4.29，前 396–395 年）"],[16,"16-卷3-第5章.html","卷三（五） 波斯的黃金、底比斯使節的演說、呂山德戰死哈利亞爾托斯（3.5.1–3.5.25，前 395 年）"],[17,"17-卷4-第1章.html","卷四（一） 在法那巴佐斯的土地上：一樁婚事、一場搶奪、草地上的會面（4.1.1–4.1.41，前 395–394 年）"],[18,"18-卷4-第2章.html","卷四（二） 阿格西勞斯被召回；提莫拉奧斯的胡蜂窩；尼米亞河之戰（4.2.1–4.2.23，前 394 年）"],[19,"19-卷4-第3章.html","卷四（三） 阿格西勞斯回師：色薩利騎兵戰、克尼多斯的壞消息、科羅尼亞之戰（4.3.1–4.3.23，前 394 年）"],[20,"20-卷4-第4章.html","卷四（四） 科林斯：節日裡的屠殺、長牆內的血戰、伊菲克拉特斯的輕盾兵（4.4.1–4.4.19，前 393–391 年）"],[21,"21-卷4-第5章.html","卷四（五） 佩萊昂的勝利與勒凱昂軍團的覆滅（4.5.1–4.5.19，前 390 年）"],[22,"22-卷4-第6章-第7章.html","卷四（六、七） 阿格西勞斯征阿卡納尼亞；阿格西波利斯不理「神聖月份」攻打阿哥斯（4.6.1–4.7.7，前 389–388 年）"],[23,"23-卷4-第8章之一.html","卷四（八之一） 海上的戰爭：德居利達斯守赫勒斯滂、科農重修雅典長牆、安塔爾基達斯初次議和（4.8.1–4.8.19，前 394–391 年）"],[24,"24-卷4-第8章之二.html","卷四（八之二） 羅德島之爭、特拉敘布洛斯之死、阿納克西比烏斯戰死（4.8.20–4.8.39，前 391–389 年）"],[25,"25-卷5-第1章之一.html","卷五（一之一） 埃伊納島的海上戰爭；特列烏提亞斯夜襲比雷埃夫斯（5.1.1–5.1.24，前 389–388 年）"],[26,"26-卷5-第1章之二.html","卷五（一之二） 安塔爾基達斯控制海上；大王和約（5.1.25–5.1.36，前 387–386 年）"],[27,"27-卷5-第2章之一.html","卷五（二之一） 曼提尼亞被拆成村落；弗利烏斯的流亡者；奧林索斯問題（5.2.1–5.2.24，前 386–383 年）"],[28,"28-卷5-第2章之二.html","卷五（二之二） 弗伊比達斯佔領底比斯衛城；特列烏提亞斯在奧林索斯城下（5.2.25–5.2.43，前 383–382 年）"],[29,"29-卷5-第3章.html","卷五（三） 特列烏提亞斯戰死；弗利烏斯圍城；奧林索斯求和；斯巴達的頂峰（5.3.1–5.3.27，前 381–379 年）"],[30,"30-卷5-第4章之一.html","卷五（四之一） 七個流亡者解放底比斯；克列翁布羅托斯的冬季出兵（5.4.1–5.4.18，前 379–378 年）"],[31,"31-卷5-第4章之二.html","卷五（四之二） 斯福德里亞斯夜襲比雷埃夫斯；父子之間的審判；阿格西勞斯第一次進攻底比斯（5.4.19–5.4.41，前 378 年）"],[32,"32-卷5-第4章之三.html","卷五（四之三） 弗伊比達斯戰死；阿格西勞斯第二次出兵；雅典海軍重返海上（5.4.42–5.4.66，前 378–375 年）"],[33,"33-卷6-第1章.html","卷六（一） 波呂達馬斯到斯巴達求援；費賴的伊阿宋成為色薩利的統帥（6.1.1–6.1.19，前 375–374 年）"],[34,"34-卷6-第2章.html","卷六（二） 短暫的和約；姆納西波斯圍攻克基拉戰死；伊菲克拉特斯一邊趕路一邊練兵（6.2.1–6.2.39，前 374–372 年）"],[35,"35-卷6-第3章.html","卷六（三） 雅典疏遠底比斯；斯巴達和會上的三篇演說；底比斯被排除在和約之外（6.3.1–6.3.20，前 371 年）"],[36,"36-卷6-第4章之一.html","卷六（四之一） 克列翁布羅托斯進攻底比斯；留克特拉之戰；斯巴達聽到噩耗（6.4.1–6.4.19，前 371 年）"],[37,"37-卷6-第4章之二.html","卷六（四之二） 雅典冷待報捷使者；伊阿宋促成休戰；斯巴達殘軍夜撤；伊阿宋遇刺與費賴家族的相殘（6.4.20–6.4.37，前 371–358 年）"],[38,"38-卷6-第5章之一.html","卷六（五之一） 雅典和會；曼提尼亞重建城牆；鐵該亞內鬥；阿格西勞斯冬季進軍阿卡迪亞（6.5.1–6.5.21，前 371–370 年）"],[39,"39-卷6-第5章之二.html","卷六（五之二） 底比斯大軍入侵拉科尼亞；雅典大會辯論；伊菲克拉特斯出兵（6.5.22–6.5.52，前 370–369 年冬）"],[40,"40-卷7-第1章之一.html","卷七（一之一） 雅典與斯巴達結盟；普羅克勒斯與克菲索多托斯論領導權（7.1.1–7.1.14，前 369 年）"],[41,"41-卷7-第1章之二.html","卷七（一之二） 底比斯人突破奧涅昂山；狄奧尼修斯的援軍；呂科墨德斯與阿卡迪亞人；德爾菲和會；無淚之戰（7.1.15–7.1.32，前 369–368 年）"],[42,"42-卷7-第1章之三.html","卷七（一之三） 佩洛皮達斯與國王的詔令；底比斯會議失敗；伊巴密濃達與亞該亞；西錫安的歐夫隆（7.1.33–7.1.46，前 367 年）"],[43,"43-卷7-第2章.html","卷七（二） 小城弗利烏斯的忠誠：援救斯巴達、守住衛城、在饑荒中苦撐（7.2.1–7.2.23，前 370–366 年）"],[44,"44-卷7-第3章-第4章之一.html","卷七（三） 歐夫隆在底比斯遇刺、凶手的辯護、奧羅波斯、雅典與阿卡迪亞結盟、科林斯和弗利烏斯議和（7.3.1–7.4.11，前 366 年）"],[45,"45-卷7-第4章之二.html","卷七（四） 阿卡迪亞與埃利斯之戰：克羅姆諾斯、奧林匹亞聖域之戰、聖庫的錢與鐵該亞事件（7.4.12–7.4.40，前 365–363 年）"],[46,"46-卷7-第5章.html","卷七（五） 伊巴密濃達最後一次出征：夜襲斯巴達、曼提尼亞城外的騎兵戰、曼提尼亞之戰與全書結尾（7.5.1–7.5.27，前 362 年）"]]}];
// 五書共用閱讀器。閱讀紀錄和筆記只保存在此瀏覽器。
(() => {
"use strict";
const books=window.ReadingBooks, root=document.documentElement;
if (!books) return;
const home=new URL('../../schopenhauer-fourfold-root-zh/library/',document.currentScript.src), base=new URL('../../',home);
const qs=(s,p=document)=>p.querySelector(s), all=(s,p=document)=>[...p.querySelectorAll(s)];
const book=books.find(b=>location.pathname.includes('/'+b.slug+'/'));
const library=root.dataset.page==='library';
if (!book&&!library) return;
const filename=decodeURIComponent(location.pathname.split('/').pop());
const idx=book?.lessons.findIndex(x=>x[1]===filename);
const prefix='study:1:';
const id=book?.slug+'/'+idx;
const storageWarning=()=>toast('瀏覽器無法儲存，請確認儲存空間及隱私設定。');
function read(key,fallback) {
  try {return JSON.parse(localStorage.getItem(prefix+key))??fallback} catch{return fallback}
}
function save(key,value) {
  try {localStorage.setItem(prefix+key,JSON.stringify(value));return true} catch {storageWarning();return false}
}
const historyList=()=>read('visits',[]);
const annotations=()=>read('notes',[]);
const cfg=read('look',{});
const node=(tag,cl='',...children)=>{
 const e=document.createElement(tag);if(cl)e.className=cl;
 e.append(...children.filter(c=>c!=null));return e;
};
const link=(content,url,cl='')=>{const e=node('a',cl,content);e.href=url;return e};
const button=(content,click,cl='')=>{const b=node('button',cl,content);b.type='button';b.onclick=click;return b};
const paths={book:"M2 4 Q7 2 12 6 Q17 2 22 4 V20 Q17 18 12 22 Q7 18 2 20Z M12 6V22",search:"M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10 M15 15L22 22",bookmark:"M5 3H19V22L12 17L5 22Z",note:"M13 4H3V21H20V12 M8 16L9 12L19 2L22 5L12 15Z",list:"M3 5H21M3 12H21M3 19H21",close:"M5 5L19 19M5 19L19 5",pin:"M12 22Q-2 7 12 2Q26 7 12 22 M15 9A3 3 0 1 0 9 9A3 3 0 1 0 15 9",arrow:"M9 5L16 12L9 19"};
function icon(name){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','sketch');
 svg.setAttribute('aria-hidden','true');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);
 svg.append(path);return svg
}
function named(e,t){e.setAttribute('aria-label',t);e.title=t;return e}
function toast(text){
 const m=qs('.study-toast')||node('div','study-toast');
 m.setAttribute('role','status');m.textContent=text;document.body.append(m);
 clearTimeout(m.timer);m.timer=setTimeout(()=>m.remove(),3600)
}
const bookUrl=(b,f='目錄.html')=>new URL(b.slug+'/講義/'+f,base);
const homeUrl=(tab='')=>new URL('index.html'+(tab?'#'+tab:''),home);
const locate=(rec)=>{
 const b=books.find(t=>t.slug===rec.slug),url=bookUrl(b,b.lessons[rec.i][1]);
 url.hash=rec.at||'resume';return url;
};
const entry=(r)=>books.find(b=>b.slug===r.slug);
const info=(r)=>{const b=entry(r);return b.name+'　·　第 '+b.lessons[r.i][0]+' 課'};
function valid(r){return !!(r&&entry(r)?.lessons[r.i])}
function meter(pct){
 const track=node('progress','meter');track.max=100;track.value=pct;
 return named(track,'本課進度 '+pct+'%')
}
function bar(){
 const title=link(icon('book'),homeUrl(),'brand');title.append('我的書房');
 const find=named(link(icon('search'),homeUrl('search'+(!library&&book?'?book='+book.slug:'')),'tool'),'搜尋');
 const display=named(button('Aa',()=>{
  const [body]=modal('顯示設定');body.append(...appearance())
 },'tool type-btn'),'顯示設定');
 return node('div','study-head',title,find,display)
}
function palette(){
 if (cfg.color) root.dataset.theme=cfg.color==='auto'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):cfg.color==='black'?'dark':cfg.color;
 root.classList.toggle('pitch',cfg.color==='black');
 if(cfg.size)root.style.setProperty('--fs',cfg.size);
 root.style.setProperty('--leading',cfg.leading||'2.05');
 root.style.setProperty('--tracking',(cfg.tracking||0)+'em');
 root.style.setProperty('--measure',(cfg.measure||38)+'em');
 root.classList.toggle('immersion',!!cfg.immersive)
}
const tabs=[['','藏書'],['marks','書籤'],['notes','畫線與筆記'],['recent','紀錄']];
function nav(active){
 const n=node('nav','shelf-nav');
 for(const [k,name] of tabs){const a=link(name,homeUrl(k));if(k===active)a.setAttribute('aria-current','page');n.append(a)}
 return n
}
function modal(name){
 const d=node('dialog','study-dialog');const body=node('div','study-body');
 const close=named(button(icon('close'),()=>d.close(),'tool'),'關閉');
 d.append(node('div','panel-title',node('h2','',name),close),body);
 d.setAttribute('aria-label',name);d.onclick=e=>{if(e.target===d)d.close()};
 d.onclose=()=>d.remove();document.body.append(d);d.showModal();
 return [body,d]
}
function headline(text,aside=''){return node('div','headline',node('h1','',text),node('span','dim',aside))}
function askRemove(rec,done){
 const [body,d]=modal(rec.type==='mark'?'移除這個書籤？':'移除這筆畫線和筆記？');
 body.append(node('p','','移除後無法復原。'),node('div','spread',button('取消',()=>d.close(),'ctl'),button('移除',()=>{
   if(save('notes',annotations().filter(x=>x.uid!==rec.uid))){d.close();done()}
 },'ctl primary')))
}
function editor(r,done,editing=false){
 const [body,d]=modal(editing?'編輯筆記':'新增筆記');
 const field=node('textarea','note-field');field.value=r.note||'';field.rows=5;
 field.placeholder='寫下讀到這裡的想法…';named(field,'筆記內容');
 body.append(node('blockquote','quote',r.quote||r.title),field,node('small','dim','只保存在這個瀏覽器'),
 node('div','spread',button('取消',()=>d.close(),'ctl'),button('儲存筆記',()=>{
  const next={...r,note:field.value.trim(),time:Date.now()};
  if(save('notes',[next,...annotations().filter(x=>x.uid!==r.uid)])){d.close();done();toast('筆記已儲存')}
 },'ctl primary')));
 field.focus()
}
function resume(rec) {
 const b=entry(rec), lead=node('div','resume-text',
  node('div','kicker','上次讀到　／　'+b.author),node('h2','',b.name),
  node('div','resume-label','第 '+b.lessons[rec.i][0]+' 課　'+rec.title),
  node('div','progress-info',meter(rec.pct),node('small','dim',rec.pct+'%')));
 return node('div','resume',lead,link('接著讀　→',locate(rec),'ctl primary'))
}
function shelf(main,tab){
 const visits=historyList().filter(valid),ann=annotations().filter(valid);
 if(!tab){
  main.append(headline('藏書','5 部著作　·　742 課'),visits.length?resume(visits[0]):node('p','dim','選一本書開始。下次回來，可以從上次讀到的段落接著讀。'),nav(tab));
  const groups=node('div','shelf-groups');
  for(const [i,title] of ['哲學','歷史'].entries()){
   const section=node('section','shelf-group',node('h2','',title));
   books.forEach((b,k)=>{
    if((k<2)!==(i===0))return;
    const rec=visits.find(r=>r.slug===b.slug);
    const cover=node('span','spine',node('span','',['I','II','III','IV','V'][k]),node('span','sunburst'));
    cover.setAttribute('aria-hidden','true');cover.style.backgroundColor=['#314f4c','#874631','#3f5166','#71403e','#6e6043'][k];
    const detail=b.author+'　·　'+b.count+' 課'+(rec?'　·　讀到第 '+b.lessons[rec.i][0]+' 課':'');
    const a=link(cover,bookUrl(b),'volume');
    a.append(node('span','book-label',node('strong','',b.name),node('small','dim',detail)),icon('arrow'));
    section.append(a)
   });groups.append(section)
  }main.append(groups)
 }else{
  main.append(headline('我的閱讀'),nav(tab));
  const list=tab==='recent'?visits:ann.filter(r=>(r.type==='mark')===(tab==='marks'));
  if(!list.length){
   main.append(node('h2','empty-title',{marks:'還沒有書籤',recent:'尚無閱讀紀錄',notes:'還沒有畫線或筆記'}[tab]),node('p','dim',tab==='marks'?'閱讀時點頁首的書籤圖示，就能把段落存到這裡。':tab==='recent'?'開始閱讀後，這裡會顯示最近讀過的課。':'選取正文後，可以畫線或寫下筆記。'),link('回到藏書',homeUrl(),'ctl'))
  }
  for(const r of list){
   const jump=link(node('small','dim',info(r)),locate(r),'item-hit');
   jump.append(node('strong','',r.quote||r.title));
   if(r.note)jump.append(node('p','',r.note));
   if(tab==='recent')jump.append(meter(r.pct),node('small','dim','本課 '+r.pct+'%　'+new Date(r.time).toLocaleDateString('zh-TW')));
   const actions=node('div','row-actions');
   if(tab==='notes')actions.append(button('編輯',()=>editor(r,renderLibrary,true),'plain'));
   if(tab!=='recent')actions.append(button('移除',()=>askRemove(r,renderLibrary),'plain'));
   else actions.append(link('接著讀',locate(r),'plain'));
   main.append(node('article','saved-item',jump,actions))
  }
 }
 main.append(node('footer','study-foot','閱讀資料只儲存在這個瀏覽器。清除網站資料會移除紀錄、畫線和筆記。'))
}
let generation=0;
function select(label,opts,active){
 const s=named(node('select','ctl'),label);
 for(const [key,name] of opts){s.add(new Option(name,key));if(key===active)s.value=key}
 return s
}
function chunk(url){
 return new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=url;
  const remove=()=>{clearTimeout(timer);s.remove()};
  const timer=setTimeout(()=>{remove();reject(Error('timeout'))},18000);
  s.onload=()=>{remove();Array.isArray(s.payload)?resolve(s.payload):reject(Error('empty'))};
  s.onerror=()=>{remove();reject(Error('load'))};document.head.append(s)
 })
}
const kinds=['課名與章節','正文','註解','小卡','外文','導讀與練習'];
const fold=s=>s.replace(/\s+/gu,' ').trim().toLowerCase();
function search(main,args){
 main.append(headline('搜尋'));
 const q=named(node('input','query'),'搜尋文字');q.type='search';q.maxLength=160;q.value=(args.get('q')||'').slice(0,160);q.placeholder='輸入課名、人名、正文或註解';
 const scope=select('搜尋書籍',[['','全部書籍'],...books.map(b=>[b.slug,b.name])],args.get('book'));
 const type=select('搜尋內容',[['','全部內容'],...kinds.map((s,i)=>[String(i),s])],args.get('kind'));
 const feedback=node('p','feedback');feedback.setAttribute('role','status');
 const results=node('div','hits'),more=node('div','actions'),form=node('form','search-form',node('div','searchbox',q,named(button(icon('search'),null,'tool'),'開始搜尋')),node('div','actions',scope,type));
 qs('button',form).type='submit';main.append(form,feedback,results,more);
 let timer;
 const run=async()=>{
  if(!form.isConnected)return;
  const ticket=++generation;clearTimeout(timer);
  const want=fold(q.value),terms=new URLSearchParams();
  if(scope.value)terms.set('book',scope.value);
  if(type.value)terms.set('kind',type.value);
  if(want)terms.set('q',q.value.trim());
  try{history.replaceState(null,'','#search?'+terms)}catch{/* 部分瀏覽器不允許本機檔案更新網址。 */}
  results.replaceChildren();more.replaceChildren();
  if(!want){feedback.textContent='可搜尋課名、正文、註解、小卡與原文。';return}
  const found=[];let count=0,shown=0,failed=0;
  const show=(limit=shown+35)=>{
   const max=Math.min(found.length,limit);
   while(shown<max){
    const [b,i,sec,kind,str,at]=found[shown++];
    const l=b.lessons[i],url=bookUrl(b,l[1]);
    url.hash='hit='+encodeURIComponent(JSON.stringify([sec,kind,want,str.slice(Math.max(0,at-20),at+want.length+20)]));
    const a=link(node('small','dim',b.name+'　·　第 '+l[0]+' 課　·　'+kinds[kind]),url,'result');
    const snip=node('p','',at>30?'…':'',str.slice(Math.max(0,at-30),at),node('mark','',str.slice(at,at+want.length)),str.slice(at+want.length,at+want.length+53),str.length>at+want.length+53?'…':'');
    a.append(node('strong','',l[2]),snip);results.append(a)
   }
   more.replaceChildren();if(shown<found.length)more.append(button('顯示更多結果',()=>show(),'ctl'))
  };
  feedback.textContent='正在搜尋…';
  const targets=books.filter(b=>!scope.value||scope.value===b.slug);
  const total=targets.reduce((n,b)=>n+b.count,0);
  // 每批只載入三份索引，依卷次顯示結果。換關鍵字後不再排入舊搜尋。
  const files=targets.flatMap(b=>b.chunks.map(([name,size])=>[b,name,size]));
  for(let j=0;j<files.length;j+=3){
   const batch=files.slice(j,j+3).map(([b,name,size])=>
    chunk(new URL(b.slug+'/library-index/'+name,base)).then(data=>[b,size,data],()=>null));
   for(const pending of batch){
   const result=await pending;
   if(generation!==ticket)return;
   if(!result){failed++;continue}
   const [b,size,data]=result;
   for(const [i,rows] of data)for (const [sec,cat,text] of rows){
    if(type.value!==''&&cat!==Number(type.value))continue;
    const at=fold(text).indexOf(want);
    if(at>=0)found.push([b,i,sec,cat,text,at])
   }
   count+=size;
   if(shown<35||(shown<found.length&&!more.childElementCount))show(Math.max(35,shown));
   feedback.textContent='已搜尋 '+count+' / '+total+' 課　·　找到 '+found.length+' 段'
   }
  }
  if(generation!==ticket)return;
  if(!found.length&&!failed)feedback.textContent='找不到符合的內容。試試縮短關鍵詞，或換一種譯名。';
  if(failed){feedback.textContent='有 '+failed+' 份索引未能載入，目前顯示部分結果。';feedback.append(button('再試一次',run,'plain'))}
 };
 form.onsubmit=e=>{e.preventDefault();run()};
 scope.onchange=type.onchange=run;q.oninput=()=>{generation++;clearTimeout(timer);timer=setTimeout(run,410)};
 run();if(!q.value)q.focus()
}
function renderLibrary(){
 generation++;
 const main=qs('#library');main.replaceChildren(bar());
 const [tab,args]=location.hash.slice(1).split('?');if(tab==='search')search(main,new URLSearchParams(args));else shelf(main,tab);
 window.scrollTo(0,0)
}

function openParents(elm){
 for(let p=elm;p;p=p.parentElement){
  if(p.matches('details')) p.open=true;
  if(p.matches('section.fold'))setOpen(p,true)
 }
}
function go(elm,ratio=0,reveal=true){
 if(!elm)return;
 if(reveal)openParents(elm);
 const r=elm.getBoundingClientRect();
 window.scrollBy({top:r.top-82+ratio*r.height,behavior:'instant'});
 elm.classList.remove('found');requestAnimationFrame(()=>elm.classList.add('found'))
}
function accordion(title,...content){
 const summary=node('summary','',title);
 return node('details','chapter',summary,...content)
}
function catalog(){
 const header=qs('header.top'), visits=historyList().filter(r=>r.slug===book.slug&&valid(r));
 const prev=visits[0];const b=bar();
 qs('.prefs',header)?.remove();
 header.before(b);
 qs('h1',header).textContent=book.name;
 qs('.eyebrow',header).textContent=book.author+'　／　全書目錄';
 const box=node('div','actions',link('從第 '+book.lessons[0][0]+' 課開始',bookUrl(book,book.lessons[0][1]),'ctl primary'),link('搜尋全書',homeUrl('search?book='+book.slug),'ctl'),link('名詞對照表','名詞對照表.html','ctl'));
 const oldLinks=qs('.book-links',header);
 const jumps=oldLinks?all('a[href^="#"]',oldLinks):[];
 oldLinks?.remove();header.append(box);
 if(jumps.length)header.after(node('nav','volume-nav',...jumps));
 if(prev)header.append(resume(prev));
 const toggle=button('全部展開',()=>{
  const open=toggle.textContent==='全部展開';
  all('.outline details').forEach(d=>d.open=open);toggle.textContent=open?'全部收合':'全部展開'
 },'plain');
 const menu=node('div','outline',node('div','spread',node('b','dim','各卷與章節'),toggle));
 const how=all('.wrap>section').find(s=>!s.querySelector('div.map'));
 if(how){const d=accordion('怎麼讀');how.before(d);d.append(how)}
 const volumes=all('.wrap>section>h2').filter(h=>h.id!=='toc');
 const anchors=new Map();
 function labelVisit(anchor,rec,isLast){
  qs('.read-state',anchor)?.remove();
  anchor.href=locate(rec);
  anchor.append(node('small','read-state',(isLast?'接著讀':'讀到')+'　'+rec.pct+'%'));
  if(isLast)openParents(anchor)
 }
 let parent=menu;
 for(const item of all('.wrap>section>h2, .wrap>section>h3, .wrap>section>div.map')){
  if(volumes.includes(item)){
   parent=accordion(item.textContent);parent.id=item.id;item.removeAttribute('id');item.remove();menu.append(parent)
  }else if(item.matches('div.map')){
   const heading=item.previousElementSibling;
   if(!heading?.matches('h3'))continue;
   const ch=accordion(heading.textContent,item);ch.id=heading.id;heading.remove();
   parent.append(ch);
   for(const anchor of all('a',item)){
    const n=book.lessons.findIndex(l=>l[1]===decodeURIComponent(anchor.getAttribute('href')));
    const rec=visits.find(r=>r.i===n);
    anchors.set(n,anchor);
    if(rec)labelVisit(anchor,rec,prev===rec)
   }
  }
 }
 if(!prev&&menu.querySelector('details'))menu.querySelector('details').open=true;
 const target=qs('.volume-nav')||header;target.after(menu);
 const toc=qs('#toc');if(toc){toc.removeAttribute('id');menu.id='toc';toc.remove()}
 const jump=()=>{if(location.hash)go(document.getElementById(idFromHash(location.hash)))};
 window.addEventListener('hashchange',jump);jump();
 window.addEventListener('pageshow',e=>{
  if(!e.persisted)return;
  const current=historyList().filter(r=>r.slug===book.slug&&valid(r));
  qs('.resume',header)?.remove();
  if(current.length)header.append(resume(current[0]));
  for(const rec of current)if(anchors.has(rec.i))labelVisit(anchors.get(rec.i),rec,rec===current[0])
 });
 for(const anchor of all('.volume-nav a'))anchor.addEventListener('click',()=>{const d=document.getElementById(anchor.hash.slice(1));if(d)d.open=true})
}
function group(title,values,current,onSelect){
 const choices=node('div','choices');
 const row=node('div','setting',node('strong','',title),choices);
 for(const [name,k] of values){
  const btn=button(name,()=>{
   all('button',choices).forEach(x=>x.setAttribute('aria-pressed',String(x===btn)));onSelect(k)
  });
  btn.setAttribute('aria-pressed',String(current===k));choices.append(btn)
 }
 return row
}
function update(k,v){cfg[k]=v;save('look',cfg);palette()}
function appearance(){
 const sizes=library?[['小',.9],['標準',1],['大',1.15],['特大',1.3]]:SIZES;
 return [
  group('外觀',[['系統','auto'],['淺色','light'],['暖黑','dark'],['純黑','black']],cfg.color??(library?'auto':look.theme),v=>{
   if(!library){look.theme=v==='black'?'dark':v;writeStore(LOOK_KEY,look)}
   update('color',v)
  }),
  group('字級',sizes,cfg.size??(library?1:look.size),v=>{
   if(!library){look.size=v;writeStore(LOOK_KEY,look)}
   update('size',v)
  })
 ]
}
function lessonPage(){
 if(idx<0)return;
 const sections=all('.wrap > section');
 const folders=all('section.fold');
 const before=sections.filter(s=>!s.matches('.fold')&&s.querySelector('h3'));
 const mobile=matchMedia('(max-width:860px)');
 const header=qs('header.top'),nav=qs('nav.toc');
 const first=sections.find(s=>qs('.src',s))||folders[0];
 const number=book.lessons[idx][0];
 const title=book.lessons[idx][2];
 const record=historyList().find(r=>r.id===id);
 const currentMode=()=>read('mode-'+book.slug,'learn');
 const label={read:'純閱讀',learn:'學習',research:'研究'};
 const front=node('div','actions');
 const openText=button('直接讀正文　↓',()=>go(first),'ctl primary');
 const modeBtn=button(label[currentMode()]+'模式  ▾',()=>settings(),'ctl');
 front.append(openText,modeBtn);
 header.append(front);
 const menu=named(button(icon('list'),directory,'tool toc-link'),'本課目錄');
 menu.append('目錄');
 const homeLink=named(link(icon('book'),homeUrl(),'brand'),'書房');homeLink.append(node('span','','我的書房'));
 const crumb=link(book.name+'　／　第 '+number+' 課','目錄.html','crumb');
 const find=named(link(icon('search'),homeUrl('search?book='+book.slug),'tool'),'搜尋全書');
 const bookmark=named(button(icon('bookmark'),bookmarkHere,'tool'),'加入書籤');
 const write=named(button(icon('note'),()=>startNote(),'tool'),'寫筆記');
 const settingsButton=named(button('Aa',()=>settings(),'tool type-btn'),'顯示設定');
 const progress=meter(0);progress.classList.add('read-meter');
 const tools=node('div','reader-tools',homeLink,crumb,menu,find,bookmark,write,settingsButton,progress);
 header.before(tools);nav.hidden=true;
 for(const section of before){
  const heading=qs('h3',section);
  // Keep the glossary a separate action, even while the cards are collapsed.
  const glossary=qs('a.card-index',heading);
  glossary?.remove();
  const d=accordion(glossary?'名詞小卡':heading.textContent);
  const count=all('.card,svg.gmap',section).length;if(count)qs('summary',d).append('　'+count);
  const body=node('div','supplement');
  while(section.firstChild)body.append(section.firstChild);
  section.append(d);d.append(body);
  if(glossary){
   section.classList.add('with-index');
   section.append(glossary)
  }else heading.classList.add('in-supplement')
 }
 const intro=all('section>.chapter');
 function directory(){
  const [body,d]=modal('本課目錄');
  const current=position().sec;
  const own=new Set();
  for(const a of all(':scope > a',nav)){
   const href=a.getAttribute('href');
   if(!href||own.has(href))continue;
   own.add(href);
   if(href.startsWith('#')){
    const t=document.getElementById(decodeURIComponent(href.slice(1)));
    if(!t)continue;
    const dest=t.matches('section')?qs(':scope>.chapter',t)||t:t;
    const b=button(a.textContent,()=>{d.close();go(dest)},'dir-item');
    if(sections[current]===t.closest('section'))b.setAttribute('aria-current','true');
    body.append(b)
   }else body.append(link(a.textContent,href,'dir-item'))
  }
  if(!own.has('目錄.html'))body.append(link('全書目錄','目錄.html','dir-item'));
  if(!own.has('名詞對照表.html'))body.append(link('名詞對照表','名詞對照表.html','dir-item'))
 }
 const originalLook=readStore(LOOK_KEY);
 let defaultMobile=!originalLook?.notes&&read('mode-'+book.slug,'')==='';
 function applyMode(mode,manual){
  if(manual){
   save('mode-'+book.slug,mode);defaultMobile=false;
   for(const key of ['n','notes','en','grc','mark','diff','orig'])offPrefs.delete(key);
   if(mode==='read')for(const key of ['en','grc','mark','diff','orig'])offPrefs.add(key);
   look.terms=mode==='research'?'write':'tap';
   look.notes=mode==='read'||(mode==='learn'&&mobile.matches)?'tap':'show';
   saveOff(offPrefs);writeStore(LOOK_KEY,look);
   applyHidden(offPrefs);
   for(const d of all('details.en,details.grc'))d.open=mode==='research';
   for(const section of folders)setOpen(section,true);
   for(const d of intro)d.open=mode!=='read'&&!!qs('.gmapbox,.tl,table.flow',d);
   modeBtn.textContent=label[mode]+'模式  ▾';
  }else if(defaultMobile)look.notes=mobile.matches?'tap':'show';
  applyLook(look);palette()
 }
 applyMode(currentMode(),false);
 mobile.addEventListener('change',()=>{if(defaultMobile)applyMode(currentMode(),false)});
 if(currentMode()==='research')all('details.en,details.grc').forEach(d=>d.open=true);
 if(currentMode()!=='learn'&&!record)folders.forEach(s=>setOpen(s,true));
 function settings(){
  const [body,d]=modal('顯示設定');
  const control=(text,list,key,fallback)=>group(text,list,cfg[key]??fallback,v=>update(key,v));
  const immersive=button(cfg.immersive?'關閉':'開啟',()=>{
   update('immersive',!cfg.immersive);immersive.textContent=cfg.immersive?'關閉':'開啟';
   tools.classList.remove('tucked')
  },'ctl');
  body.append(group('閱讀模式',[['純閱讀','read'],['學習','learn'],['研究','research']],currentMode(),v=>applyMode(v,true)),
    ...appearance(),
    control('行距',[['緊密',1.75],['標準',2.05],['寬鬆',2.35]],'leading',2.05),
    control('字距',[['標準',0],['稍寬',.045],['寬',.09]],'tracking',0),
    control('正文寬度',[['窄',30],['標準',38],['寬',48]],'measure',38),
    node('div','spread',node('span','','沉浸閱讀'),immersive),
    button('更多顯示選項　›',()=>{d.close();advanced()},'dir-item'))
 }
 function advanced(){
  const [body,d]=modal('進階顯示設定');
  const persist=()=>{writeStore(LOOK_KEY,look);applyLook(look);palette()};
  body.append(group('註解',NOTE_MODES,look.notes,v=>{defaultMobile=false;look.notes=v;persist()}),
   group('名詞',TERM_MODES,look.terms,v=>{look.terms=v;persist()}));
  buildLessonPrefs(body,offPrefs);
  body.append(button('返回顯示設定',()=>{d.close();settings()},'plain'))
 }
 // 每段依課文順序編號。畫線由文字範圍重建，不寫入原始講義。
 const blocks=all('.wrap section :is(.src p,.notes .nt,.card,.box p,.gist,.en p,.grc p,.box li,.quiz p)').filter(e=>!e.closest('.card,.nt')||e.matches('.card,.nt'));
 blocks.forEach((el,n)=>el.dataset.block=n);
 const textNodes=(p)=>{
  const it=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);const out=[];
  for(let t=it.nextNode();t;t=it.nextNode())if(!t.parentElement.closest('button,.term-en,.n,.g,.sn,.k,.sref'))out.push(t);
  return out
 };
 const plain=p=>textNodes(p).map(n=>n.data).join('');
 function position(){
  const y=Math.min(window.innerHeight*.3,170);let active,sec=0;
  for(const [j,s] of sections.entries())if(s.getBoundingClientRect().top<=y)sec=j;
  for(const p of all('[data-block]',sections[sec])){
   const r=p.getBoundingClientRect();
   if(r.height&&r.bottom>80&&r.top<=y){active=p;break}
  }
  const r=(active||sections[sec]).getBoundingClientRect();
  const range=Math.max(1,root.scrollHeight-window.innerHeight);
  const pct=Math.min(100,Math.max(0,Math.round(scrollY/range*100)));
  const label=qs('h2,h3',sections[sec])?.textContent||title;
  return {slug:book.slug,id,i:idx,sec,block:active?+active.dataset.block:null,ratio:Math.min(1,Math.max(0,(82-r.top)/(r.height||1))),pct,title:label,time:Date.now()}
 }
 let timer,lastY=scrollY,touched=false,frame=0;
 const visit=()=>{
  if(!touched&&record)return;
  const here=position();
  const open=folders.map(s=>s.classList.contains('open'));
  const extras=all('section details:not(.prefs)').map(d=>d.open);
  save('state-'+id,{open,extras});save('visits',[here,...historyList().filter(r=>r.id!==id)].slice(0,742))
 };
 function updateProgress(){
  frame=0;
  const pct=Math.max(0,Math.min(100,Math.round(100*scrollY/Math.max(1,root.scrollHeight-innerHeight))));
  progress.value=pct;progress.setAttribute('aria-label','本課進度 '+pct+'%');
  if(Math.abs(scrollY-lastY)>7){
   tools.classList.toggle('tucked',!!cfg.immersive&&!draft&&scrollY>160&&scrollY>lastY&&!tools.contains(document.activeElement));lastY=scrollY
  }
 }
 function changed(){
  touched=true;clearTimeout(timer);timer=setTimeout(visit,480);
  if(!frame)frame=requestAnimationFrame(updateProgress)
 }
 window.addEventListener('scroll',changed,{passive:true});window.addEventListener('resize',updateProgress);
 document.addEventListener('click',e=>{if(e.target.closest('.fold-btn,summary,.setting,.prefs-all'))changed()});
 window.addEventListener('pagehide',()=>{clearTimeout(timer);visit()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)visit()});
 const unique=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const notes=()=>annotations().filter(x=>x.id===id);
 function markRecord(type,at){const r=position();return {...r,uid:unique(),at,type}}
 function bookmarkHere(){
  const r=markRecord('mark','');
  const old=notes().find(a=>a.type==='mark'&&a.sec===r.sec&&a.block===r.block);
  r.at='anchor='+r.uid;
  if(!old&&!save('notes',[r,...annotations()]))return;
  const [body,d]=modal(old?'這裡已有書籤':'已加入書籤');
  body.append(node('p','',info(r)),node('strong','',r.title),
   node('div','actions',link('查看書籤',homeUrl('marks'),'plain'),button('移除書籤',()=>{d.close();askRemove(old||r,()=>toast('已移除書籤'))},'plain')))
 }
 let draft,choosing=false,releaseTimer;
 const actions=node('div','writing-choice',button('畫線',()=>{
   if(!draft)return;
   if(save('notes',[draft,...annotations()])){draw();toast('已畫線');dismiss()}
  },'ctl primary'),button('寫筆記',()=>{if(draft)startNote()},'ctl'),button('取消',dismiss,'plain'));
 actions.setAttribute('role','group');actions.setAttribute('aria-label','選取文字');
 actions.hidden=true;tools.append(actions);
 function setDraft(value){
  draft=value;
  actions.hidden=!value;
  tools.classList.toggle('selecting',!!value);
  if(value)tools.classList.remove('tucked')
 }
 function dismiss(){
  clearTimeout(releaseTimer);choosing=false;
  setDraft(null);window.getSelection()?.removeAllRanges()
 }
 function startNote(){
  const r=draft||markRecord('note','');r.at='anchor='+r.uid;r.type='note';
  dismiss();editor(r,draw)
 }
 function selected(){
  const s=window.getSelection();
  if(!s||s.isCollapsed||!s.rangeCount)return;
  const range=s.getRangeAt(0);
  const get=n=>(n.nodeType===1?n:n.parentElement)?.closest('[data-block]');
  const p=get(range.startContainer),q=get(range.endContainer);if(!p||!q)return;
  const start=+p.dataset.block,end=+q.dataset.block;
  if(end<start)return;
  const selections=[];
  for(let j=start;j<=end;j++){
   const el=blocks[j];if(!el.getClientRects().length)continue;
   let a=0,b=0,offset=0,found=false;
   for(const t of textNodes(el)){
    if(range.intersectsNode(t)){
     if(!found)a=offset+(range.startContainer===t?range.startOffset:0);
     b=offset+(range.endContainer===t?range.endOffset:t.length);found=true
    }
    offset+=t.length
   }
   const quote=plain(el).slice(a,b);
   if(quote.trim())selections.push({j,a,b,quote})
  }
  if(!selections.length)return;
  const line=markRecord('line','');
  return {...line,at:'anchor='+line.uid,block:selections[0].j,sec:sections.indexOf(p.closest('section')),
   selections,quote:selections.map(r=>r.quote).join(' ')}
 }
 function syncSelection(){
  if(!choosing&&!qs('dialog[open]'))setDraft(selected())
 }
 // Safari may collapse the range between pressing a toolbar button and its click.
 actions.addEventListener('pointerdown',e=>{
  if(!e.target.closest('button'))return;
  clearTimeout(releaseTimer);choosing=true
 });
 actions.addEventListener('mousedown',e=>e.preventDefault());
 function release(){
  if(!choosing)return;
  clearTimeout(releaseTimer);
  releaseTimer=setTimeout(()=>{choosing=false;syncSelection()},400)
 }
 window.addEventListener('pointerup',release,true);
 window.addEventListener('pointercancel',release,true);
 document.addEventListener('selectionchange',syncSelection);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&draft)dismiss()});
 function draw(){
  for(const m of all('mark.personal'))m.replaceWith(...m.childNodes);
  for(const r of notes()){
   for(const piece of r.selections||[]){
    const el=blocks[piece.j];
    if(!el||plain(el).slice(piece.a,piece.b)!==piece.quote)continue;
    let off=0;
    for(const t of textNodes(el)){
     const a=Math.max(0,piece.a-off),b=Math.min(t.length,piece.b-off);off+=t.length;
     if(a>=b)continue;
     const range=document.createRange();range.setStart(t,a);range.setEnd(t,b);
     const m=node('mark','personal');m.dataset.uid=r.uid;range.surroundContents(m)
    }
   }
  }
 }
 document.addEventListener('click',e=>{
  const m=e.target.closest('mark.personal');if(!m||!window.getSelection()?.isCollapsed)return;
  const r=notes().find(a=>a.uid===m.dataset.uid);if(!r)return;
  e.preventDefault();e.stopPropagation();const [body,d]=modal(r.note?'我的筆記':'我的畫線');
  body.append(node('blockquote','quote',r.quote),node('p','',r.note||''),node('div','actions',
   button('編輯筆記',()=>{d.close();editor(r,draw,true)},'plain'),button('移除',()=>{d.close();askRemove(r,draw)},'plain')))
 },true);
 draw();

 // 地圖連結只採用本課 SVG 真的標出的地名，遇到同名則讓讀者選地圖。
 const maps=all('.gmapbox').filter(g=>qs('svg.gmap',g)&&qs('.zoom',g));
 const mapnames=new Map();
 maps.forEach((g,j)=>{
  for(const t of all('text.lab',g)){
   const k=t.textContent.trim();
   if(k.length<2)continue;
   if(!mapnames.has(k))mapnames.set(k,[]);
   if(!mapnames.get(k).includes(j))mapnames.get(k).push(j)
  }
 });
 const showPlace=(k,j)=>{
  const g=maps[j];qs('.zoom',g).click();
  const area=qs('.atlas-view'), t=all('.atlas-view text.lab').find(x=>x.textContent.trim()===k);
  if(!area||!t)return;
  t.classList.add('place-hit');
  const rect=t.getBoundingClientRect(),r=area.getBoundingClientRect();
  area.scrollLeft+=rect.left-r.left+rect.width/2-area.clientWidth/2;
  area.scrollTop+=rect.top-r.top+rect.height/2-area.clientHeight/2
 };
 const seenPlaces=new Set();
 for(const p of all('.src p:not(.fn-orig)')){
  const text=plain(p);
  const names=[...mapnames.keys()].filter(k=>!seenPlaces.has(k)&&text.includes(k)).sort((a,b)=>b.length-a.length);
  if(!names.length)continue;
  const group=node('div','place-links');
  for(const k of names){
   if(names.some(n=>n!==k&&n.includes(k)))continue;
   seenPlaces.add(k);
   const ids=mapnames.get(k);
   const open=()=>{
    if(ids.length===1)return showPlace(k,ids[0]);
    const [content,d]=modal(k+'　·　選擇地圖');
    for(const j of ids)content.append(button('地圖 '+(j+1)+'　'+(qs('svg',maps[j]).getAttribute('aria-label')||'').slice(0,40),()=>{d.close();showPlace(k,j)},'dir-item'))
   };
   const c=button(icon('pin'),open,'plain');c.append(k);group.append(c)
  }
  p.after(group)
 }
 const hitSelectors=['h2,h3,h4','.src p,.src li,.src tr,.src pre,.src .titlepage','.nt,.fn-orig','.card','.en p,.grc p,.en li,.en tr,.en pre,.en summary,.grc summary','.gist,p,li,summary,tr,figcaption,pre'];
 function showBlock(target){
  if(!target)return;
  const row=target.closest('.row');
  if(row&&target.closest('.nt'))row.classList.add('reveal-note');
  for(const parent of [target,...parents(target)])if(parent.matches('.fns,.en,.grc,.fn-orig,.nt,.diff-only,.eg'))parent.classList.add('reveal-hit')
 }
 function* parents(target){for(let n=target.parentElement;n;n=n.parentElement)yield n}
 function route(){
  const hash=location.hash.slice(1);
  if(hash.startsWith('hit=')){
   let values;try{values=JSON.parse(decodeURIComponent(hash.slice(4)))}catch{return}
   if(!Array.isArray(values))return;
   const [sec,kind,term,sample]=values;
   if(!Number.isInteger(sec)||!Number.isInteger(kind)||!hitSelectors[kind]||typeof term!=='string'||typeof sample!=='string')return;
   if(sec===-1){go(header);return}
   const s=sections[sec];if(!s)return;
   const possible=all(hitSelectors[kind],s);
   let target=possible.find(p=>fold(plain(p)).includes(fold(sample)))||possible.find(p=>fold(plain(p)).includes(fold(term)))||s;
   if(target.classList.contains('in-supplement'))target=target.closest('details');
   showBlock(target);go(target);target.classList.add('search-match')
  }else if(hash==='resume'||hash.startsWith('anchor=')){
   const r=hash==='resume'?historyList().find(t=>t.id===id):notes().find(a=>a.at===hash);
   if(!r)return;
   if(hash==='resume'){
    const state=read('state-'+id,{});
    folders.forEach((s,j)=>{if(typeof state.open?.[j]==='boolean')setOpen(s,state.open[j])});
    all('section details:not(.prefs)').forEach((d,j)=>{if(typeof state.extras?.[j]==='boolean')d.open=state.extras[j]})
   }
   const target=all('mark.personal').find(x=>x.dataset.uid===r.uid)||blocks[r.block]||sections[r.sec];
   showBlock(target);
   if(hash==='resume'&&r.pct===0&&r.block==null&&r.sec===0)window.scrollTo(0,0);
   else go(target,hash==='resume'?r.ratio:0,hash!=='resume'||r.block!=null)
  }else if(hash){
   let t;try{t=document.getElementById(decodeURIComponent(hash))}catch{return}
   if(t){showBlock(t);go(qs(':scope > .chapter',t)||t)}
  }
 }
 if(record&&!location.hash)front.prepend(link('接著讀　'+record.pct+'%',locate(record),'ctl'));
 document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]');if(!a)return;
  const t=document.getElementById(a.hash.slice(1));
  if(t&&t.closest('.chapter'))openParents(t)
 },true);
 window.addEventListener('hashchange',route);
 window.addEventListener('pageshow',e=>{if(e.persisted)draw()});
 route();updateProgress();
 if(!record)visit()
}
function start(){
 root.classList.add('study');
 window.addEventListener('pageshow',e=>{if(e.persisted){Object.assign(cfg,read('look',{}));palette()}});
 if(library){
  if(!cfg.color)cfg.color='auto';
  renderLibrary();window.addEventListener('hashchange',renderLibrary);
  window.addEventListener('pageshow',e=>{if(e.persisted&&!location.hash.startsWith('#search'))renderLibrary()})
 }else if(root.dataset.page==='index')catalog();
 else if(root.dataset.page==='terms'){
  qs('header.top .prefs')?.remove();qs('header.top').before(bar())
 }
 else lessonPage();
 palette();
 matchMedia('(prefers-color-scheme: dark)').addEventListener('change',palette)
}
document.addEventListener('DOMContentLoaded',start,{once:true})
})();
