# jswi

**jswi** é a sigla de *jsimples web interpreter*. Reúne o compilador da linguagem **Simples** e a máquina virtual **MVS**, que rodam no navegador, sem
servidor. Há uma página no estilo do SWISH (editor, exemplos, botão para executar e
painel de saída) e um componente que transforma blocos de código de qualquer página
HTML ou Quarto em programas executáveis.

Este projeto deriva do [JSimples](https://github.com/luizedsilva/jsimples) (aplicação
React de João Ragazzo e Luiz Eduardo da Silva). O compilador e a MVS são os mesmos; a
interface foi reescrita em JavaScript puro, sem React nem etapa de build, para poder
ser embutida em livros.

> **Por que não há WebAssembly?** O compilador do JSimples é gerado pelo
> [Jison](https://gerhobbelt.github.io/jison/) e já é JavaScript, assim como a MVS.
> Eles rodam direto no navegador; um port para C compilado com Emscripten não traria
> ganho.

## Organização

| Caminho | Conteúdo |
| --- | --- |
| `index.html` | Página principal: editor, exemplos, saída, código MVS e tabela de símbolos. |
| `embed.html` | Exemplo de página de texto com vários programas embutidos. |
| `lib/simples.js` | Compilador gerado pelo Jison a partir de `compiler/simples.jison`. |
| `lib/mvs.js` | Máquina virtual MVS. |
| `lib/jsimples.js` | API (`JSimples.compile`, `JSimples.run`) e o componente (`JSimples.mount`, `JSimples.autoMount`). |
| `lib/jsimples.css` | Estilos do componente. |
| `lib/examples.js` | Programas de exemplo usados na página principal. |
| `compiler/` | Gramática Jison e casos de teste do compilador. |
| `quarto/` | Exemplo de uso num documento Quarto. |
| `tests/` | Testes do compilador e dos exemplos (Node). |

## Usar localmente

A página é estática. Sirva a pasta com qualquer servidor HTTP e abra o endereço:

```bash
python3 -m http.server 8000
```

Abra <http://localhost:8000/>. O editor (CodeMirror 5) vem de um CDN; sem internet a
página continua funcionando com uma caixa de texto simples no lugar do editor.

Na página: escolha um programa em **Exemplos…**, clique em **▶ Executar** (ou
Ctrl+Enter). A saída aparece na aba **Terminal**. Cada `leia` pede um valor ali
mesmo: digite o número e tecle Enter. Uma linha pode trazer vários valores
separados por espaço (`12 30`); os que sobram atendem aos próximos `leia`. **Código MVS** compila e mostra as
instruções geradas; a aba **Símbolos** mostra a tabela de símbolos. **■ Parar**
interrompe a execução. Laços com mais de 100 000 desvios são interrompidos
automaticamente. Valores lógicos aparecem como `V` e `F`.

## Testes

Requer Node.js 18 ou superior.

```bash
npm test
```

Executa `tests/compiler.test.sh` (compara o código MVS gerado com
`compiler/tests/expected/`) e `tests/examples.test.js` (compila e executa cada
exemplo e confere a saída).

## Alterar a gramática

`lib/simples.js` é gerado e está no repositório, então só é preciso regerá-lo ao
editar `compiler/simples.jison`. Isso exige o Jison, instalado pelo npm:

```bash
npm install
npm run build
npm test
```

## Embutir em páginas HTML ou Quarto

Carregue os arquivos de `lib/` (ajuste os caminhos) e chame `JSimples.autoMount`:

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/codemirror@5.65.18/lib/codemirror.css">
<link rel="stylesheet" href="lib/jsimples.css">
<script src="https://cdn.jsdelivr.net/npm/codemirror@5.65.18/lib/codemirror.js"></script>
<script src="https://cdn.jsdelivr.net/npm/codemirror@5.65.18/addon/mode/simple.js"></script>
<script src="lib/simples.js"></script>
<script src="lib/mvs.js"></script>
<script src="lib/jsimples.js"></script>
<script>document.addEventListener("DOMContentLoaded", () => JSimples.autoMount(".jsimples"));</script>
```

Cada elemento com a classe `jsimples` vira um editor executável; o texto do
elemento é o programa inicial. No Quarto, ponha esse trecho num arquivo incluído com
`include-in-header` e escreva:

````markdown
::: {.jsimples}
```
programa soma
    inteiro x y
inicio
    leia x
    leia y
    escreva x + y
fimprograma
```
:::
````

O exemplo completo está em `quarto/exemplo.qmd`. Para vê-lo:

```bash
quarto render quarto/exemplo.qmd
```

Depois sirva a raiz do repositório e abra <http://localhost:8000/quarto/exemplo.html>.

Atributos aceitos pelo componente:

| Atributo | Efeito |
| --- | --- |
| `data-inputs="12 30"` | Opcional: valores já fornecidos aos comandos `leia`, que então não perguntam no terminal. |
| `data-height="14em"` | Altura do editor. |
| `data-show-mvs` | Mostra o código MVS ao carregar a página. |
| `data-readonly` | Editor somente leitura. |
| `data-examples` | Mostra o seletor de exemplos (requer `lib/examples.js`). |
| `data-layout="page"` | Editor e saída lado a lado, como em `index.html`. |

As mesmas opções podem ser passadas a `JSimples.mount(elemento, { inputs, height, showMvs, readOnly, examples, layout, code })`.

Também é possível usar só o compilador e a MVS:

```js
const r = JSimples.compile(codigo);   // { ok, mvs, listing, symbolTable, syntaxTree } ou { ok: false, error, line }
const vm = JSimples.run(r.mvs, {
  output: (v) => console.log(v),
  input: async () => 42,
});
const { status, message } = await vm.done;   // status: "ok", "stopped" ou "error"
```
