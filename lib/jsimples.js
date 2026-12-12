/*
 * jsimples.js — compilador da linguagem Simples e MVS no navegador, com um
 * componente embutível (editor + botões + saída) para páginas HTML e Quarto.
 *
 * Dependências, carregadas antes deste arquivo:
 *   lib/simples.js   (compilador gerado pelo Jison; define a global `simples`)
 *   lib/mvs.js       (máquina virtual; define a global `JSimplesMVS`)
 *   CodeMirror 5     (opcional; sem ele o editor é uma <textarea>)
 *
 * API (global `JSimples`):
 *   JSimples.compile(codigo)         -> { ok, mvs, symbolTable, syntaxTree, listing } | { ok:false, error, line }
 *   JSimples.listing(mvs)            -> texto do código MVS (rótulo, instrução, parâmetro)
 *   JSimples.run(mvs, opções)        -> { done, stop }   (ver lib/mvs.js)
 *   JSimples.mount(elemento, opções) -> componente com editor, botões e saída
 *   JSimples.autoMount(seletor)      -> monta um componente em cada elemento (padrão: ".jsimples")
 */
(function (global) {
  "use strict";

  const doc = global.document;

  // ---------------------------------------------------------------- compilação

  // argumento de uma instrução como aparece na listagem: V/F, textos entre aspas
  function formatParam(r) {
    const p = r.parameter;
    if (p === null || p === undefined) return "";
    if (p === true) return "V";
    if (p === false) return "F";
    if (r.instruction === "CRCT" && typeof p === "string") return JSON.stringify(p);
    return String(p);
  }

  function listing(mvs) {
    return mvs
      .map((r) => `${r.label ?? ""}\t${r.instruction}\t${formatParam(r)}`.replace(/\s+$/, ""))
      .join("\n");
  }

  function compile(code) {
    if (typeof global.simples === "undefined") {
      throw new Error("lib/simples.js não foi carregado antes de lib/jsimples.js.");
    }
    const log = console.log;
    console.log = () => {}; // o compilador gerado imprime o código MVS no console
    try {
      const r = global.simples.parse(code);
      return {
        ok: true,
        mvs: r.mvs,
        symbolTable: r.symbolTable,
        syntaxTree: r.syntaxTree,
        listing: listing(r.mvs),
      };
    } catch (e) {
      const m = /\[(\d+):/.exec(e.message);
      return { ok: false, error: e.message, line: m ? Number(m[1]) : null };
    } finally {
      console.log = log;
    }
  }

  function run(mvs, options) {
    return global.JSimplesMVS.run(mvs, options);
  }

  // ---------------------------------------------------------------- editor

  let modeDefined = false;
  function defineMode(CM) {
    if (modeDefined || !CM.defineSimpleMode) return;
    modeDefined = true;
    CM.defineSimpleMode("simples", {
      start: [
        { regex: /\/\/.*/, token: "comment" },
        { regex: /"[^"\n]*"?/, token: "string" },
        {
          regex:
            /\b(?:programa|fimprograma|inicio|leia|escreva|se|entao|senao|fimse|enquanto|faca|fimenquanto|proc|fimproc|func|fimfunc|ref|def|fimdef)\b/,
          token: "keyword",
        },
        { regex: /\b(?:inteiro|logico|real|literal|registro)\b/, token: "type" },
        { regex: /\b(?:div|e|ou|nao)\b/, token: "operator" },
        { regex: /\b(?:V|F)\b/, token: "atom" },
        { regex: /\d+(?:\.\d+)?/, token: "number" },
        { regex: /<-|[-+*\/<>=]/, token: "operator" },
        { regex: /[A-Za-z_]\w*(?=\()/, token: "def" },
        { regex: /[A-Za-z_]\w*/, token: "variable" },
      ],
      meta: { lineComment: "//" },
    });
  }

  function createEditor(host, code, opts) {
    const CM = global.CodeMirror;
    if (CM) {
      defineMode(CM);
      const cm = CM(host, {
        value: code,
        mode: "simples",
        lineNumbers: true,
        indentUnit: 4,
        tabSize: 4,
        indentWithTabs: false,
        readOnly: !!opts.readOnly,
        viewportMargin: Infinity,
        extraKeys: {
          Tab: (c) => c.replaceSelection("    "),
          "Ctrl-Enter": () => opts.onRun && opts.onRun(),
          "Cmd-Enter": () => opts.onRun && opts.onRun(),
        },
      });
      if (opts.height) cm.setSize(null, opts.height);
      let marked = null;
      return {
        get: () => cm.getValue(),
        set: (v) => cm.setValue(v),
        markError(line) {
          this.clearError();
          if (line && line <= cm.lineCount()) {
            marked = cm.addLineClass(line - 1, "background", "jsimples-error-line");
          }
        },
        clearError() {
          if (marked) cm.removeLineClass(marked, "background", "jsimples-error-line");
          marked = null;
        },
        refresh: () => cm.refresh(),
        cm,
      };
    }
    const ta = doc.createElement("textarea");
    ta.className = "jsimples-textarea";
    ta.spellcheck = false;
    ta.value = code;
    ta.readOnly = !!opts.readOnly;
    if (opts.height) ta.style.height = opts.height;
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        opts.onRun && opts.onRun();
      }
    });
    host.appendChild(ta);
    return {
      get: () => ta.value,
      set: (v) => (ta.value = v),
      markError() {},
      clearError() {},
      refresh() {},
    };
  }

  // ---------------------------------------------------------------- componente

  function el(tag, cls, text) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function button(label, cls, title) {
    const b = el("button", "jsimples-btn " + (cls || ""), label);
    b.type = "button";
    if (title) b.title = title;
    return b;
  }

  // valores fornecidos de antemão (data-inputs): textos separados por espaço
  function parseInputs(v) {
    if (v == null || v === "") return [];
    if (Array.isArray(v)) return v.map(String);
    return String(v).split(/\s+/).filter(Boolean);
  }

  function formatValue(v) {
    if (v === true) return "V";
    if (v === false) return "F";
    return String(v);
  }

  /**
   * Monta um componente dentro de `target`.
   * Opções (também lidas dos atributos data-* do elemento):
   *   code      código inicial (padrão: texto do elemento)
   *   inputs    valores já fornecidos aos comandos `leia`, separados por espaço
   *             ("12 30"). Opcional: sem ele, cada `leia` é digitado no terminal
   *   height    altura do editor (CSS), p. ex. "14em"
   *   readOnly  editor somente leitura
   *   showMvs   mostra o código MVS logo depois de compilar
   *   examples  lista de exemplos para o seletor (padrão: nenhum; true = JSIMPLES_EXAMPLES)
   *   layout    "inline" (empilhado, para livros) ou "page" (lado a lado, estilo SWISH)
   */
  function mount(target, options) {
    if (typeof target === "string") target = doc.querySelector(target);
    const ds = target.dataset || {};
    const opts = Object.assign(
      {
        code: target.textContent.replace(/^\n+|\s+$/g, ""),
        inputs: ds.inputs,
        height: ds.height,
        readOnly: ds.readonly != null && ds.readonly !== "false",
        showMvs: ds.showMvs != null && ds.showMvs !== "false",
        examples: ds.examples != null && ds.examples !== "false",
        layout: ds.layout || "inline",
      },
      options || {}
    );
    if (opts.examples === true) opts.examples = global.JSIMPLES_EXAMPLES || [];

    target.textContent = "";
    target.classList.add("jsimples", "jsimples-" + opts.layout);

    const root = el("div", "jsimples-root");
    const left = el("div", "jsimples-left");
    const right = el("div", "jsimples-right");

    // barra de ferramentas
    const bar = el("div", "jsimples-toolbar");
    let select = null;
    if (opts.examples && opts.examples.length) {
      select = el("select", "jsimples-examples");
      select.title = "Programas de exemplo";
      select.appendChild(new Option("Exemplos…", ""));
      let group = null;
      let groupName = null;
      for (const ex of opts.examples) {
        if (ex.level !== groupName) {
          groupName = ex.level;
          group = el("optgroup");
          group.label = groupName || "Exemplos";
          select.appendChild(group);
        }
        group.appendChild(new Option(ex.title, ex.id));
      }
      bar.appendChild(select);
    }
    const btnRun = button("▶ Executar", "jsimples-primary", "Compilar e executar (Ctrl+Enter)");
    const btnStop = button("■ Parar", "jsimples-stop", "Interromper a execução");
    const btnMvs = button("Código MVS", "", "Compilar e mostrar o código da MVS");
    const btnClear = button("Limpar", "", "Limpar a saída");
    btnStop.disabled = true;
    bar.append(btnRun, btnStop, btnMvs, btnClear);

    // editor
    const edHost = el("div", "jsimples-editor");
    left.append(bar, edHost);

    // painéis de saída (abas)
    const tabs = el("div", "jsimples-tabs");
    const panels = {};
    const tabButtons = {};
    const tabNames = [
      ["out", "Terminal"],
      ["mvs", "Código MVS"],
      ["sym", "Símbolos"],
    ];
    for (const [id, label] of tabNames) {
      const t = button(label, "jsimples-tab");
      t.addEventListener("click", () => show(id));
      tabs.appendChild(t);
      tabButtons[id] = t;
      panels[id] = el("div", "jsimples-panel jsimples-panel-" + id);
    }
    const out = panels.out;
    right.append(tabs, ...Object.values(panels));
    root.append(left, right);
    target.appendChild(root);

    function show(id) {
      for (const k in panels) {
        panels[k].hidden = k !== id;
        tabButtons[k].classList.toggle("jsimples-active", k === id);
      }
    }
    show("out");

    const editor = createEditor(edHost, opts.code, {
      readOnly: opts.readOnly,
      height: opts.height,
      onRun: () => runProgram(),
    });

    // ---- saída
    function line(text, cls) {
      const l = el("div", "jsimples-line " + (cls || ""), text);
      out.appendChild(l);
      out.scrollTop = out.scrollHeight;
      return l;
    }
    function clearOut() {
      out.textContent = "";
    }

    let last = null; // último resultado de compilação
    function doCompile() {
      editor.clearError();
      const r = compile(editor.get());
      last = r;
      if (!r.ok) {
        editor.markError(r.line);
        panels.mvs.textContent = "";
        panels.sym.textContent = "";
        return r;
      }
      const pre = el("pre", "jsimples-listing");
      r.mvs.forEach((reg, idx) => {
        const row = el("div", "jsimples-instr");
        row.append(
          el("span", "jsimples-addr", String(idx)),
          el("span", "jsimples-label", reg.label ?? ""),
          el("span", "jsimples-op", reg.instruction),
          el("span", "jsimples-arg", formatParam(reg))
        );
        pre.appendChild(row);
      });
      panels.mvs.textContent = "";
      panels.mvs.appendChild(pre);
      panels.sym.textContent = "";
      panels.sym.appendChild(symbolTable(r.symbolTable));
      return r;
    }

    function symbolTable(rows) {
      if (!rows || !rows.length) return el("p", "jsimples-muted", "Tabela de símbolos vazia.");
      const cols = [];
      for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
      const t = el("table", "jsimples-symtab");
      const hr = el("tr");
      const labels = { endereco: "endereço", rotulo: "rótulo", parametros: "parâmetros" };
      cols.forEach((c) => hr.appendChild(el("th", "", labels[c] || c)));
      t.appendChild(el("thead")).appendChild(hr);
      const tb = el("tbody");
      for (const r of rows) {
        const tr = el("tr");
        cols.forEach((c) => {
          const v = r[c];
          tr.appendChild(
            el("td", "", v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v))
          );
        });
        tb.appendChild(tr);
      }
      t.appendChild(tb);
      return t;
    }

    // ---- execução
    let vm = null;
    let pendingInput = null;

    let typeAhead = []; // valores digitados a mais numa mesma linha do terminal

    function echoInput(text) {
      line("", "jsimples-ask").append(
        el("span", "jsimples-prompt", "? "),
        el("span", "jsimples-echo", text)
      );
    }

    // Pede um valor no terminal: o cursor fica na última linha, como num console.
    // Uma linha pode trazer vários inteiros ("12 30"); os excedentes atendem aos
    // próximos `leia`.
    function askInput(type) {
      const parse = global.JSimplesMVS.parseInput;
      return new Promise((resolve, reject) => {
        const l = line("", "jsimples-ask jsimples-waiting");
        l.appendChild(el("span", "jsimples-prompt", "? "));
        const f = el("input", "jsimples-ask-field");
        f.type = "text";
        f.inputMode = "numeric";
        f.autocomplete = "off";
        f.spellcheck = false;
        f.setAttribute("aria-label", "Entrada para o comando leia");
        const hint = el("span", "jsimples-hint", global.JSimplesMVS.hints[type] || "");
        if (type === "literal") f.inputMode = "text";
        l.append(f, hint);
        f.focus({ preventScroll: true });
        out.scrollTop = out.scrollHeight;
        pendingInput = { reject, line: l, field: f };
        f.addEventListener("keydown", (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          // literal: a linha inteira; demais tipos: vários valores separados por espaço
          const parts = type === "literal" ? [f.value] : f.value.trim().split(/\s+/).filter(Boolean);
          const first = parts.length ? parse(parts[0], type) : { ok: false, message: hint.textContent };
          if (!first.ok) {
            f.classList.add("jsimples-invalid");
            hint.textContent = "valor inválido: " + first.message;
            return;
          }
          pendingInput = null;
          l.remove();
          echoInput(type === "literal" ? f.value : parts.join(" "));
          typeAhead = parts.slice(1);
          resolve(first.value);
        });
      });
    }

    // Um clique em qualquer ponto do terminal devolve o foco à entrada pendente.
    out.addEventListener("click", () => {
      if (pendingInput && !String(global.getSelection && global.getSelection())) {
        pendingInput.field.focus({ preventScroll: true });
      }
    });

    function setRunning(on) {
      btnRun.disabled = on;
      btnStop.disabled = !on;
      btnMvs.disabled = on;
      target.classList.toggle("jsimples-running", on);
    }

    function runProgram() {
      if (vm) return;
      clearOut();
      show("out");
      const r = doCompile();
      if (!r.ok) {
        line(r.error, "jsimples-error");
        return;
      }
      const queue = parseInputs(opts.inputs);
      typeAhead = [];
      setRunning(true);
      vm = run(r.mvs, {
        output: (v) => line(formatValue(v), "jsimples-value"),
        input: (type) => {
          const parse = global.JSimplesMVS.parseInput;
          if (queue.length) {
            const text = queue.shift();
            const p = parse(text, type);
            if (p.ok) {
              echoInput(text);
              return Promise.resolve(p.value);
            }
            line(`valor "${text}" de data-inputs inválido: ${p.message}`, "jsimples-warn");
          }
          if (typeAhead.length) {
            const p = parse(typeAhead.shift(), type);
            if (p.ok) return Promise.resolve(p.value);
            typeAhead = [];
          }
          return askInput(type);
        },
      });
      vm.done.then((res) => {
        vm = null;
        setRunning(false);
        if (res.status === "ok") {
          line("Programa encerrado.", "jsimples-muted");
        } else {
          line(res.message, res.status === "stopped" ? "jsimples-warn" : "jsimples-error");
        }
      });
    }

    function stopProgram() {
      if (!vm) return;
      vm.stop();
      if (pendingInput) {
        const p = pendingInput;
        pendingInput = null;
        p.line.remove();
        p.reject(new Error("parado"));
      }
    }

    btnRun.addEventListener("click", runProgram);
    btnStop.addEventListener("click", stopProgram);
    btnClear.addEventListener("click", clearOut);
    btnMvs.addEventListener("click", () => {
      const r = doCompile();
      if (r.ok) show("mvs");
      else {
        clearOut();
        show("out");
        line(r.error, "jsimples-error");
      }
    });
    if (select) {
      select.addEventListener("change", () => {
        const ex = opts.examples.find((e) => e.id === select.value);
        if (!ex) return;
        stopProgram();
        editor.set(ex.code);
        editor.clearError();
        clearOut();
        line(ex.summary || ex.title, "jsimples-muted");
        panels.mvs.textContent = "";
        panels.sym.textContent = "";
      });
    }

    if (opts.showMvs) {
      if (doCompile().ok) show("mvs");
    }

    return {
      element: target,
      getCode: editor.get,
      setCode: editor.set,
      compile: doCompile,
      run: runProgram,
      stop: stopProgram,
      last: () => last,
      refresh: editor.refresh,
    };
  }

  function autoMount(selector, options) {
    const nodes = doc.querySelectorAll(selector || ".jsimples");
    return Array.from(nodes)
      .filter((n) => !n.classList.contains("jsimples-root") && !n.querySelector(".jsimples-root"))
      .map((n) => mount(n, options));
  }

  global.JSimples = { version: "0.1.0", compile, listing, run, mount, autoMount };
})(typeof window !== "undefined" ? window : globalThis);
