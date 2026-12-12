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
      let current = null;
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
    const btnDebug = button("🐞 Depurar", "", "Executar passo a passo, vendo cada instrução e a Pilha M");
    const btnStep = button("Passo ↓", "jsimples-primary", "Executar a próxima instrução (F10)");
    const btnCont = button("Continuar ⏵", "", "Executar até o fim, sem parar");
    btnStep.hidden = btnCont.hidden = true;
    const btnStop = button("■ Parar", "jsimples-stop", "Interromper a execução");
    const btnMvs = button("Código MVS", "", "Compilar e mostrar o código da MVS");
    const btnClear = button("Limpar", "", "Limpar a saída");
    btnStop.disabled = true;
    bar.append(btnRun, btnDebug, btnStep, btnCont, btnStop, btnMvs, btnClear);

    // editor
    const edHost = el("div", "jsimples-editor");
    left.append(bar, edHost);

    // painéis de saída (abas)
    const tabs = el("div", "jsimples-tabs");
    const panels = {};
    const tabButtons = {};
    const tabNames = [
      ["out", "Terminal"],
      ["dbg", "Depuração"],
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

    function setRunning(on, debugging) {
      btnRun.disabled = on;
      btnDebug.disabled = on;
      btnStop.disabled = !on;
      btnMvs.disabled = on;
      btnStep.hidden = btnCont.hidden = !debugging;
      target.classList.toggle("jsimples-running", on);
    }

    function startVM(r, debugging) {
      const queue = parseInputs(opts.inputs);
      typeAhead = [];
      setRunning(true, debugging);
      vm = run(r.mvs, {
        step: debugging,
        onPause: debugging ? (st) => renderState(st) : null,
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
      const thisVm = vm;
      vm.done.then((res) => {
        if (debugging) {
          renderState(thisVm.state(), res);
          editor.clearCurrent();
        }
        vm = null;
        setRunning(false, false);
        if (res.status === "ok") {
          line("Programa encerrado.", "jsimples-muted");
        } else {
          line(res.message, res.status === "stopped" ? "jsimples-warn" : "jsimples-error");
        }
      });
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
      startVM(r, false);
    }

    // ---- depurador
    let dbgView = null;

    function debugProgram() {
      if (vm) return;
      clearOut();
      const r = doCompile();
      if (!r.ok) {
        show("out");
        line(r.error, "jsimples-error");
        return;
      }
      buildDebugView(r);
      show("dbg");
      startVM(r, true);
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
    btnDebug.addEventListener("click", debugProgram);
    btnStep.addEventListener("click", () => vm && vm.next());
    btnCont.addEventListener("click", () => {
      if (!vm) return;
      btnStep.hidden = btnCont.hidden = true;
      editor.clearCurrent();
      vm.resume();
    });
    target.addEventListener("keydown", (e) => {
      if (e.key === "F10" && vm && !btnStep.hidden) {
        e.preventDefault();
        vm.next();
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

    if (opts.showMvs) {
      if (doCompile().ok) show("mvs");
    }

    return {
      element: target,
      getCode: editor.get,
      setCode: editor.set,
      compile: doCompile,
      run: runProgram,
      debug: debugProgram,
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

  global.JSimples = { version: "0.1.0", compile, listing, run, mount, autoMount };
})(typeof window !== "undefined" ? window : globalThis);
