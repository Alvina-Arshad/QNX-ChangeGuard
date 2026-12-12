/* QNX ChangeGuard codelab: turns the rendered tutorial (docs/CODELAB.md) into one lesson per view.
   No server, no tracking: progress is kept in this browser's localStorage only. Without JavaScript the
   page stays a single readable document. */
(function () {
  "use strict";
  var content = document.getElementById("content");
  if (!content) return;
  document.body.classList.add("js");

  // Estimated minutes per lesson (0 = reference material). Lesson ids are the heading ids Jekyll generates.
  var MINUTES = {
    "overview": 2, "learning-objectives": 3,
    "part-1-slm-fundamentals": 6, "part-2-session-and-stateless-dependencies": 5,
    "part-3-install-changeguard": 6, "part-4-exercise-compare-two-configurations": 6,
    "part-5-exercise-predict-restart-impact": 6, "part-6-run-a-real-experiment-on-qnx-80": 45,
    "part-7-experimental-discoveries": 6, "part-8-refining-the-prediction-model": 5,
    "part-9-independent-holdout-validation": 5, "part-10-cicd-integration": 5,
    "part-11-knowledge-check": 4, "part-12-final-challenge": 5, "troubleshooting": 0, "references": 0
  };
  var MERGE_INTO_PREVIOUS = { "prerequisites": true }; // "Learning objectives" + "Prerequisites" = one lesson
  var TITLES = { "overview": "Overview", "learning-objectives": "Before you start" };

  // Answer options for Part 11. The explanation shown after answering is the tutorial's own answer text.
  var QUIZ = [
    { options: ["It keeps running: only cg_a restarts.",
                "It is stopped before cg_a stops, and started again after cg_a is ready.",
                "It restarts only if the command uses -s.",
                "It is stopped and stays stopped."], answer: 1 },
    { options: ["Every component in the configuration.",
                "The component whose dependency changed, and its dependents.",
                "None: slm reads its configuration at startup.",
                "Only components with session dependencies."], answer: 2 },
    { options: ["Because their outcome depends on a point the documentation leaves open.",
                "Because the XML for those components could not be parsed.",
                "Because the runtime evidence for them was inconclusive.",
                "Because ChangeGuard samples a random subset of paths."], answer: 0 },
    { options: ["E2 was run only once, so it could be noise.",
                "One configuration on one target cannot establish a rule, and the documentation supports both readings.",
                "The -s option is not documented for slmctl restart.",
                "A new model version must always agree with the previous one."], answer: 1 },
    { options: ["Yes: zero wrong predictions on 30 runs proves it.",
                "Yes: every condition was repeated three times.",
                "No: it was derived from those runs; only predictions frozen before runs on an unseen configuration test it.",
                "No: models can only be validated on physical hardware."], answer: 2 },
    { options: ["It makes slm start the services faster.",
                "slmctl requires a custom path for every command.",
                "It runs a private SLM instance with its own control path, so the system's own services under /dev/slm are never touched.",
                "It switches slm into debug mode."], answer: 2 }
  ];

  var STORE = "changeguard.codelab.done.v1";
  var done = {};
  try { (JSON.parse(localStorage.getItem(STORE) || "[]") || []).forEach(function (id) { done[id] = true; }); } catch (e) { done = {}; }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(Object.keys(done))); } catch (e) { /* private mode */ } }

  // ---- 1. Split the article into lessons at each <h2>.
  var nodes = Array.prototype.slice.call(content.childNodes);
  var lessons = [];
  var cur = { id: "overview", nodes: [] };
  lessons.push(cur);
  nodes.forEach(function (n) {
    if (n.nodeType === 1 && n.tagName === "H2" && !MERGE_INTO_PREVIOUS[n.id]) {
      cur = { id: n.id, nodes: [] };
      lessons.push(cur);
    }
    cur.nodes.push(n);
  });
  lessons.forEach(function (l, i) {
    var sec = document.createElement("section");
    sec.className = "lesson";
    sec.id = "lesson-" + l.id;
    sec.setAttribute("aria-labelledby", l.id === "overview" ? "lesson-title-overview" : l.id);
    l.nodes.forEach(function (n) { sec.appendChild(n); });
    content.appendChild(sec);
    l.el = sec;
    l.index = i;
    var h = sec.querySelector("h2, h1");
    if (l.id === "overview" && h) h.id = h.id || "lesson-title-overview";
    if (l.id === "overview" && h && !h.id) h.id = "lesson-title-overview";
    l.title = TITLES[l.id] || (h ? h.textContent.replace(/^Part \d+:\s*/, "") : l.id);
    l.part = (h && /^Part (\d+)/.exec(h.textContent) || [])[1];
    l.minutes = MINUTES[l.id] != null ? MINUTES[l.id] : 5;
  });
  var overviewH1 = lessons[0].el.querySelector("h1");
  if (overviewH1) lessons[0].el.setAttribute("aria-labelledby", overviewH1.id || (overviewH1.id = "lesson-title-overview"));

  // The in-page contents list is replaced by the lesson navigation.
  Array.prototype.forEach.call(lessons[0].el.querySelectorAll("p"), function (p) {
    if (p.textContent.trim() === "Contents" && p.nextElementSibling && p.nextElementSibling.tagName === "UL") {
      p.nextElementSibling.remove();
      p.remove();
    }
  });

  // ---- 2. Lesson labels (host only / QNX target required / reading) from the tutorial's own label lines.
  lessons.forEach(function (l) {
    var q = l.el.querySelector("blockquote");
    var kind = null, text = "";
    if (q) {
      text = q.textContent.trim();
      if (/^🖥/.test(text)) kind = "host";
      else if (/^🎯/.test(text)) kind = "target";
      else if (/^📖/.test(text)) kind = "read";
    }
    if (kind) {
      q.className = "lesson-label " + kind;
      q.setAttribute("role", "note");
    }
    if (!kind && l.minutes === 0) kind = "ref";
    l.kind = kind;
    var head = document.createElement("div");
    head.className = "step-head";
    head.innerHTML = "<span>Lesson " + (l.index + 1) + " of " + lessons.length + "</span>";
    if (l.minutes) head.appendChild(chip("time", "⏱ " + l.minutes + " min"));
    if (kind) head.appendChild(chip(kind, kindLabel(kind)));
    var h = l.el.querySelector("h1, h2");
    l.el.insertBefore(head, h || l.el.firstChild);
  });
  function kindLabel(k) {
    return { host: "Host only", target: "QNX target required", read: "Reading", ref: "Reference" }[k];
  }
  function chip(cls, text) {
    var s = document.createElement("span");
    s.className = "chip " + cls;
    s.textContent = text;
    return s;
  }

  // ---- 3. Code blocks: language tag and copy button.
  var LANG = { sh: "Shell", text: "Output", xml: "XML", c: "C", yaml: "YAML", bat: "Command Prompt" };
  Array.prototype.forEach.call(content.querySelectorAll("div.highlighter-rouge"), function (block) {
    var m = /language-(\w+)/.exec(block.className);
    var lang = m ? m[1] : "";
    var bar = document.createElement("div");
    bar.className = "code-head";
    var name = document.createElement("span");
    name.textContent = LANG[lang] || lang || "Code";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy " + (LANG[lang] || "code") + " to clipboard");
    btn.addEventListener("click", function () {
      var code = block.querySelector("code");
      var text = code ? code.textContent.replace(/\n$/, "") : "";
      copy(text).then(function () {
        btn.textContent = "Copied";
        btn.classList.add("copied");
        setTimeout(function () { btn.textContent = "Copy"; btn.classList.remove("copied"); }, 1600);
      }, function () { btn.textContent = "Select and copy"; });
    });
    bar.appendChild(name);
    bar.appendChild(btn);
    block.insertBefore(bar, block.firstChild);
    block.classList.add("has-head");
  });
  function buildDemo(host) {
    var N = {
      cg_hub: [320, 46, "cg_hub", "target"], cg_sess_a: [180, 140, "cg_sess_a"], cg_stl_a: [460, 140, "cg_stl_a"],
      cg_sess_b: [95, 238, "cg_sess_b"], cg_sess_stl: [265, 238, "cg_sess_stl"], cg_stl_sess: [460, 238, "cg_stl_sess"],
      cg_control: [590, 46, "cg_control"]
    };
    var E = [["cg_sess_a", "cg_hub", "session"], ["cg_sess_b", "cg_sess_a", "session"], ["cg_sess_stl", "cg_sess_a", "stateless"],
             ["cg_stl_a", "cg_hub", "stateless"], ["cg_stl_sess", "cg_stl_a", "session"]];
    var RUNS = {
      plain: { id: "E5a", cmd: 'slmctl "restart cg_hub"', down: ["cg_sess_a", "cg_sess_b"],
        text: "Only the session chain restarted: cg_sess_a and cg_sess_b. Propagation stopped at both stateless edges: cg_sess_stl, cg_stl_a and cg_stl_sess (behind cg_stl_a) kept running, as did the control." },
      s: { id: "E5b", cmd: 'slmctl "restart -s cg_hub"', down: ["cg_sess_a", "cg_sess_b", "cg_sess_stl", "cg_stl_a", "cg_stl_sess"],
        text: "With -s, the stateless edges propagated too: all five dependents restarted, including cg_stl_sess behind a stateless edge. Only the control, with no dependency, kept running." }
    };
    var svgNS = "http://www.w3.org/2000/svg";
    var wrap = document.createElement("div");
    wrap.className = "dd";
    var toggle = document.createElement("div");
    toggle.className = "dd-toggle";
    toggle.setAttribute("role", "radiogroup");
    toggle.setAttribute("aria-label", "Command");
    var svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 680 290");
    svg.setAttribute("role", "img");
    var defs = document.createElementNS(svgNS, "defs");
    defs.innerHTML = '<marker id="dd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="dd-head"/></marker>';
    svg.appendChild(defs);
    E.forEach(function (e) {
      var a = N[e[0]], b = N[e[1]];
      var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy);
      var ux = dx / len, uy = dy / len;
      var line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", a[0] + ux * 30); line.setAttribute("y1", a[1] + uy * 24);
      line.setAttribute("x2", b[0] - ux * 30); line.setAttribute("y2", b[1] - uy * 24);
      line.setAttribute("class", "dd-edge " + e[2]);
      line.setAttribute("marker-end", "url(#dd-arrow)");
      svg.appendChild(line);
      var t = document.createElementNS(svgNS, "text");
      t.setAttribute("x", (a[0] + b[0]) / 2 + (dx > 0 ? -8 : 8));
      t.setAttribute("y", (a[1] + b[1]) / 2 - 4);
      t.setAttribute("text-anchor", dx > 0 ? "end" : "start");
      t.setAttribute("class", "dd-elabel");
      t.textContent = e[2];
      svg.appendChild(t);
    });
    var nodes = {};
    Object.keys(N).forEach(function (k) {
      var n = N[k];
      var g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "dd-node" + (n[3] ? " target" : ""));
      var r = document.createElementNS(svgNS, "rect");
      r.setAttribute("x", n[0] - 62); r.setAttribute("y", n[1] - 22); r.setAttribute("width", 124); r.setAttribute("height", 44); r.setAttribute("rx", 9);
      var t = document.createElementNS(svgNS, "text");
      t.setAttribute("x", n[0]); t.setAttribute("y", n[1] - 3); t.setAttribute("text-anchor", "middle"); t.setAttribute("class", "dd-name");
      t.textContent = n[2];
      var st = document.createElementNS(svgNS, "text");
      st.setAttribute("x", n[0]); st.setAttribute("y", n[1] + 13); st.setAttribute("text-anchor", "middle"); st.setAttribute("class", "dd-state");
      g.appendChild(r); g.appendChild(t); g.appendChild(st);
      svg.appendChild(g);
      nodes[k] = { g: g, st: st };
    });
    var legend = document.createElement("div");
    legend.className = "dd-legend";
    legend.innerHTML = '<span><i class="sw restarted"></i>restarted</span><span><i class="sw running"></i>kept running</span>' +
      '<span><i class="ln session"></i>session</span><span><i class="ln stateless"></i>stateless</span>' +
      "<span>Arrows point from a dependent to its prerequisite.</span>";
    var caption = document.createElement("p");
    caption.className = "dd-caption";
    caption.setAttribute("aria-live", "polite");
    var buttons = {};
    ["plain", "s"].forEach(function (key) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.className = "dd-btn";
      b.innerHTML = "<code></code><small></small>";
      b.querySelector("code").textContent = RUNS[key].cmd;
      b.querySelector("small").textContent = RUNS[key].id + " · 3 runs";
      b.addEventListener("click", function () { set(key); });
      toggle.appendChild(b);
      buttons[key] = b;
    });
    function set(key) {
      var run = RUNS[key];
      Object.keys(buttons).forEach(function (k) { buttons[k].setAttribute("aria-checked", String(k === key)); });
      Object.keys(nodes).forEach(function (k) {
        var down = k === "cg_hub" || run.down.indexOf(k) >= 0;
        nodes[k].g.setAttribute("data-state", down ? "restarted" : "running");
        nodes[k].st.textContent = k === "cg_hub" ? "restarted (target)" : down ? "restarted" : "kept running";
      });
      svg.setAttribute("aria-label", run.cmd + ": " + run.text);
      caption.innerHTML = "<strong>" + run.id + " observed:</strong> ";
      caption.appendChild(document.createTextNode(run.text));
    }
    var note = host.querySelector("p");
    var table = host.querySelector("table");
    wrap.appendChild(toggle);
    var figure = document.createElement("div");
    figure.className = "dd-figure";
    figure.appendChild(svg);
    wrap.appendChild(figure);
    var hint = document.createElement("p");
    hint.className = "dd-hint";
    hint.textContent = "Scroll the diagram sideways to see every service, or open the table below.";
    wrap.appendChild(hint);
    wrap.appendChild(legend);
    wrap.appendChild(caption);
    host.innerHTML = "";
    var badge = document.createElement("div");
    badge.className = "dd-badge";
    badge.textContent = "Observed on our tested QNX 8.0 target · not universal QNX behaviour";
    host.appendChild(badge);
    host.appendChild(wrap);
    if (note) { note.className = "dd-note"; host.appendChild(note); }
    if (table) {
      var d = document.createElement("details");
      d.className = "dd-table";
      d.innerHTML = "<summary>Observed results as a table</summary>";
      d.appendChild(table);
      host.appendChild(d);
    }
    set("plain");
  }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
      if (ok) resolve(); else reject(new Error("copy failed"));
    });
  }

  // ---- 4. Screenshots: figure with caption, click to enlarge.
  var box = document.getElementById("lightbox");
  Array.prototype.forEach.call(content.querySelectorAll("img"), function (img) {
    var p = img.parentElement;
    var fig = document.createElement("figure");
    fig.className = "shot";
    var b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-label", "Enlarge screenshot: " + img.alt);
    img.loading = "lazy";
    b.appendChild(img);
    fig.appendChild(b);
    var cap = document.createElement("figcaption");
    cap.textContent = img.alt + " (click to enlarge)";
    fig.appendChild(cap);
    if (p && p.tagName === "P" && p.childNodes.length === 1) p.replaceWith(fig); else if (p) p.insertBefore(fig, img.nextSibling);
    b.addEventListener("click", function () {
      if (!box || !box.showModal) { window.open(img.src, "_blank", "noopener"); return; }
      box.querySelector("img").src = img.src;
      box.querySelector("img").alt = img.alt;
      box.querySelector("figcaption").textContent = img.alt;
      box.showModal();
    });
  });
  if (box) {
    box.querySelector(".close").addEventListener("click", function () { box.close(); });
    box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
  }

  // ---- 5. Solutions and knowledge check.
  var quizLesson = lessons.filter(function (l) { return l.id === "part-11-knowledge-check"; })[0];
  Array.prototype.forEach.call(content.querySelectorAll("details"), function (d) {
    if (quizLesson && quizLesson.el.contains(d)) return;
    d.classList.add("solution");
  });
  if (quizLesson) {
    var qs = quizLesson.el.querySelectorAll("details");
    var answered = 0, correct = 0;
    var score = document.createElement("p");
    score.className = "score";
    score.setAttribute("aria-live", "polite");
    Array.prototype.forEach.call(qs, function (d, i) {
      var data = QUIZ[i];
      if (!data) return;
      var summary = d.querySelector("summary");
      var form = document.createElement("form");
      form.className = "quiz";
      var fs = document.createElement("fieldset");
      var q = document.createElement("legend");
      q.className = "q";
      q.innerHTML = summary.innerHTML;
      fs.appendChild(q);
      data.options.forEach(function (o, k) {
        var lab = document.createElement("label");
        var r = document.createElement("input");
        r.type = "radio";
        r.name = "q" + i;
        r.value = String(k);
        lab.appendChild(r);
        var t = document.createElement("span");
        t.textContent = o;
        lab.appendChild(t);
        fs.appendChild(lab);
      });
      form.appendChild(fs);
      var actions = document.createElement("div");
      actions.className = "actions";
      var check = document.createElement("button");
      check.type = "submit";
      check.className = "btn primary";
      check.textContent = "Check answer";
      var res = document.createElement("span");
      res.className = "result";
      res.setAttribute("aria-live", "polite");
      actions.appendChild(check);
      actions.appendChild(res);
      form.appendChild(actions);
      var explain = document.createElement("div");
      explain.className = "explain";
      explain.hidden = true;
      Array.prototype.forEach.call(Array.prototype.slice.call(d.childNodes), function (n) { if (n !== summary) explain.appendChild(n); });
      var head = document.createElement("strong");
      head.textContent = "Explanation";
      explain.insertBefore(head, explain.firstChild);
      form.appendChild(explain);
      var counted = false;
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var chosen = form.querySelector("input:checked");
        if (!chosen) { res.className = "result no"; res.textContent = "Choose an answer first."; return; }
        var ok = Number(chosen.value) === data.answer;
        Array.prototype.forEach.call(form.querySelectorAll("label"), function (lab, k) {
          lab.classList.remove("right", "wrong");
          if (k === data.answer) lab.classList.add("right");
          else if (lab.querySelector("input").checked) lab.classList.add("wrong");
        });
        res.className = "result " + (ok ? "ok" : "no");
        res.textContent = ok ? "Correct." : "Not quite: the highlighted answer is correct.";
        explain.hidden = false;
        if (!counted) { counted = true; answered++; if (ok) correct++; }
        score.textContent = "Score: " + correct + " of " + answered + " answered correctly (first attempt), " + qs.length + " questions.";
      });
      d.replaceWith(form);
    });
    var first = quizLesson.el.querySelector(".quiz");
    if (first) first.parentNode.insertBefore(score, first);
    score.textContent = "Choose an answer for each question, then check it. Nothing is sent anywhere.";
  }

  // ---- 5b. Part 2 diagram: observed outcomes of E5a / E5b on mixed.xml (evidence/E5a-*, evidence/E5b-*).
  var demo = document.getElementById("dep-demo");
  if (demo) buildDemo(demo);

  // ---- 6. External links open in a new tab.
  Array.prototype.forEach.call(content.querySelectorAll("a[href^='http']"), function (a) {
    if (a.hostname !== location.hostname) { a.target = "_blank"; a.rel = "noopener"; }
  });

  // ---- 7. Navigation, completion and progress.
  var nav = document.getElementById("lesson-nav");
  var pager = document.querySelector(".pager");
  var menu = document.querySelector(".menu");
  var scrim = document.querySelector(".scrim");
  var total = lessons.length;
  var totalMin = lessons.reduce(function (a, l) { return a + l.minutes; }, 0);
  nav.innerHTML = '<p class="course-title"><strong>From Configuration Changes to Restart Impact</strong>' +
    "A practical guide to QNX 8.0 SLM dependency analysis · about " + totalMin + " min</p>" +
    '<div class="progress-card"><span class="ptext"></span><span class="bar"><span class="fill"></span></span>' +
    '<button type="button" class="reset">Reset progress</button></div><ol class="lessons"></ol>';
  var list = nav.querySelector(".lessons");
  lessons.forEach(function (l) {
    var li = document.createElement("li");
    var a = document.createElement("a");
    a.href = "#" + l.id;
    a.innerHTML = '<span class="num"></span><span class="t"></span><span class="meta"></span>';
    a.querySelector(".num").textContent = l.index + 1;
    a.querySelector(".t").textContent = l.title;
    a.querySelector(".meta").textContent = [l.minutes ? l.minutes + " min" : "", l.kind ? kindLabel(l.kind) : ""].filter(Boolean).join(" · ");
    li.appendChild(a);
    list.appendChild(li);
    l.link = a;
    l.li = li;
    // Completion toggle at the end of each lesson.
    var row = document.createElement("div");
    row.className = "complete-row";
    var lab = document.createElement("label");
    var cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !!done[l.id];
    cb.addEventListener("change", function () { setDone(l, cb.checked); });
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(" Mark this lesson as complete"));
    row.appendChild(lab);
    l.el.appendChild(row);
    l.cb = cb;
  });
  nav.querySelector(".reset").addEventListener("click", function () {
    done = {};
    save();
    lessons.forEach(function (l) { l.cb.checked = false; });
    progress();
  });
  function setDone(l, v) {
    if (v) done[l.id] = true; else delete done[l.id];
    l.cb.checked = v;
    save();
    progress();
  }
  function progress() {
    var n = lessons.filter(function (l) { return done[l.id]; }).length;
    var left = lessons.reduce(function (a, l) { return a + (done[l.id] ? 0 : l.minutes); }, 0);
    var pct = Math.round(100 * n / total) + "%";
    Array.prototype.forEach.call(document.querySelectorAll(".fill"), function (f) { f.style.width = pct; });
    nav.querySelector(".ptext").textContent = n + " of " + total + " lessons complete · about " + left + " min left";
    document.querySelector(".topbar-progress .label").textContent = n + "/" + total + " complete";
    lessons.forEach(function (l) { l.li.classList.toggle("done", !!done[l.id]); });
  }

  var current = null;
  function show(l, anchor) {
    if (current !== l) {
      lessons.forEach(function (x) {
        x.el.hidden = x !== l;
        if (x === l) x.link.setAttribute("aria-current", "step"); else x.link.removeAttribute("aria-current");
      });
      current = l;
      renderPager(l);
      document.title = l.title + " · QNX ChangeGuard codelab";
    }
    closeMenu();
    var target = anchor && anchor !== l.id ? document.getElementById(anchor) : null;
    if (target) target.scrollIntoView();
    else { window.scrollTo(0, 0); content.focus({ preventScroll: true }); }
  }
  function renderPager(l) {
    pager.innerHTML = "";
    var prev = lessons[l.index - 1], next = lessons[l.index + 1];
    if (prev) pager.appendChild(pagerLink(prev, "prev", "← Previous"));
    else { var s = document.createElement("span"); s.className = "spacer"; pager.appendChild(s); }
    if (next) {
      var n = pagerLink(next, "next", "Next →");
      n.addEventListener("click", function () { setDone(l, true); });
      pager.appendChild(n);
    } else {
      var fin = document.createElement("a");
      fin.href = "#overview";
      fin.className = "next";
      fin.innerHTML = "<small>Finished</small><span>Back to the overview</span>";
      fin.addEventListener("click", function () { setDone(l, true); });
      pager.appendChild(fin);
    }
  }
  function pagerLink(l, cls, label) {
    var a = document.createElement("a");
    a.href = "#" + l.id;
    a.className = cls;
    a.innerHTML = "<small></small><span></span>";
    a.querySelector("small").textContent = label;
    a.querySelector("span").textContent = (l.part ? "Part " + l.part + ": " : "") + l.title;
    return a;
  }
  function route() {
    var id = decodeURIComponent(location.hash.slice(1));
    var l = null;
    if (id) {
      l = lessons.filter(function (x) { return x.id === id; })[0];
      if (!l) {
        var el = document.getElementById(id);
        if (el) l = lessons.filter(function (x) { return x.el.contains(el); })[0];
      }
    }
    show(l || lessons[0], id);
  }
  function openMenu() { nav.classList.add("open"); scrim.hidden = false; menu.setAttribute("aria-expanded", "true"); }
  function closeMenu() { nav.classList.remove("open"); scrim.hidden = true; menu.setAttribute("aria-expanded", "false"); }
  menu.addEventListener("click", function () { if (nav.classList.contains("open")) closeMenu(); else openMenu(); });
  scrim.addEventListener("click", closeMenu);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeMenu();
    var tag = (e.target && e.target.tagName) || "";
    if (e.altKey || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(tag)) return;
    if (e.key === "ArrowRight" && lessons[current.index + 1]) { setDone(current, true); location.hash = lessons[current.index + 1].id; }
    if (e.key === "ArrowLeft" && lessons[current.index - 1]) location.hash = lessons[current.index - 1].id;
  });
  window.addEventListener("hashchange", route);
  progress();
  route();
})();
