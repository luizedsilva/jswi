#!/bin/bash
# Compila cada compiler/tests/inputs/*.in e compara o código MVS com compiler/tests/expected/*.out.
cd "$(dirname "$0")/.." || exit 1
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
fail=0
for input in $(ls compiler/tests/inputs/*.in | sort -V); do
    name=$(basename "$input" .in)
    node lib/simples.js "$input" > "$OUT/$name.out" 2>&1
    if diff -u -w "compiler/tests/expected/$name.out" "$OUT/$name.out" > /dev/null; then
        echo "ok     $name"
    else
        echo "FALHOU $name"
        diff -u -w "compiler/tests/expected/$name.out" "$OUT/$name.out"
        fail=1
    fi
done
[ $fail -eq 0 ] && echo "Todos os testes do compilador passaram." || echo "Há testes do compilador falhando."
exit $fail
