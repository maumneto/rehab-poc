#!/usr/bin/env bash
# Aplica, confere ou remove o atraso na rede entre os validadores (tc netem).
#
# Uso: netem.sh apply <atraso em ms> <variação em ms> | clear | medir
# O atraso vale para o que cada validador envia: a ida e volta entre dois é cerca do dobro.
set -euo pipefail
cd "$(dirname "$0")/../../infra"

IMAGEM=rehab/netem:local
docker image inspect "$IMAGEM" >/dev/null 2>&1 || docker build -q -t "$IMAGEM" ../experiments/qp04-desempenho/rede >/dev/null

# na_rede_de <validador> <comando do sh>: roda na pilha de rede do contêiner do validador.
na_rede_de() {
  docker run --rm --network "container:$(docker compose ps -q "besu-validator-$1")" --cap-add NET_ADMIN --cap-add NET_RAW \
    "$IMAGEM" sh -c "$2"
}
# Só a interface da rede besu-p2p: o tráfego com o gateway não pode ser atrasado.
INTERFACE='i=$(ip -o -4 addr show | awk '"'"'$4 ~ /^172\.28\.0\./ {print $2}'"'"'); [ -n "$i" ] || { echo "sem interface besu-p2p" >&2; exit 1; }'
VALIDADORES=$(docker compose config --services | grep -c '^besu-validator-')

limpar() {
  for v in $(seq "$VALIDADORES"); do
    na_rede_de "$v" "$INTERFACE; tc qdisc del dev \$i root 2>/dev/null || true"
  done
}

case "${1:-}" in
  apply)
    limpar
    for v in $(seq "$VALIDADORES"); do
      na_rede_de "$v" "$INTERFACE; tc qdisc add dev \$i root netem delay ${2}ms ${3}ms distribution normal"
    done
    ;;
  clear) limpar ;;
  medir)
    # Média da ida e volta entre os validadores 1 e 2, em ms.
    na_rede_de 1 "ping -q -c 20 -i 0.2 172.28.0.12" | awk -F/ '/^(rtt|round-trip)/ {print $5}'
    ;;
  *)
    echo "Uso: netem.sh apply <atraso> <variação> | clear | medir" >&2
    exit 2
    ;;
esac
