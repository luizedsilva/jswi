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
 *   JSimples.indentLevels(linhas)    -> nível de indentação de cada linha, pelas palavras da Simples
 *   JSimples.reindent(codigo)        -> o código com a indentação refeita (4 espaços por nível)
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
    if (r.value !== undefined) return `${p} ${r.value === false ? "F" : r.value === true ? "V" : JSON.stringify(r.value)}`;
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
        memory: r.memory,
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

  // ---------------------------------------------------------------- indentação

  // Copiar código de um PDF costuma perder os espaços do começo das linhas. A
  // indentação pode ser refeita pela estrutura do programa: as palavras que
  // abrem um bloco (programa, func, proc, def, se, enquanto) aumentam o nível
  // das linhas seguintes, as que fecham (fim...) diminuem; inicio e senao ficam
  // no nível de quem abriu o bloco.
  const OPENS = new Set(["programa", "func", "proc", "def", "se", "enquanto"]);
  const CLOSES = new Set(["fimprograma", "fimfunc", "fimproc", "fimdef", "fimse", "fimenquanto"]);

  function words(line) {
    const code = line.replace(/"[^"]*"?/g, " ").replace(/\/\/.*/, "");
    return code.match(/[A-Za-z_]\w*/g) || [];
  }

  function indentLevels(lines) {
    let level = 0;
    return lines.map((line) => {
      const w = words(line);
      const first = w[0];
      let here = level;
      if (CLOSES.has(first) || first === "senao" || first === "inicio") here = level - 1;
      for (const x of w) {
        if (OPENS.has(x)) level++;
        else if (CLOSES.has(x)) level--;
      }
      if (level < 0) level = 0;
      return Math.max(here, 0);
    });
  }

  function reindent(code) {
    const lines = code.split("\n");
    const levels = indentLevels(lines);
    return lines
      .map((l, i) => (l.trim() ? " ".repeat(4 * levels[i]) + l.trim() : ""))
      .join("\n");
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
        { regex: /\d+(?:[.,]\d+)?/, token: "number" },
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
        gutters: ["jsimples-bp-gutter", "CodeMirror-linenumbers"],
        extraKeys: {
          Tab: (c) => c.replaceSelection("    "),
          "Ctrl-Enter": () => opts.onRun && opts.onRun(),
          "Cmd-Enter": () => opts.onRun && opts.onRun(),
        },
      });
      if (opts.height) cm.setSize(null, opts.height);
      // Código colado sem nenhuma indentação (copiado de um PDF, por exemplo):
      // as linhas coladas recebem a indentação calculada para o programa todo.
      cm.on("change", (c, ch) => {
        if (ch.origin !== "paste" || ch.text.length < 2) return;
        if (ch.text.some((t) => /^[ \t]/.test(t))) return;
        const from = ch.from.line;
        const to = from + ch.text.length - 1;
        const levels = indentLevels(c.getValue().split("\n"));
        c.operation(() => {
          for (let n = from; n <= to; n++) {
            const text = c.getLine(n);
            if (!text.trim()) continue;
            const old = text.match(/^[ \t]*/)[0].length;
            c.replaceRange(" ".repeat(4 * levels[n]), { line: n, ch: 0 }, { line: n, ch: old }, "+reindent");
          }
        });
      });
      let marked = null;
      let current = null;
      // pontos de parada: clique na margem, ao lado do número da linha
      const bps = new Set(); // alças de linha do CodeMirror
      cm.on("gutterClick", (c, n) => {
        const h = c.getLineHandle(n);
        if (bps.has(h)) {
          bps.delete(h);
          c.setGutterMarker(h, "jsimples-bp-gutter", null);
        } else {
          bps.add(h);
          const m = doc.createElement("span");
          m.className = "jsimples-bp";
          m.title = "Ponto de parada: o depurador para nesta linha";
          c.setGutterMarker(h, "jsimples-bp-gutter", m);
        }
      });
      return {
        breakpoints() {
          const lines = new Set();
          for (const h of bps) {
            const n = cm.getLineNumber(h);
            if (n == null) bps.delete(h);
            else lines.add(n + 1);
          }
          return lines;
        },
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
        // linha do programa-fonte da instrução em execução (depurador)
        markCurrent(line) {
          this.clearCurrent();
          if (line && line <= cm.lineCount()) {
            current = cm.addLineClass(line - 1, "background", "jsimples-current-line");
            cm.scrollIntoView({ line: line - 1, ch: 0 }, 40);
          }
        },
        clearCurrent() {
          if (current) cm.removeLineClass(current, "background", "jsimples-current-line");
          current = null;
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
      breakpoints: () => new Set(),
      markError() {},
      clearError() {},
      markCurrent() {},
      clearCurrent() {},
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

  // V/F para lógicos e vírgula decimal nos reais (JSimplesMVS.format)
  function formatValue(v) {
    return global.JSimplesMVS.format(v);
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
   *   message   texto mostrado no terminal ao montar (por exemplo, a entrada sugerida)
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
    const btnDebug = button("🐞 Depurar", "", "Executar comando a comando, vendo as variáveis");
    const btnDebugMvs = button("⚙ Depuração MVS", "", "Executar instrução a instrução da MVS, vendo a Pilha M");
    // depuração (alto nível)
    const btnOver = button("Próxima ⤵", "jsimples-primary", "Executar o comando e parar no seguinte, sem entrar em rotinas (F10)");
    const btnInto = button("Entrar ↘", "", "Executar o comando entrando na rotina chamada (F11)");
    const btnOut = button("Sair ↗", "", "Terminar a rotina atual e parar em quem a chamou (Shift+F11)");
    const btnGo = button("Continuar ⏵", "", "Executar até o próximo ponto de parada ou até o fim (F8)");
    // depuração MVS
    const btnStep = button("Passo ↓", "jsimples-primary", "Executar a próxima instrução (F10)");
    const btnCont = button("Continuar ⏵", "", "Executar até o fim, sem parar");
    const srcButtons = [btnOver, btnInto, btnOut, btnGo];
    const mvsButtons = [btnStep, btnCont];
    for (const b of [...srcButtons, ...mvsButtons]) b.hidden = true;
    const btnStop = button("■ Parar", "jsimples-stop", "Interromper a execução");
    const btnMvs = button("Código MVS", "", "Compilar e mostrar o código da MVS");
    const btnClear = button("Limpar", "", "Limpar a saída");
    btnStop.disabled = true;
    const idleButtons = [btnRun, btnDebug, btnDebugMvs, btnMvs];
    bar.append(btnRun, btnDebug, btnDebugMvs, ...srcButtons, ...mvsButtons, btnStop, btnMvs, btnClear);

    // editor
    const edHost = el("div", "jsimples-editor");
    // painel de variáveis do depurador, ao lado do editor
    const varsPanel = el("div", "jsimples-vars");
    varsPanel.hidden = true;
    const edRow = el("div", "jsimples-edrow");
    edRow.append(edHost, varsPanel);
    left.append(bar, edRow);

    // painéis de saída (abas)
    const tabs = el("div", "jsimples-tabs");
    const panels = {};
    const tabButtons = {};
    const tabNames = [
      ["out", "Terminal"],
      ["dbg", "Depuração MVS"],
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
    // o terminal mora na aba Terminal; durante a depuração vai para a aba Depuração
    const out = el("div", "jsimples-terminal");
    panels.out.appendChild(out);
    right.append(tabs, ...Object.values(panels));
    root.append(left, right);
    target.appendChild(root);

    function show(id) {
      if (id === "out") panels.out.appendChild(out);
      else if (id === "dbg" && dbgView) dbgView.termSlot.appendChild(out);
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

    // Tabela de símbolos em árvore: campos ficam sob o registro; parâmetros, variáveis
    // locais e temporários, sob a rotina. O botão +/− mostra ou esconde os filhos.
    function symbolTable(rows) {
      if (!rows || !rows.length) return el("p", "jsimples-muted", "Tabela de símbolos vazia.");
      const cols = [];
      for (const r of rows)
        for (const k of Object.keys(r)) if (k !== "id" && k !== "pai" && !cols.includes(k)) cols.push(k);
      const t = el("table", "jsimples-symtab");
      const hr = el("tr");
      const labels = { endereco: "endereço", rotulo: "rótulo", parametros: "parâmetros" };
      cols.forEach((c) => hr.appendChild(el("th", "", labels[c] || c)));
      t.appendChild(el("thead")).appendChild(hr);
      const tb = el("tbody");
      const children = {};
      for (const r of rows) if (r.pai) (children[r.pai] = children[r.pai] || []).push(r);
      const cell = (v) => el("td", "", v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
      for (const r of rows) {
        const tr = el("tr");
        cols.forEach((c, j) => {
          const td = cell(r[c]);
          if (j === 0 && r.pai) td.classList.add("jsimples-sym-child");
          if (j === 0 && r.id && children[r.id]) {
            const tg = button("+", "jsimples-toggle", "Mostrar ou esconder os itens de " + r.nome);
            tg.setAttribute("aria-expanded", "false");
            tg.addEventListener("click", () => {
              const open = tg.getAttribute("aria-expanded") !== "true";
              tg.setAttribute("aria-expanded", String(open));
              tg.textContent = open ? "−" : "+";
              for (const row of tb.querySelectorAll(`tr[data-pai="${CSS.escape(r.id)}"]`)) row.hidden = !open;
            });
            td.prepend(tg);
          }
          tr.appendChild(td);
        });
        if (r.pai) {
          tr.dataset.pai = r.pai;
          tr.hidden = true;
          tr.className = "jsimples-sym-row-child";
        }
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
        // No celular, sem isto o teclado mostra "Próximo" quando há outro campo
        // depois na página (o editor do exemplo seguinte), e essa tecla só muda
        // o foco, sem gerar Enter. Com "go" ele mostra "Ir" e gera o Enter.
        f.enterKeyHint = "go";
        f.setAttribute("aria-label", "Entrada para o comando leia");
        const hint = el("span", "jsimples-hint", global.JSimplesMVS.hints[type] || "");
        if (type === "literal") f.inputMode = "text";
        // O campo fica num <form>: um teclado que não gere o Enter ainda envia o
        // formulário, e o submit faz a mesma coisa que o Enter.
        const form = el("form", "jsimples-ask-form");
        form.noValidate = true;
        form.appendChild(f);
        l.append(form, hint);
        f.focus({ preventScroll: true });
        out.scrollTop = out.scrollHeight;
        pendingInput = { reject, line: l, field: f };
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          submit();
        });
        f.addEventListener("keydown", (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          submit();
        });
        function submit() {
          if (pendingInput === null || pendingInput.field !== f) return;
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
        }
      });
    }

    // Um clique em qualquer ponto do terminal devolve o foco à entrada pendente.
    out.addEventListener("click", () => {
      if (pendingInput && !String(global.getSelection && global.getSelection())) {
        pendingInput.field.focus({ preventScroll: true });
      }
    });

    // mode: null (parado ou execução normal), "src" (depuração) ou "mvs" (depuração MVS)
    function setRunning(on, mode) {
      for (const b of idleButtons) {
        b.hidden = on && !!mode;
        b.disabled = on;
      }
      if (select) select.disabled = on;
      for (const b of srcButtons) b.hidden = !(on && mode === "src");
      for (const b of mvsButtons) b.hidden = !(on && mode === "mvs");
      btnStop.disabled = !on;
      target.classList.toggle("jsimples-running", on);
    }

    function startVM(r, mode) {
      const debugging = mode === "mvs";
      const queue = parseInputs(opts.inputs);
      typeAhead = [];
      setRunning(true, mode);
      vm = run(r.mvs, {
        step: debugging,
        onPause: debugging ? (st) => renderState(st) : mode === "src" ? (st) => renderVars(st) : null,
        pauseWhen: mode === "src" ? srcPauseWhen : null,
        output: (v) => line(Array.isArray(v) ? v.map(formatValue).join("") : formatValue(v), "jsimples-value"),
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
      const thisVm = vm;
      vm.done.then((res) => {
        if (debugging) {
          renderState(thisVm.state(), res);
          editor.clearCurrent();
        }
        if (mode === "src") {
          if (res.status === "ok" && srcDbg && srcDbg.final) renderVars(srcDbg.final);
          editor.clearCurrent();
          if (srcDbg && srcDbg.title)
            srcDbg.title.textContent = res.status === "ok" ? "Programa encerrado" : "Execução interrompida";
          if (srcDbg && srcDbg.root) srcDbg.root.classList.add("jsimples-vars-ended");
        }
        vm = null;
        setRunning(false, null);
        if (res.status === "ok") {
          line("Programa encerrado.", "jsimples-muted");
        } else {
          line(res.message, res.status === "stopped" ? "jsimples-warn" : "jsimples-error");
        }
      });
    }

    function runProgram() {
      if (vm) return;
      hideVars();
      clearOut();
      show("out");
      const r = doCompile();
      if (!r.ok) {
        line(r.error, "jsimples-error");
        return;
      }
      startVM(r, null);
    }
    const hideVars = () => {
      varsPanel.hidden = true;
      srcDbg = null;
      editor.clearCurrent();
      btnDebug.classList.remove("jsimples-on");
      btnDebug.title = "Executar comando a comando, vendo as variáveis";
    };

    // ---- depuração de alto nível: para no início de comandos e mostra as variáveis
    let srcDbg = null;

    function srcPauseWhen(i, depth, state) {
      const d = srcDbg;
      const reg = d.code[i];
      // no fim do programa principal guarda as variáveis, para mostrá-las ao terminar
      if (i === d.endIndex) d.final = state();
      const voltou = depth < d.lastDepth;
      d.lastDepth = depth;
      d.line = null;
      if (!reg) return false;
      if (!reg.stmt) {
        // Volta de uma chamada feita no meio de um comando (uma função numa
        // expressão): para de novo na linha desse comando, que continua a ser
        // executado, como em fatorial <- k * fatorial(k - 1).
        if (!voltou || !d.lineAt[i]) return false;
        const para = d.mode === "into" || ((d.mode === "over" || d.mode === "out") && depth < d.depth);
        if (para) d.line = d.lineAt[i];
        return para;
      }
      if (d.breakpoints.has(reg.stmt) && d.mode !== "into") return true;
      switch (d.mode) {
        case "into": return true;
        case "over": return depth <= d.depth;
        case "out": return depth < d.depth;
        default: return false; // "continue": só pontos de parada
      }
    }

    function sourceDebug() {
      if (vm) return;
      // depois de uma depuração, um novo clique só esconde as variáveis
      if (!varsPanel.hidden) {
        hideVars();
        return;
      }
      clearOut();
      show("out");
      const r = doCompile();
      if (!r.ok) {
        line(r.error, "jsimples-error");
        return;
      }
      const fimp = r.mvs.findIndex((x) => x.instruction === "FIMP");
      const endIndex = fimp > 0 && r.mvs[fimp - 1].instruction === "DMEM" ? fimp - 1 : fimp;
      // linha do comando a que pertence cada instrução: a do último início de
      // comando antes dela
      const lineAt = [];
      let ultima = null;
      r.mvs.forEach((x, k) => {
        if (x.stmt) ultima = x.stmt;
        lineAt[k] = ultima;
      });
      srcDbg = { code: r.mvs, mem: r.memory, mode: "into", depth: 0, lastDepth: 0, lineAt, line: null, prev: new Map(), open: new Set(), breakpoints: editor.breakpoints(), endIndex };
      varsPanel.hidden = false;
      btnDebug.classList.add("jsimples-on");
      btnDebug.title = "Esconder as variáveis";
      varsPanel.textContent = "";
      varsPanel.appendChild(el("p", "jsimples-muted", "Iniciando…"));
      startVM(r, "src");
      btnOver.focus({ preventScroll: true });
    }

    function srcStep(mode) {
      if (!vm || !srcDbg) return;
      srcDbg.mode = mode;
      srcDbg.breakpoints = editor.breakpoints();
      if (mode === "continue") editor.clearCurrent();
      vm.next();
    }

    const scalarText = (v) => (v === undefined ? "—" : typeof v === "string" ? JSON.stringify(v) : formatValue(v));

    // lê da Pilha M o valor de uma variável a partir do endereço absoluto
    function readValue(M, addr, t) {
      if (t.k === "vetor") {
        const step = sizeOf(t.elem);
        return Array.from({ length: t.n }, (_, i) => readValue(M, addr + i * step, t.elem));
      }
      if (t.k === "registro") {
        const o = {};
        for (const c of t.campos) o[c.nome] = readValue(M, addr + c.desl, c.tipo);
        return o;
      }
      return addr >= 0 && addr < M.length ? M[addr] : undefined;
    }
    const sizeOf = (t) => (t.k === "vetor" ? t.n * sizeOf(t.elem) : t.k === "registro" ? t.campos.reduce((a, c) => a + sizeOf(c.tipo), 0) : 1);

    function summary(v, t) {
      if (t.k === "vetor") {
        const s = "[" + v.map((x) => summary(x, t.elem)).join(", ") + "]";
        return s.length > 60 ? s.slice(0, 57) + "…]" : s;
      }
      if (t.k === "registro") {
        const s = "{" + t.campos.map((c) => `${c.nome}: ${summary(v[c.nome], c.tipo)}`).join(", ") + "}";
        return s.length > 60 ? s.slice(0, 57) + "…}" : s;
      }
      if (t.k === "logico" && typeof v === "number") return v ? "V" : "F";
      return scalarText(v);
    }

    function typeLabel(t) {
      if (t.k === "vetor") {
        let d = "", x = t;
        while (x.k === "vetor") { d += `[${x.n}]`; x = x.elem; }
        return typeLabel(x) + d;
      }
      return t.k === "registro" ? t.nome : t.k;
    }

    // uma linha da tabela de variáveis (e, se aberta, as linhas dos elementos/campos)
    function varRows(tb, key, label, value, t, depth, note) {
      const d = srcDbg;
      const tr = el("tr");
      const name = el("td", "jsimples-var-name");
      name.style.paddingLeft = 0.3 + depth * 1.1 + "em";
      const aggregate = t.k === "vetor" || t.k === "registro";
      if (aggregate) {
        const open = d.open.has(key);
        const tg = button(open ? "−" : "+", "jsimples-toggle", "Mostrar ou esconder os elementos");
        tg.addEventListener("click", () => {
          if (d.open.has(key)) d.open.delete(key);
          else d.open.add(key);
          if (d.last) renderVars(d.last, true);
        });
        name.appendChild(tg);
      }
      name.appendChild(doc.createTextNode(label));
      if (note) name.appendChild(el("span", "jsimples-var-note", " " + note));
      const text = summary(value, t);
      const val = el("td", "jsimples-var-value", text);
      val.title = typeLabel(t);
      tr.append(name, val);
      if (d.prev.has(key) && d.prev.get(key) !== text) tr.classList.add("jsimples-changed");
      d.next.set(key, text);
      tb.appendChild(tr);
      if (aggregate && d.open.has(key)) {
        if (t.k === "vetor")
          value.forEach((x, i) => varRows(tb, `${key}[${i}]`, `[${i}]`, x, t.elem, depth + 1));
        else
          for (const c of t.campos) varRows(tb, `${key}.${c.nome}`, `.${c.nome}`, value[c.nome], c.tipo, depth + 1);
      }
    }

    function varSection(title, vars, st, base, scope) {
      const sec = el("div", "jsimples-vars-section");
      sec.appendChild(el("div", "jsimples-dbg-title", title));
      if (!vars.length) {
        sec.appendChild(el("div", "jsimples-muted", "nenhuma"));
        return sec;
      }
      const t = el("table", "jsimples-vars-table");
      const tb = el("tbody");
      for (const v of vars) {
        let addr = base + v.endereco;
        let note = v.categoria === "parâmetro" ? (v.ref ? "(ref)" : "(parâmetro)") : v.categoria === "retorno" ? "(retorno)" : "";
        if (v.ref) addr = st.M[addr];
        varRows(tb, `${scope}:${v.nome}`, v.nome, readValue(st.M, addr, v.tipo), v.tipo, 0, note);
      }
      t.appendChild(tb);
      sec.appendChild(t);
      return sec;
    }

    // texto de uma chamada na pilha: nome e valores atuais dos parâmetros,
    // como em fatorial(3), para distinguir as chamadas recursivas
    function callText(r, f, st) {
      const ps = (r.variaveis || []).filter((v) => v.categoria === "parâmetro").sort((a, b) => a.endereco - b.endereco);
      const args = ps.map((v) => {
        let addr = f.D + v.endereco;
        if (v.ref) addr = st.M[addr];
        const t = summary(readValue(st.M, addr, v.tipo), v.tipo);
        return t.length > 24 ? t.slice(0, 23) + "…" : t;
      });
      // argumentos separados por espaço, como nas chamadas em Simples (e sem
      // confusão com a vírgula decimal dos reais)
      return `${r.nome}(${args.join(" ")})`;
    }

    // mostra as variáveis em contexto: as da rotina em execução e as globais
    function renderVars(st, redraw) {
      const d = srcDbg;
      if (!d) return;
      if (!redraw) {
        d.depth = st.frames.length;
        d.prev = d.shown || new Map();
        const reg = d.code[st.i];
        d.lineNo = (reg && reg.stmt) || d.line;
      }
      d.last = st;
      d.next = new Map();
      const lineNo = d.lineNo;
      if (!redraw && lineNo) editor.markCurrent(lineNo);

      const root = el("div", "jsimples-vars-inner");
      const top = st.frames[st.frames.length - 1];
      const rot = top ? d.mem.rotinas[top.label] : null;
      d.title = el("div", "jsimples-vars-head", `Linha ${lineNo} · ${rot ? rot.nome : "programa principal"}`);
      root.appendChild(d.title);
      if (rot) root.appendChild(varSection(`Variáveis de ${rot.nome}`, rot.variaveis || [], st, top.D, `${st.frames.length}`));
      root.appendChild(varSection(rot ? "Variáveis globais" : "Variáveis", d.mem.variaveis || [], st, 0, "g"));
      // pilha de chamadas, da mais recente para a mais antiga
      const calls = el("div", "jsimples-vars-section");
      calls.appendChild(el("div", "jsimples-dbg-title", "Chamadas"));
      const ol = el("ol", "jsimples-calls");
      for (let k = st.frames.length - 1; k >= 0; k--) {
        const f = st.frames[k];
        const r = d.mem.rotinas[f.label];
        ol.appendChild(el("li", k === st.frames.length - 1 ? "jsimples-calls-top" : "", r ? callText(r, f, st) : f.label));
      }
      ol.appendChild(el("li", st.frames.length ? "" : "jsimples-calls-top", "programa principal"));
      calls.appendChild(ol);
      root.appendChild(calls);
      d.root = root;
      varsPanel.textContent = "";
      varsPanel.appendChild(root);
      d.shown = d.next;
    }

    // ---- depurador
    let dbgView = null;

    function debugProgram() {
      if (vm) return;
      hideVars();
      clearOut();
      const r = doCompile();
      if (!r.ok) {
        show("out");
        line(r.error, "jsimples-error");
        return;
      }
      buildDebugView(r);
      show("dbg");
      startVM(r, "mvs");
      btnStep.focus({ preventScroll: true });
    }

    function buildDebugView(r) {
      const p = panels.dbg;
      p.textContent = "";
      const head = el("div", "jsimples-dbg-head");
      const regs = el("div", "jsimples-dbg-regs");
      const cols = el("div", "jsimples-dbg-cols");
      const prog = el("div", "jsimples-dbg-prog");
      const stack = el("div", "jsimples-dbg-stack");
      const progBox = el("div", "jsimples-dbg-box");
      const stackBox = el("div", "jsimples-dbg-box");
      prog.append(el("div", "jsimples-dbg-title", "Programa (Vetor P)"), progBox);
      stack.append(el("div", "jsimples-dbg-title", "Pilha M (topo em cima)"), stackBox);
      cols.append(prog, stack);
      const termSlot = el("div", "jsimples-dbg-term");
      p.append(head, regs, cols, el("div", "jsimples-dbg-title", "Terminal"), termSlot);
      const rows = r.mvs.map((reg, idx) => {
        const row = el("div", "jsimples-instr");
        row.append(
          el("span", "jsimples-addr", String(idx)),
          el("span", "jsimples-label", reg.label ?? ""),
          el("span", "jsimples-op", reg.instruction),
          el("span", "jsimples-arg", formatParam(reg))
        );
        row.title = describeInstr(reg);
        progBox.appendChild(row);
        return row;
      });
      dbgView = { r, head, regs, progBox, stackBox, rows, termSlot, prevM: [], current: null };
    }

    function describeInstr(reg) {
      const info = (global.JSIMPLES_INSTRUCTIONS || {})[reg.instruction];
      return info ? `${info.name}: ${info.description}` : reg.instruction;
    }

    const stackValue = (v) => (typeof v === "string" ? JSON.stringify(v) : formatValue(v));

    // nome de cada posição ocupada da Pilha M, a partir do mapa da memória do compilador
    function describeStack(st, mem) {
      const n = st.M.length;
      const desc = new Array(n).fill(null);
      const owner = new Array(n).fill(-1);
      const set = (a, text, o) => {
        if (a >= 0 && a < n) {
          desc[a] = text;
          owner[a] = o;
        }
      };
      (mem.globais || []).forEach((nome, a) => set(a, nome, 0));
      st.frames.forEach((f, k) => {
        const r = mem.rotinas[f.label];
        if (!r) return;
        const D = f.D;
        if (r.retorno != null) set(D + r.retorno, `valor de retorno de ${r.nome}`, k + 1);
        for (const [off, nome] of Object.entries(r.params)) set(D + Number(off), `${nome}, parâmetro de ${r.nome}`, k + 1);
        set(D - 2, `endereço de retorno de ${r.nome}`, k + 1);
        set(D - 1, `D salvo (base de quem chamou ${r.nome})`, k + 1);
        r.locais.forEach((nome, j) => set(D + j, `${nome}, local de ${r.nome}`, k + 1));
      });
      // posições que guardam endereços (ref e temporários): indica para onde apontam
      const text = desc.map((d, a) => {
        if (d == null) return "valor intermediário (expressão ou argumento)";
        const v = st.M[a];
        if ((d.startsWith("@") || d.includes("(ref")) && Number.isInteger(v) && v >= 0 && v < n) {
          const alvo = desc[v] ? `: ${desc[v].split(",")[0]}` : "";
          return `${d} → M[${v}]${alvo}`;
        }
        return d;
      });
      return { text, owner };
    }

    function renderState(st, end) {
      const v = dbgView;
      if (!v) return;
      const reg = v.r.mvs[st.i];
      v.head.textContent = "";
      if (end) {
        v.head.append(el("strong", "", end.status === "ok" ? "Programa encerrado." : end.message || "Execução interrompida."));
      } else if (reg) {
        const info = (global.JSIMPLES_INSTRUCTIONS || {})[reg.instruction];
        v.head.append(
          el("span", "jsimples-dbg-label", "Próxima instrução "),
          el("code", "jsimples-dbg-instr", `${st.i}: ${reg.label ? reg.label + " " : ""}${reg.instruction} ${formatParam(reg)}`.trim())
        );
        if (info) {
          v.head.append(el("div", "jsimples-dbg-desc", `${info.name}. ${info.description}`));
          if (info.effect && info.effect !== "—") v.head.append(el("div", "jsimples-dbg-effect", info.effect));
        }
      }
      v.regs.textContent = "";
      for (const [nome, valor, dica] of [
        ["I", st.i, "próxima instrução"],
        ["S", st.s, "topo da Pilha M"],
        ["D", st.D, "base do registro de ativação"],
      ]) {
        const r = el("span", "jsimples-reg");
        r.title = dica;
        r.append(el("b", "", nome), doc.createTextNode(` = ${valor}`));
        v.regs.appendChild(r);
      }
      if (st.frames.length) {
        const chain = ["principal"].concat(st.frames.map((f) => (last.memory.rotinas[f.label] || {}).nome || f.label));
        v.regs.appendChild(el("span", "jsimples-dbg-calls", "chamadas: " + chain.join(" → ")));
      }

      // programa
      if (v.current != null && v.rows[v.current]) v.rows[v.current].classList.remove("jsimples-current");
      v.current = end ? null : st.i;
      if (v.current != null && v.rows[v.current]) {
        const row = v.rows[v.current];
        row.classList.add("jsimples-current");
        v.progBox.scrollTop = row.offsetTop - v.progBox.clientHeight / 2;
      }
      if (!end && reg) editor.markCurrent(reg.first_line);

      // pilha
      const { text, owner } = describeStack(st, last.memory || { globais: [], rotinas: {} });
      const t = el("table", "jsimples-stack");
      const hr = el("tr");
      ["", "endereço", "valor", "conteúdo"].forEach((h) => hr.appendChild(el("th", "", h)));
      t.appendChild(el("thead")).appendChild(hr);
      const tb = el("tbody");
      if (!st.M.length) {
        const tr = el("tr");
        const td = el("td", "jsimples-muted", "Pilha vazia.");
        td.colSpan = 4;
        tr.appendChild(td);
        tb.appendChild(tr);
      }
      for (let a = st.M.length - 1; a >= 0; a--) {
        const tr = el("tr");
        const marks = [];
        if (a === st.s) marks.push("S→");
        if (a === st.D) marks.push("D→");
        tr.append(
          el("td", "jsimples-stack-mark", marks.join(" ")),
          el("td", "jsimples-addr", `M[${a}]`),
          el("td", "jsimples-stack-val", stackValue(st.M[a])),
          el("td", "jsimples-stack-desc", text[a])
        );
        if (owner[a] >= 0) tr.classList.add(owner[a] % 2 ? "jsimples-frame-odd" : "jsimples-frame-even");
        if (!(a in v.prevM) || v.prevM[a] !== st.M[a] || a >= v.prevM.length) tr.classList.add("jsimples-changed");
        tb.appendChild(tr);
      }
      t.appendChild(tb);
      v.stackBox.textContent = "";
      v.stackBox.appendChild(t);
      v.prevM = st.M;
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
    btnDebug.addEventListener("click", sourceDebug);
    btnDebugMvs.addEventListener("click", debugProgram);
    btnOver.addEventListener("click", () => srcStep("over"));
    btnInto.addEventListener("click", () => srcStep("into"));
    btnOut.addEventListener("click", () => srcStep("out"));
    btnGo.addEventListener("click", () => srcStep("continue"));
    btnStep.addEventListener("click", () => vm && vm.next());
    btnCont.addEventListener("click", () => {
      if (!vm) return;
      btnStep.hidden = btnCont.hidden = true;
      editor.clearCurrent();
      vm.resume();
    });
    target.addEventListener("keydown", (e) => {
      if (!vm) return;
      if (!btnStep.hidden && e.key === "F10") {
        e.preventDefault();
        vm.next();
      } else if (!btnOver.hidden) {
        const k = e.key === "F10" ? "over" : e.key === "F11" ? (e.shiftKey ? "out" : "into") : e.key === "F8" ? "continue" : null;
        if (k) {
          e.preventDefault();
          srcStep(k);
        }
      }
    });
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

    if (opts.message) line(opts.message, "jsimples-muted");

    if (opts.showMvs) {
      if (doCompile().ok) show("mvs");
    }

    return {
      element: target,
      getCode: editor.get,
      setCode: editor.set,
      compile: doCompile,
      run: runProgram,
      debug: sourceDebug,
      debugMvs: debugProgram,
      stepOver: () => srcStep("over"),
      stepInto: () => srcStep("into"),
      stepOut: () => srcStep("out"),
      continue: () => srcStep("continue"),
      step: () => vm && vm.next(),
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

  global.JSimples = { version: "0.1.0", compile, listing, run, mount, autoMount, indentLevels, reindent };
})(typeof window !== "undefined" ? window : globalThis);
