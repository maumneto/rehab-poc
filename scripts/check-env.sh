#!/usr/bin/env bash
# Verifica as ferramentas necessárias e falha se faltar alguma.
# Uso: scripts/check-env.sh [dev|experiment]
#   dev         desenvolvimento (Mac): Docker, Compose, Node, curl
#   experiment  experimentos (Dell G15): também Java, k6 e tc
set -uo pipefail

perfil=${1:-dev}
falhas=0

verificar() {
  local nome=$1 saida
  shift
  if saida=$("$@" 2>&1); then
    printf 'ok     %-15s %s\n' "$nome" "$(printf '%s\n' "$saida" | head -n 1)"
  else
    printf 'FALTA  %s\n' "$nome"
    falhas=$((falhas + 1))
  fi
}

node_22() {
  node -e 'console.log(process.version); process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)'
}

case "$perfil" in dev | experiment) ;; *) echo "Uso: check-env.sh [dev|experiment]" >&2; exit 2 ;; esac

verificar "Docker (ativo)" docker info --format '{{.ServerVersion}}'
verificar "Docker Compose" docker compose version --short
verificar "Node >= 22" node_22
verificar "curl" curl --version
if [ "$perfil" = experiment ]; then
  verificar "Java" java --version
  verificar "k6" k6 version
  verificar "tc" tc -V
fi

if [ "$falhas" -gt 0 ]; then
  echo "$falhas requisito(s) ausente(s) para o perfil $perfil." >&2
  exit 1
fi
