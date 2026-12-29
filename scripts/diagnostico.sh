#!/usr/bin/env bash
# Reúne em logs/diagnostico.txt o estado dos contêineres e a resposta do validador HAPI.
# Não inclui senhas nem chaves. A pasta logs/ está fora do Git.
set -uo pipefail
export COMPOSE_PROFILES=completo
cd "$(dirname "$0")/.."
mkdir -p logs
saida="$PWD/logs/diagnostico.txt"
cd infra

secao() { printf '\n== %s\n' "$1"; }

coletar() {
  date
  git log -1 --oneline
  uname -a

  secao "Docker: memória total (bytes) e CPUs"
  docker info --format '{{.MemTotal}} {{.NCPU}} {{.OperatingSystem}} {{.ServerVersion}}'

  secao "Contêineres"
  docker compose ps -a --format 'table {{.Service}}\t{{.Status}}'

  secao "Reinícios e falta de memória"
  docker compose ps -aq | while read -r id; do
    docker inspect --format \
      '{{.Name}} reinicios={{.RestartCount}} faltou_memoria={{.State.OOMKilled}} saida={{.State.ExitCode}} inicio={{.State.StartedAt}}' "$id"
  done

  secao "Falta de memória no log do HAPI"
  docker compose logs --no-color hapi-fhir 2>&1 | grep -iE 'OutOfMemory|heap space|GC overhead|Terminating due' | tail -5

  secao "Consumo"
  docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}'

  secao "Validação de teste no HAPI (até 120 s)"
  curl -sS -m 120 --cacert generated/tls/ca.crt -H 'content-type: application/fhir+json' \
    -w '\nHTTP %{http_code} em %{time_total} s\n' \
    -d @hapi/aquecimento.json 'https://127.0.0.1:8081/fhir/Observation/$validate' | tail -c 3000

  secao "Consumo depois da validação"
  docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}'

  secao "Log do HAPI"
  docker compose logs --no-color --tail 150 hapi-fhir
}

echo "Coletando; pode levar alguns minutos..."
coletar >"$saida" 2>&1
echo "Pronto: logs/diagnostico.txt"
