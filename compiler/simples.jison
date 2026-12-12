/*
 * Compilador da linguagem Simples para a MVS (Máquina Virtual Simples).
 *
 * Gere lib/simples.js com:   npm run build   (jison compiler/simples.jison -o lib/simples.js)
 *
 * Organização em duas fases:
 *   1. Análise léxica e sintática (seções /lex e de regras abaixo): cada regra só monta
 *      um nó da árvore sintática abstrata (AST), sem gerar código.
 *   2. Análise semântica e geração de código (função gerarPrograma, no bloco %{ %}):
 *      percorre a AST, confere tipos e declarações e emite as instruções da MVS.
 *
 * Tipos: inteiro, real, logico, literal, vetores (inteiro v[10], matrizes m[3][4])
 * e registros (def ... fimdef Nome; registro Nome x). Cada posição da Pilha M guarda
 * um valor completo de um tipo básico; vetores e registros ocupam posições consecutivas.
 * O acesso por endereço calculado (v[i], a.campo em parâmetro ref) usa temporários do
 * escopo (@endereço, @elemento e @base) e as instruções CRVI/ARMI, como na MVS do JSimples v2.
 */

%{

/* ===================================================================== erros */

function erro(loc, mensagem) {
    const linha = loc ? loc.first_line : "?";
    const coluna = loc ? loc.first_column : "?";
    throw new Error(`ERROR [${linha}:${coluna}] ${mensagem}`);
}

const NOMES_TOKENS = {
    T_PROGRAM: "programa", T_START: "inicio", T_END: "fimprograma", T_READ: "leia",
    T_PRINT: "escreva", T_IF: "se", T_THEN: "entao", T_ELSE: "senao", T_ENDIF: "fimse",
    T_WHILE: "enquanto", T_DO: "faca", T_ENDWHILE: "fimenquanto", T_PLUS: "+",
    T_MINUS: "-", T_TIMES: "*", T_DIV: "div", T_SLASH: "/", T_ATRIB: "<-", T_GREATER: ">",
    T_LESS: "<", T_EQUAL: "=", T_AND: "e", T_OR: "ou", T_NOT: "nao", T_OPEN: "(",
    T_CLOSE: ")", T_LBRACKET: "[", T_RBRACKET: "]", T_DOT: ".", T_INTEGER: "inteiro",
    T_LOGIC: "logico", T_REAL: "real", T_LITERAL: "literal", T_T: "V", T_F: "F",
    T_PROC: "proc", T_ENDPROC: "fimproc", T_REF: "ref", T_FUNC: "func", T_ENDFUNC: "fimfunc",
    T_DEF: "def", T_ENDDEF: "fimdef", T_RECORD: "registro", T_ROUTINE_START: "nome de rotina",
    T_IDENTIFIER: "identificador", T_NUMBER: "número", T_REALNUM: "número real",
    T_STRING: "texto entre aspas", EOF: "fim do arquivo", T_EOL: "fim da linha"
};

parser.parseError = function (str, hash) {
    /* hash.line é a linha (base 0) do símbolo problemático; hash.loc é a do anterior */
    const linha = (hash.line || 0) + 1;
    const loc = hash.loc && hash.loc.last_line === linha
        ? { first_line: linha, first_column: hash.loc.last_column }
        : { first_line: linha, first_column: 0 };
    let mensagem;
    if (hash.expected) {
        const esperado = hash.expected
            .map((t) => t.replace(/'/g, ""))
            .map((t) => NOMES_TOKENS[t] || t);
        const achado = hash.token === "EOF" || hash.token === 1 ? "fim do arquivo" : `"${hash.text}"`;
        mensagem = `Erro de sintaxe: encontrado ${achado}, esperado ${esperado.join(", ")}.`;
        if (hash.expected.includes("'T_EOL'") && /^(\+|-|\*|\/|div|<|>|=|e|ou)$/.test(hash.text))
            mensagem = `Erro de sintaxe: encontrado "${hash.text}" no escreva. Os itens do escreva são separados por espaço; uma expressão com operadores deve ficar entre parênteses, como (x + 1).`;
    } else {
        /* erro léxico: str traz o trecho do programa e uma linha com ^ sob o símbolo */
        const linhas = str.split("\n");
        const col = linhas.length > 2 ? linhas[2].indexOf("^") : -1;
        const simbolo = col >= 0 ? (linhas[1] || "").charAt(col) : "";
        mensagem = simbolo === '"'
            ? "Texto sem as aspas de fechamento (o literal deve terminar na mesma linha)."
            : `Símbolo não reconhecido: "${simbolo}".`;
    }
    erro(loc, mensagem);
};

/* ======================================================================= AST */

const no = (tipo, loc, props) => Object.assign({ no: tipo, loc }, props);

/* ===================================================================== tipos */

const INTEIRO = { k: "inteiro" };
const REAL = { k: "real" };
const LOGICO = { k: "logico" };
const LITERAL = { k: "literal" };
const BASICOS = { inteiro: INTEIRO, real: REAL, logico: LOGICO, literal: LITERAL };

const ehBasico = (t) => !!t && t.k in BASICOS;
const ehNumero = (t) => t === INTEIRO || t === REAL;
const tamanho = (t) => (t.k === "vetor" ? t.n * tamanho(t.elem) : t.k === "registro" ? t.tam : 1);

function nomeTipo(t) {
    if (!t) return "";
    if (t.k === "vetor") {
        let dims = "";
        let x = t;
        while (x.k === "vetor") { dims += `[${x.n}]`; x = x.elem; }
        return nomeTipo(x) + dims;
    }
    if (t.k === "registro") return `registro ${t.nome}`;
    return t.k;
}

function mesmoTipo(a, b) {
    if (a === b) return true;
    if (a.k !== b.k) return false;
    if (a.k === "vetor") return a.n === b.n && mesmoTipo(a.elem, b.elem);
    if (a.k === "registro") return a.nome === b.nome;
    return true;
}

/* destino recebe origem? (inteiro é promovido a real) */
const atribuivel = (destino, origem) =>
    ehBasico(destino) && (destino === origem || (destino === REAL && origem === INTEIRO));

/* lista das posições básicas de um vetor ou registro, em ordem: [{ desl, tipo }] */
function folhas(t, desl = 0, saida = []) {
    if (t.k === "vetor") {
        const passo = tamanho(t.elem);
        for (let i = 0; i < t.n; i++) folhas(t.elem, desl + i * passo, saida);
    } else if (t.k === "registro") {
        for (const c of t.campos) folhas(c.tipo, desl + c.desl, saida);
    } else {
        saida.push({ desl, tipo: t });
    }
    return saida;
}

/* nomes de cada posição de uma variável: v[0], v[1], p.x, turma[2].notas[1]... */
function nomesPosicoes(nome, t, saida = []) {
    if (t.k === "vetor") for (let i = 0; i < t.n; i++) nomesPosicoes(`${nome}[${i}]`, t.elem, saida);
    else if (t.k === "registro") for (const c of t.campos) nomesPosicoes(`${nome}.${c.nome}`, c.tipo, saida);
    else saida.push(nome);
    return saida;
}

/* valor inicial de cada posição: 0 (inteiro, real), F (logico) e "" (literal) */
const valorInicial = (t) => (t.k === "logico" ? false : t.k === "literal" ? "" : 0);
function valoresIniciais(t, saida = []) {
    if (t.k === "vetor") for (let i = 0; i < t.n; i++) valoresIniciais(t.elem, saida);
    else if (t.k === "registro") for (const c of t.campos) valoresIniciais(c.tipo, saida);
    else saida.push(valorInicial(t));
    return saida;
}

/* =================================================== listagem do código MVS */

function formatarInstrucao(r) {
    let p = r.parameter;
    if (p === null || p === undefined) p = "";
    else if (p === true) p = "V";
    else if (p === false) p = "F";
    else if (r.instruction === "CRCT" && typeof p === "string") p = JSON.stringify(p);
    if (r.value !== undefined) p += " " + (r.value === false ? "F" : r.value === true ? "V" : JSON.stringify(r.value));
    return `${r.label ?? ""}\t${r.instruction}\t${p}`;
}

/* ===================================================== geração de código */

function gerarPrograma(prog) {
    let rotulo = 0;
    const tipos = new Map();      // registros definidos: nome -> tipo
    const globais = new Map();    // variáveis globais: nome -> símbolo
    const rotinas = new Map();    // procedimentos e funções: nome -> símbolo
    const tabela = [];            // tabela de símbolos exibida pela interface

    let escopo = null;            // escopo em compilação
    let codigo = null;            // vetor de instruções do escopo em compilação

    const emitir = (instrucao, parametro, loc, rot) => {
        const l = loc || {};
        codigo.push({
            label: rot ?? null,
            instruction: instrucao,
            parameter: parametro === undefined ? null : parametro,
            first_line: l.first_line || 0, last_line: l.last_line || 0,
            first_column: l.first_column || 0, last_column: l.last_column || 0,
        });
    };

    /* ---------------------------------------------------- declarações */

    function resolverTipo(ts, dims, permitirAgregado = true) {
        let t;
        if (ts.registro) {
            t = tipos.get(ts.registro);
            if (!t) erro(ts.loc, `Registro "${ts.registro}" não definido.`);
        } else {
            t = BASICOS[ts.basico];
        }
        for (let i = dims.length - 1; i >= 0; i--) {
            if (dims[i].n < 1) erro(dims[i].loc, "O tamanho do vetor deve ser maior que zero.");
            t = { k: "vetor", n: dims[i].n, elem: t };
        }
        if (!permitirAgregado && !ehBasico(t)) erro(ts.loc, "Uma função só devolve tipo básico (inteiro, real, logico ou literal).");
        return t;
    }

    function definirRegistro(d) {
        if (tipos.has(d.nome)) erro(d.locNome, `Registro "${d.nome}" já definido.`);
        const campos = [];
        let desl = 0;
        for (const dec of d.campos) {
            for (const item of dec.itens) {
                if (campos.some((c) => c.nome === item.nome))
                    erro(item.loc, `Campo "${item.nome}" repetido no registro.`);
                const tipo = resolverTipo(dec.tipo, item.dims);
                campos.push({ nome: item.nome, tipo, desl });
                desl += tamanho(tipo);
            }
        }
        tipos.set(d.nome, { k: "registro", nome: d.nome, campos, tam: desl });
        const id = `registro:${d.nome}`;
        tabela.push({ id, nome: d.nome, categoria: "registro", tipo: `${campos.length} campos`, escopo: "global", endereco: "", tamanho: desl });
        for (const c of campos)
            tabela.push({ pai: id, nome: c.nome, categoria: "campo", tipo: nomeTipo(c.tipo), escopo: d.nome, endereco: `+${c.desl}`, tamanho: tamanho(c.tipo) });
    }

    function declararVariaveis(decls, tabelaVars, global, nomeEscopo, nomes, pai, iniciais) {
        let endereco = 0;
        for (const d of decls) {
            if (d.no === "def") {
                if (!global) erro(d.loc, "Registros devem ser definidos no início do programa, antes das rotinas.");
                definirRegistro(d);
                continue;
            }
            for (const item of d.itens) {
                if (tabelaVars.has(item.nome) || (global && rotinas.has(item.nome)))
                    erro(item.loc, "Nome de variável já declarada.");
                const tipo = resolverTipo(d.tipo, item.dims);
                tabelaVars.set(item.nome, { nome: item.nome, tipo, escopo: global ? "global" : "local", endereco, ref: false });
                tabela.push({ pai, nome: item.nome, categoria: "variável", tipo: nomeTipo(tipo), escopo: global ? "global" : "local", endereco, tamanho: tamanho(tipo) });
                nomes.push(...nomesPosicoes(item.nome, tipo));
                iniciais.push(...valoresIniciais(tipo));
                endereco += tamanho(tipo);
            }
        }
        return endereco;
    }

    /* Temporários de endereço do escopo, criados no primeiro acesso calculado.
       @endereço e @elemento nascem juntos; @base só na cópia de agregado calculado. */
    /* AMEM n reserva n posições com 0; AMEM n v, com o valor v. Posições seguidas com o
       mesmo valor inicial ficam num só AMEM. */
    function alocar(iniciais, n, loc) {
        let i = 0;
        while (i < n) {
            const v = iniciais[i] === undefined ? 0 : iniciais[i];
            let j = i + 1;
            while (j < n && (iniciais[j] === undefined ? 0 : iniciais[j]) === v) j++;
            emitir("AMEM", j - i, loc);
            if (v !== 0) codigo[codigo.length - 1].value = v;
            i = j;
        }
    }

    function temporario(nome) {
        if (!escopo.temps[nome]) {
            const criar = (n) => {
                const endereco = escopo.nvars++;
                escopo.temps[n] = escopo.global
                    ? { guardar: ["ARZG", endereco], carregar: ["CRVG", endereco], d: endereco + 1 }
                    : { guardar: ["ARZL", endereco], carregar: ["CRVL", endereco], d: endereco };
                tabela.push({ pai: escopo.pai, nome: n, categoria: "temporário", tipo: "endereço", escopo: escopo.global ? "global" : "local", endereco, tamanho: 1 });
                escopo.nomes[endereco] = n;
                escopo.iniciais[endereco] = 0;
            };
            if (nome === "@base") criar("@base");
            else { criar("@endereço"); criar("@elemento"); }
        }
        return escopo.temps[nome];
    }

    /* ------------------------------------------------------- variáveis */

    function buscarVariavel(nome, loc) {
        if (escopo.vars.has(nome)) return escopo.vars.get(nome);
        if (escopo.rotina && escopo.rotina.categoria === "função" && escopo.rotina.nome === nome)
            return { nome, tipo: escopo.rotina.tipo, escopo: "retorno", endereco: escopo.rotina.enderecoRetorno };
        if (globais.has(nome)) return globais.get(nome);
        if (rotinas.has(nome)) erro(loc, `"${nome}" é uma rotina: chame-a com parênteses, sem espaço antes, como ${nome}(...).`);
        erro(loc, `A variável "${nome}" não foi declarada.`);
    }

    /* Analisa um acesso (x, v[i], a.b.c, m[i][j]...).
       Devolve { tipo, simbolo, base, partes }: base é o deslocamento fixo somado ao
       endereço da variável; partes são os trechos que só se conhecem na execução. */
    function analisarAcesso(lv) {
        const s = buscarVariavel(lv.nome, lv.loc);
        let tipo = s.tipo;
        let base = 0;
        const partes = [];
        for (const seg of lv.caminho) {
            if (seg.indice) {
                if (tipo.k !== "vetor") erro(seg.loc, `"${lv.nome}" não é um vetor nesse ponto.`);
                const ind = seg.indice;
                if (ind.no === "num" && (ind.valor < 0 || ind.valor >= tipo.n))
                    erro(ind.loc, `Índice ${ind.valor} fora do vetor (0 a ${tipo.n - 1}).`);
                partes.push({ indice: ind, passo: tamanho(tipo.elem), loc: seg.loc });
                tipo = tipo.elem;
            } else {
                if (tipo.k !== "registro") erro(seg.loc, `"${seg.campo}" não é campo: o valor não é um registro.`);
                const c = tipo.campos.find((f) => f.nome === seg.campo);
                if (!c) erro(seg.loc, `O registro ${tipo.nome} não tem o campo "${seg.campo}".`);
                if (partes.length) partes.push({ desl: c.desl });
                else base += c.desl;
                tipo = c.tipo;
            }
        }
        return { tipo, simbolo: s, base, partes, loc: lv.loc };
    }

    const ehFixo = (a) => !a.partes.length && !a.simbolo.ref && a.simbolo.escopo !== "retorno";
    const ehRefDireto = (a) => a.simbolo.ref && !a.partes.length && a.base === 0;
    const instrFixa = (s, global, local) => (s.escopo === "global" ? global : local);

    /* empilha o endereço absoluto do acesso */
    function empilharEndereco(a) {
        const s = a.simbolo;
        if (s.escopo === "retorno") erro(a.loc, "O nome da função não pode ser usado como endereço.");
        if (s.ref) {
            emitir("CRVL", s.endereco, a.loc);
            if (a.base) { emitir("CRCT", a.base, a.loc); emitir("SOMA", null, a.loc); }
        } else if (s.escopo === "global") {
            emitir("CREG", s.endereco + a.base, a.loc);
        } else {
            emitir("CREL", s.endereco + a.base, a.loc);
        }
        for (const p of a.partes) {
            if (p.indice) {
                const t = gerarExpressao(p.indice);
                if (t !== INTEIRO) erro(p.indice.loc, "O índice do vetor deve ser inteiro.");
                if (p.passo > 1) { emitir("CRCT", p.passo, p.loc); emitir("MULT", null, p.loc); }
                emitir("SOMA", null, p.loc);
            } else if (p.desl) {
                emitir("CRCT", p.desl, a.loc);
                emitir("SOMA", null, a.loc);
            }
        }
    }

    /* empilha o valor (básico) do acesso */
    function carregar(a) {
        const s = a.simbolo;
        if (s.escopo === "retorno") erro(a.loc, `Para chamar a função escreva ${s.nome}(...).`);
        if (ehFixo(a)) emitir(instrFixa(s, "CRVG", "CRVL"), s.endereco + a.base, a.loc);
        else if (ehRefDireto(a)) emitir("CRVI", s.endereco, a.loc);
        else {
            empilharEndereco(a);
            const t = temporario("@elemento");
            emitir(t.guardar[0], t.guardar[1], a.loc);
            emitir("CRVI", t.d, a.loc);
        }
    }

    /* Prepara uma gravação e devolve a função que, com o valor já no topo, o armazena.
       O endereço calculado (se houver) é feito antes da expressão e guardado em @endereço. */
    function prepararGravacao(a) {
        const s = a.simbolo;
        if (s.escopo === "retorno") return () => emitir("ARZL", s.endereco, a.loc);
        if (ehFixo(a)) return () => emitir(instrFixa(s, "ARZG", "ARZL"), s.endereco + a.base, a.loc);
        if (ehRefDireto(a)) return () => emitir("ARMI", s.endereco, a.loc);
        empilharEndereco(a);
        const t = temporario("@endereço");
        emitir(t.guardar[0], t.guardar[1], a.loc);
        return () => emitir("ARMI", t.d, a.loc);
    }

    /* ------------------------------------- vetores e registros inteiros */

    /* "alça" para percorrer as posições de um vetor ou registro inteiro */
    function alca(a, nomeTemp) {
        const s = a.simbolo;
        if (ehFixo(a)) return { fixo: true, s, endereco: s.endereco + a.base };
        if (ehRefDireto(a)) return { carregar: ["CRVL", s.endereco], d: s.endereco };
        empilharEndereco(a);
        const t = temporario(nomeTemp);
        emitir(t.guardar[0], t.guardar[1], a.loc);
        return { carregar: t.carregar, d: t.d };
    }

    /* calcula base + desl e o guarda em @elemento; devolve o deslocamento para CRVI/ARMI */
    function enderecoElemento(h, desl, loc) {
        emitir(h.carregar[0], h.carregar[1], loc);
        emitir("CRCT", desl, loc);
        emitir("SOMA", null, loc);
        const t = temporario("@elemento");
        emitir(t.guardar[0], t.guardar[1], loc);
        return t.d;
    }

    function carregarElemento(h, desl, loc) {
        if (h.fixo) emitir(instrFixa(h.s, "CRVG", "CRVL"), h.endereco + desl, loc);
        else if (desl === 0) emitir("CRVI", h.d, loc);
        else emitir("CRVI", enderecoElemento(h, desl, loc), loc);
    }

    function gravarElemento(h, desl, loc) {
        if (h.fixo) emitir(instrFixa(h.s, "ARZG", "ARZL"), h.endereco + desl, loc);
        else if (desl === 0) emitir("ARMI", h.d, loc);
        else emitir("ARMI", enderecoElemento(h, desl, loc), loc);
    }

    /* argumento de LEIA: o tipo do valor esperado (inteiro fica sem argumento) */
    const LEIA_PARAM = { inteiro: null, real: "real", logico: "logico", literal: "literal" };

    /* ------------------------------------------------------ expressões */

    function gerarExpressao(e) {
        switch (e.no) {
            case "num": emitir("CRCT", e.valor, e.loc); return INTEIRO;
            case "real": emitir("CRCT", e.valor, e.loc); return REAL;
            case "texto": emitir("CRCT", e.valor, e.loc); return LITERAL;
            case "logico": emitir("CRCT", e.valor, e.loc); return LOGICO;
            case "paren": return gerarExpressao(e.expr);
            case "acesso": {
                const a = analisarAcesso(e.acesso);
                if (!ehBasico(a.tipo))
                    erro(e.loc, `${nomeTipo(a.tipo)} não pode ser usado numa expressão: use um elemento ou um campo.`);
                carregar(a);
                return a.tipo;
            }
            case "chamada": return gerarChamada(e, true).tipo;
            case "nao": {
                if (gerarExpressao(e.expr) !== LOGICO) erro(e.loc, "O operador nao exige um valor lógico.");
                emitir("NEGA", null, e.loc);
                return LOGICO;
            }
            case "bin": return gerarBinaria(e);
        }
        throw new Error("nó de expressão desconhecido: " + e.no);
    }

    function gerarBinaria(e) {
        const a = gerarExpressao(e.esq);
        const b = gerarExpressao(e.dir);
        const incompat = () => erro(e.loc, `Incompatibilidade de tipo: ${nomeTipo(a)} ${e.op} ${nomeTipo(b)}.`);
        const num = ehNumero(a) && ehNumero(b);
        const tipoNum = a === REAL || b === REAL ? REAL : INTEIRO;
        let instr, tipo;
        switch (e.op) {
            case "+":
                if (num) tipo = tipoNum;
                else if (a === LITERAL && b === LITERAL) tipo = LITERAL;
                else incompat();
                instr = "SOMA"; break;
            case "-": if (!num) incompat(); tipo = tipoNum; instr = "SUBT"; break;
            case "*": if (!num) incompat(); tipo = tipoNum; instr = "MULT"; break;
            case "div": if (a !== INTEIRO || b !== INTEIRO) incompat(); tipo = INTEIRO; instr = "DIVI"; break;
            case "/": if (!num) incompat(); tipo = REAL; instr = "DIVR"; break;
            case ">": case "<":
                if (!num && !(a === LITERAL && b === LITERAL)) incompat();
                tipo = LOGICO; instr = e.op === ">" ? "CMMA" : "CMME"; break;
            case "=":
                if (!num && !(ehBasico(a) && a === b)) incompat();
                tipo = LOGICO; instr = "CMIG"; break;
            case "e": case "ou":
                if (a !== LOGICO || b !== LOGICO) incompat();
                tipo = LOGICO; instr = e.op === "e" ? "CONJ" : "DISJ"; break;
        }
        emitir(instr, null, e.loc);
        return tipo;
    }

    /* --------------------------------------------------------- chamadas */

    function gerarChamada(c, comoFuncao) {
        const r = rotinas.get(c.nome);
        if (!r) erro(c.loc, `A rotina "${c.nome}" não foi declarada.`);
        if (comoFuncao && r.categoria !== "função") erro(c.loc, `O procedimento "${c.nome}" não devolve valor.`);
        if (!comoFuncao && r.categoria === "função") erro(c.loc, `A função "${c.nome}" devolve um valor: use-a numa expressão.`);
        if (c.args.length !== r.params.length)
            erro(c.loc, `Quantidade de parâmetros errada! ${c.nome} espera ${r.params.length} e recebeu ${c.args.length}.`);
        if (comoFuncao) alocar([valorInicial(r.tipo)], 1, c.loc);
        c.args.forEach((arg, i) => {
            const p = r.params[i];
            if (p.ref) {
                if (arg.no !== "acesso")
                    erro(arg.loc, "Tipo errado de parâmetro. Espera-se uma referência de uma variável.");
                const a = analisarAcesso(arg.acesso);
                if (!mesmoTipo(a.tipo, p.tipo))
                    erro(arg.loc, `Tipo errado de parâmetro: esperado ${nomeTipo(p.tipo)}, recebido ${nomeTipo(a.tipo)}.`);
                empilharEndereco(a);
            } else {
                const t = gerarExpressao(arg);
                if (!atribuivel(p.tipo, t))
                    erro(arg.loc, `Tipo errado de parâmetro: esperado ${nomeTipo(p.tipo)}, recebido ${nomeTipo(t)}.`);
            }
        });
        emitir("SVCP", null, c.loc);
        emitir("DSVS", `L${r.rotulo}`, c.loc);
        return r;
    }

    /* --------------------------------------------------------- comandos */

    /* A primeira instrução de cada comando leva stmt = linha do comando: é onde o
       depurador de alto nível para (Próxima, Entrar, Sair, pontos de parada). */
    function gerarComandos(lista) {
        for (const c of lista) {
            const inicio = codigo.length;
            gerarComando(c);
            if (codigo.length > inicio) codigo[inicio].stmt = c.loc.first_line;
        }
    }

    /* variáveis visíveis num escopo, para o depurador: { nome, tipo, endereco, ref, categoria } */
    const variaveisDe = (vars, categoria) =>
        [...vars.values()].map((v) => ({
            nome: v.nome, tipo: v.tipo, endereco: v.endereco, ref: !!v.ref,
            categoria: v.endereco < 0 ? "parâmetro" : categoria,
        }));

    function gerarComando(c) {
        switch (c.no) {
            case "atribuicao": {
                const a = analisarAcesso(c.destino);
                if (!ehBasico(a.tipo)) {
                    /* cópia de vetor ou registro inteiro, posição por posição */
                    if (c.expr.no !== "acesso")
                        erro(c.loc, `Só se atribui ${nomeTipo(a.tipo)} a partir de outra variável do mesmo tipo.`);
                    const o = analisarAcesso(c.expr.acesso);
                    if (!mesmoTipo(a.tipo, o.tipo))
                        erro(c.loc, `Incompatibilidade de tipo: ${nomeTipo(a.tipo)} <- ${nomeTipo(o.tipo)}.`);
                    const destino = alca(a, "@endereço");
                    const origem = alca(o, "@base");
                    for (const f of folhas(a.tipo)) {
                        carregarElemento(origem, f.desl, c.loc);
                        gravarElemento(destino, f.desl, c.loc);
                    }
                    return;
                }
                const gravar = prepararGravacao(a);
                const t = gerarExpressao(c.expr);
                if (!atribuivel(a.tipo, t))
                    erro(c.expr.loc, `Incompatibilidade de tipo: ${nomeTipo(a.tipo)} <- ${nomeTipo(t)}.`);
                gravar();
                return;
            }
            case "leia": {
                const a = analisarAcesso(c.destino);
                if (ehBasico(a.tipo)) {
                    if (ehFixo(a) || ehRefDireto(a) || a.simbolo.escopo === "retorno") {
                        emitir("LEIA", LEIA_PARAM[a.tipo.k], c.loc);
                        prepararGravacao(a)();
                    } else {
                        const gravar = prepararGravacao(a);
                        emitir("LEIA", LEIA_PARAM[a.tipo.k], c.loc);
                        gravar();
                    }
                    return;
                }
                const h = alca(a, "@endereço");
                for (const f of folhas(a.tipo)) {
                    emitir("LEIA", LEIA_PARAM[f.tipo.k], c.loc);
                    gravarElemento(h, f.desl, c.loc);
                }
                return;
            }
            /* Empilha os n valores e um único ESCR n os escreve na mesma linha, um após o
               outro, pulando linha no fim. Os elementos de um vetor ou registro inteiro
               saem separados por espaço (CRCT " " entre eles). */
            case "escreva": {
                let n = 0;
                for (const e of c.exprs) {
                    if (e.no === "acesso") {
                        const a = analisarAcesso(e.acesso);
                        if (!ehBasico(a.tipo)) {
                            const h = alca(a, "@endereço");
                            folhas(a.tipo).forEach((f, k) => {
                                if (k > 0) {
                                    emitir("CRCT", " ", e.loc);
                                    n++;
                                }
                                carregarElemento(h, f.desl, e.loc);
                                n++;
                            });
                            continue;
                        }
                    }
                    gerarExpressao(e);
                    n++;
                }
                emitir("ESCR", n > 1 ? n : null, c.loc);
                return;
            }
            case "se": {
                if (gerarExpressao(c.cond) !== LOGICO)
                    erro(c.locEntao, "Incompatibilidade de tipo: a condição do se deve ser lógica.");
                const senao = ++rotulo;
                emitir("DSVF", `L${senao}`, c.locEntao);
                gerarComandos(c.entao);
                const fim = ++rotulo;
                emitir("DSVS", `L${fim}`, c.locSenao);
                emitir("NADA", null, c.locSenao, `L${senao}`);
                gerarComandos(c.senao);
                emitir("NADA", null, c.locFim, `L${fim}`);
                return;
            }
            case "enquanto": {
                const inicio = ++rotulo;
                emitir("NADA", null, c.loc, `L${inicio}`);
                if (gerarExpressao(c.cond) !== LOGICO)
                    erro(c.locFaca, "Incompatibilidade de tipo: a condição do enquanto deve ser lógica.");
                const fim = ++rotulo;
                emitir("DSVF", `L${fim}`, c.locFaca);
                gerarComandos(c.corpo);
                emitir("DSVS", `L${inicio}`, c.locFim);
                emitir("NADA", null, c.locFim, `L${fim}`);
                return;
            }
            case "chamada":
                gerarChamada(c, false);
                return;
        }
        throw new Error("nó de comando desconhecido: " + c.no);
    }

    /* ---------------------------------------------------------- rotinas */

    function gerarRotina(rt) {
        if (rotinas.has(rt.nome) || globais.has(rt.nome)) erro(rt.locNome, `O nome "${rt.nome}" já foi declarado.`);
        const ehFuncao = rt.no === "func";
        const simbolo = {
            nome: rt.nome,
            categoria: ehFuncao ? "função" : "procedimento",
            tipo: ehFuncao ? resolverTipo(rt.tipo, [], false) : null,
            rotulo: ++rotulo,
            params: [],
        };
        /* parâmetros abaixo de D: o último em D-3, o anterior em D-4... */
        const vars = new Map();
        const n = rt.params.length;
        rt.params.forEach((p, i) => {
            const tipo = resolverTipo(p.tipo, p.dims);
            if (!ehBasico(tipo) && !p.ref)
                erro(p.loc, "Vetores e registros só podem ser passados por referência (ref).");
            if (vars.has(p.nome)) erro(p.loc, "Nome do parâmetro já declarado nesse escopo.");
            vars.set(p.nome, { nome: p.nome, tipo, escopo: "local", endereco: -3 - (n - 1 - i), ref: p.ref });
            simbolo.params.push({ tipo, ref: p.ref });
        });
        simbolo.enderecoRetorno = -n - 3;
        rotinas.set(rt.nome, simbolo);
        const id = `rotina:${rt.nome}`;
        tabela.push({
            id, nome: rt.nome, categoria: simbolo.categoria, tipo: simbolo.tipo ? nomeTipo(simbolo.tipo) : "",
            escopo: "global", endereco: ehFuncao ? simbolo.enderecoRetorno : "", rotulo: `L${simbolo.rotulo}`,
            parametros: simbolo.params.map((p) => (p.ref ? "ref " : "") + nomeTipo(p.tipo)).join(", "),
        });
        const params = {};
        for (const [nome, s] of vars) {
            tabela.push({ pai: id, nome, categoria: "parâmetro", tipo: nomeTipo(s.tipo), escopo: "local", endereco: s.endereco, mecanismo: s.ref ? "referência" : "valor" });
            params[s.endereco] = s.ref ? `${nome} (ref: endereço)` : nome;
        }

        const nomesLocais = [];
        const iniciaisLocais = [];
        const nlocais = declararVariaveis(rt.decls, vars, false, rt.nome, nomesLocais, id, iniciaisLocais);
        escopo = { nome: rt.nome, global: false, vars, nvars: nlocais, temps: {}, rotina: simbolo, nomes: nomesLocais, pai: id, iniciais: iniciaisLocais };
        const corpo = [];
        codigo = corpo;
        gerarComandos(rt.corpo);

        /* o AMEM vem depois do corpo porque os temporários só são conhecidos agora */
        const saida = [];
        codigo = saida;
        emitir("ENSP", null, rt.loc, `L${simbolo.rotulo}`);
        alocar(escopo.iniciais, escopo.nvars, rt.locInicio);
        saida.push(...corpo);
        const fim = saida.length;
        if (escopo.nvars > 0) emitir("DMEM", escopo.nvars, rt.locFim);
        emitir("RTSP", n, rt.locFim);
        saida[fim].stmt = rt.locFim.first_line;
        const variaveis = variaveisDe(vars, "local");
        if (ehFuncao)
            variaveis.unshift({ nome: rt.nome, tipo: simbolo.tipo, endereco: simbolo.enderecoRetorno, ref: false, categoria: "retorno" });
        memoria.rotinas[`L${simbolo.rotulo}`] = {
            nome: rt.nome, categoria: simbolo.categoria, nparams: n, params,
            retorno: ehFuncao ? simbolo.enderecoRetorno : null, locais: nomesLocais.slice(0, escopo.nvars),
            variaveis,
        };
        return saida;
    }

    /* --------------------------------------------------------- programa */

    /* mapa da memória para o depurador: nome de cada posição global e de cada quadro */
    const memoria = { globais: [], rotinas: {} };
    const iniciaisGlobais = [];
    const nglobais = declararVariaveis(prog.decls, globais, true, "global", memoria.globais, undefined, iniciaisGlobais);

    const codigoRotinas = [];
    for (const rt of prog.rotinas) codigoRotinas.push(...gerarRotina(rt));

    escopo = { nome: "global", global: true, vars: globais, nvars: nglobais, temps: {}, rotina: null, nomes: memoria.globais, iniciais: iniciaisGlobais };
    const principal = [];
    codigo = principal;
    gerarComandos(prog.corpo);

    const mvs = [];
    codigo = mvs;
    emitir("INPP", null, prog.loc);
    alocar(escopo.iniciais, escopo.nvars, prog.loc);
    if (codigoRotinas.length) {
        emitir("DSVS", "L0", prog.loc);
        mvs.push(...codigoRotinas);
        emitir("NADA", null, prog.locInicio, "L0");
    }
    mvs.push(...principal);
    const fim = mvs.length;
    if (escopo.nvars > 0) emitir("DMEM", escopo.nvars, prog.locFim);
    emitir("FIMP", null, prog.locFim);
    mvs[fim].stmt = prog.locFim.first_line;
    memoria.variaveis = variaveisDe(globais, "global");

    return { syntaxTree: prog, mvs, symbolTable: tabela, memory: memoria };
}

%}

/* ======================================================= análise léxica */

%lex
/* escrita: depois de "escreva", a quebra de linha (fora de parênteses) vira T_EOL e
   encerra a lista de itens do comando */
%s escrita
%%

<escrita>[ \t\r]+       /* espaços */
<escrita>\n             if (!this.parens) { this.popState(); return 'T_EOL'; }
<escrita><<EOF>>        this.popState(); return 'T_EOL';
\s+                     /* espaços e quebras de linha */
"//".*                  /* comentário até o fim da linha */

"fimprograma"           return 'T_END';
"programa"              return 'T_PROGRAM';
"inicio"                return 'T_START';

"leia"                  return 'T_READ';
"escreva"               this.begin('escrita'); this.parens = 0; return 'T_PRINT';

"senao"                 return 'T_ELSE';
"se"                    return 'T_IF';
"entao"                 return 'T_THEN';
"fimse"                 return 'T_ENDIF';

"enquanto"              return 'T_WHILE';
"faca"                  return 'T_DO';
"fimenquanto"           return 'T_ENDWHILE';

"<-"                    return 'T_ATRIB';
"+"                     return 'T_PLUS';
"-"                     return 'T_MINUS';
"*"                     return 'T_TIMES';
"/"                     return 'T_SLASH';
"div"                   return 'T_DIV';

">"                     return 'T_GREATER';
"<"                     return 'T_LESS';
"="                     return 'T_EQUAL';

"e"                     return 'T_AND';
"ou"                    return 'T_OR';
"nao"                   return 'T_NOT';

"("                     this.parens = (this.parens || 0) + 1; return 'T_OPEN';
")"                     if (this.parens) this.parens--; return 'T_CLOSE';
"["                     return 'T_LBRACKET';
"]"                     return 'T_RBRACKET';
"."                     return 'T_DOT';

"inteiro"               return 'T_INTEGER';
"logico"                return 'T_LOGIC';
"real"                  return 'T_REAL';
"literal"               return 'T_LITERAL';
"V"                     return 'T_T';
"F"                     return 'T_F';

"fimdef"                return 'T_ENDDEF';
"def"                   return 'T_DEF';
"registro"              return 'T_RECORD';

"fimproc"               return 'T_ENDPROC';
"proc"                  return 'T_PROC';
"ref"                   return 'T_REF';
"fimfunc"               return 'T_ENDFUNC';
"func"                  return 'T_FUNC';

<<EOF>>                 return 'EOF';

[a-zA-Z_][a-zA-Z0-9_]*(?=\()   return 'T_ROUTINE_START';
[a-zA-Z_][a-zA-Z0-9_]*         return 'T_IDENTIFIER';

[0-9]+[.,][0-9]+        return 'T_REALNUM';
[0-9]+                  return 'T_NUMBER';
\"[^"\n]*\"             yytext = yytext.slice(1, -1); return 'T_STRING';

/lex

%left T_AND T_OR
%left T_EQUAL
%left T_GREATER T_LESS
%left T_PLUS T_MINUS
%left T_TIMES T_DIV T_SLASH

%start programa
%%

/* ===================================================== análise sintática */

programa
    : T_PROGRAM T_IDENTIFIER declaracoes rotinas T_START comandos T_END EOF
        {
            const resultado = gerarPrograma(no("programa", @1, {
                nome: $2, decls: $3, rotinas: $4, corpo: $6, locInicio: @5, locFim: @7
            }));
            if (typeof window === "undefined")
                for (const r of resultado.mvs) console.log(formatarInstrucao(r));
            return resultado;
        }
    ;

declaracoes
    : /* vazio */                { $$ = []; }
    | declaracoes declaracao     { $$ = $1.concat([$2]); }
    ;

declaracao
    : tipo itens
        { $$ = no("vars", @1, { tipo: $1, itens: $2 }); }
    | T_DEF campos T_ENDDEF T_IDENTIFIER
        { $$ = no("def", @1, { campos: $2, nome: $4, locNome: @4 }); }
    ;

campos
    : tipo itens                 { $$ = [no("vars", @1, { tipo: $1, itens: $2 })]; }
    | campos tipo itens          { $$ = $1.concat([no("vars", @2, { tipo: $2, itens: $3 })]); }
    ;

tipo
    : T_INTEGER                  { $$ = { basico: "inteiro", loc: @1 }; }
    | T_LOGIC                    { $$ = { basico: "logico", loc: @1 }; }
    | T_REAL                     { $$ = { basico: "real", loc: @1 }; }
    | T_LITERAL                  { $$ = { basico: "literal", loc: @1 }; }
    | T_RECORD T_IDENTIFIER      { $$ = { registro: $2, loc: @2 }; }
    ;

itens
    : item                       { $$ = [$1]; }
    | itens item                 { $$ = $1.concat([$2]); }
    ;

item
    : T_IDENTIFIER dimensoes     { $$ = { nome: $1, dims: $2, loc: @1 }; }
    ;

dimensoes
    : /* vazio */                                   { $$ = []; }
    | dimensoes T_LBRACKET T_NUMBER T_RBRACKET      { $$ = $1.concat([{ n: parseInt($3, 10), loc: @3 }]); }
    ;

rotinas
    : /* vazio */                { $$ = []; }
    | rotinas rotina             { $$ = $1.concat([$2]); }
    ;

rotina
    : T_PROC T_ROUTINE_START T_OPEN parametros T_CLOSE declaracoes T_START comandos T_ENDPROC
        {
            $$ = no("proc", @1, { nome: $2, locNome: @2, params: $4, decls: $6, corpo: $8, locInicio: @7, locFim: @9 });
        }
    | T_FUNC tipo T_ROUTINE_START T_OPEN parametros T_CLOSE declaracoes T_START comandos T_ENDFUNC
        {
            $$ = no("func", @1, { tipo: $2, nome: $3, locNome: @3, params: $5, decls: $7, corpo: $9, locInicio: @8, locFim: @10 });
        }
    ;

parametros
    : /* vazio */                { $$ = []; }
    | parametros parametro       { $$ = $1.concat([$2]); }
    ;

parametro
    : tipo T_IDENTIFIER dimensoes
        { $$ = { ref: false, tipo: $1, nome: $2, dims: $3, loc: @2 }; }
    | T_REF tipo T_IDENTIFIER dimensoes
        { $$ = { ref: true, tipo: $2, nome: $3, dims: $4, loc: @3 }; }
    ;

comandos
    : /* vazio */                { $$ = []; }
    | comandos comando           { $$ = $1.concat([$2]); }
    ;

comando
    : T_READ acesso
        { $$ = no("leia", @1, { destino: $2 }); }
    | T_PRINT itens_escrita T_EOL
        { $$ = no("escreva", @1, { exprs: $2 }); }
    | acesso T_ATRIB expressao
        { $$ = no("atribuicao", @2, { destino: $1, expr: $3 }); }
    | T_IF expressao T_THEN comandos T_ELSE comandos T_ENDIF
        { $$ = no("se", @1, { cond: $2, locEntao: @3, entao: $4, locSenao: @5, senao: $6, locFim: @7 }); }
    | T_WHILE expressao T_DO comandos T_ENDWHILE
        { $$ = no("enquanto", @1, { cond: $2, locFaca: @3, corpo: $4, locFim: @5 }); }
    | chamada
        { $$ = $1; }
    ;

chamada
    : T_ROUTINE_START T_OPEN argumentos T_CLOSE
        { $$ = no("chamada", @1, { nome: $1, args: $3 }); }
    ;

/* escreva a "texto" (x + 1) v[i]: termos separados por espaço; uma expressão com
   operadores vai entre parênteses */
itens_escrita
    : termo                      { $$ = [$1]; }
    | itens_escrita termo        { $$ = $1.concat([$2]); }
    ;

argumentos
    : /* vazio */                { $$ = []; }
    | argumentos expressao       { $$ = $1.concat([$2]); }
    ;

acesso
    : T_IDENTIFIER
        { $$ = { nome: $1, caminho: [], loc: @1 }; }
    | acesso T_LBRACKET expressao T_RBRACKET
        { $1.caminho.push({ indice: $3, loc: @2 }); $$ = $1; }
    | acesso T_DOT T_IDENTIFIER
        { $1.caminho.push({ campo: $3, loc: @3 }); $$ = $1; }
    ;

expressao
    : expressao T_TIMES expressao       { $$ = no("bin", @2, { op: "*", esq: $1, dir: $3 }); }
    | expressao T_DIV expressao         { $$ = no("bin", @2, { op: "div", esq: $1, dir: $3 }); }
    | expressao T_SLASH expressao       { $$ = no("bin", @2, { op: "/", esq: $1, dir: $3 }); }
    | expressao T_PLUS expressao        { $$ = no("bin", @2, { op: "+", esq: $1, dir: $3 }); }
    | expressao T_MINUS expressao       { $$ = no("bin", @2, { op: "-", esq: $1, dir: $3 }); }
    | expressao T_GREATER expressao     { $$ = no("bin", @2, { op: ">", esq: $1, dir: $3 }); }
    | expressao T_LESS expressao        { $$ = no("bin", @2, { op: "<", esq: $1, dir: $3 }); }
    | expressao T_EQUAL expressao       { $$ = no("bin", @2, { op: "=", esq: $1, dir: $3 }); }
    | expressao T_AND expressao         { $$ = no("bin", @2, { op: "e", esq: $1, dir: $3 }); }
    | expressao T_OR expressao          { $$ = no("bin", @2, { op: "ou", esq: $1, dir: $3 }); }
    | termo                             { $$ = $1; }
    ;

termo
    : acesso                            { $$ = no("acesso", @1, { acesso: $1 }); }
    | chamada                           { $$ = $1; }
    | T_NUMBER                          { $$ = no("num", @1, { valor: parseInt($1, 10) }); }
    | T_REALNUM                         { $$ = no("real", @1, { valor: parseFloat($1.replace(",", ".")) }); }
    | T_STRING                          { $$ = no("texto", @1, { valor: $1 }); }
    | T_T                               { $$ = no("logico", @1, { valor: true }); }
    | T_F                               { $$ = no("logico", @1, { valor: false }); }
    | T_NOT termo                       { $$ = no("nao", @1, { expr: $2 }); }
    | T_OPEN expressao T_CLOSE          { $$ = no("paren", @1, { expr: $2 }); }
    ;
