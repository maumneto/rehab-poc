#!/usr/bin/env bash
# Para o ambiente. Com --limpar, apaga também os volumes e a rede gerada.
set -euo pipefail
cd "$(dirname "$0")/.."

# Inclui os gateways, que ficam em perfis separados.
export COMPOSE_PROFILES=completo,qp04

case "${1:-}" in
  "")
    docker compose down
    ;;
  --limpar)
    docker compose down -v
    rm -rf generated .env
    ;;
  *)
    echo "Uso: parar.sh [--limpar]" >&2
    exit 2
    ;;
esac
