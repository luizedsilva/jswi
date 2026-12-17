# Programas do livro de Algoritmos

Os programas executáveis do livro
[Algoritmos: uma abordagem interativa com a linguagem Simples](https://github.com/luizedsilva/livro-alg),
um arquivo `.simples` por programa. No PDF, no EPUB e no DOCX do livro, cada programa traz um
QR code e um link que o abrem no jswi:

```
https://luizedsilva.github.io/jswi/?exemplo=olamundo
https://luizedsilva.github.io/jswi/?exemplo=7-soma
```

O nome é `<capítulo>-<programa>` (`9-media`, `13-recursao`, `a-media`), com `-2`, `-3`… quando o
nome se repete no mesmo capítulo, ou o atributo `exemplo` do bloco no livro (`olamundo`, no
Prefácio). `exemplos.json` lista os programas na ordem do livro, com a entrada sugerida para os
`leia` (`entrada`), que o jswi mostra no terminal.

**Não edite estes arquivos à mão**: eles são gerados a partir do livro. Na pasta do livro:

```bash
pandoc lua scripts/exportar-exemplos.lua <caminho do jswi>/exemplo
```

O script regrava os `.simples` e o `exemplos.json` e apaga os `.simples` que não vêm mais do livro.
`node tests/exemplo.test.js` (também em `npm test`) compila e executa todos eles.

## Parâmetros da página do jswi

| Parâmetro       | Efeito                                                                  |
|-----------------|-------------------------------------------------------------------------|
| `exemplo=nome`  | Abre `exemplo/nome.simples`                                             |
| `codigo=texto`  | Abre o programa dado no próprio endereço (codificado para URL)          |
| `entrada=texto` | Valores sugeridos para os `leia`, mostrados no terminal (substitui os de `exemplos.json`) |
