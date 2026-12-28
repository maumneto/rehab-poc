#!/usr/bin/env bash
# Sobe o ambiente e espera até que tudo responda. Gera uma rede de 4 validadores se não houver uma.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f generated/genesis.json ]; then
  node scripts/gerar-rede.js
elif ! grep -qs rehab-web generated/keycloak-realm.json; then
  echo "A rede em infra/generated é de uma versão anterior. Apague-a com: npm run rede:parar -- --limpar" >&2
  exit 1
fi

# Se já há contêineres da PoC no ar, as portas estão ocupadas por eles mesmos.
if [ -z "$(docker compose ps -q)" ]; then
  node scripts/verificar-portas.js
fi

# Com pouca memória no Docker, reduz a dos validadores para sobrar para o HAPI. Só para
# desenvolvimento: as medições da QP04 usam o valor padrão.
memoria_mib=$(($(docker info --format '{{.MemTotal}}') / 1048576))
if [ "$memoria_mib" -lt 5500 ] && [ -z "${BESU_HEAP:-}" ]; then
  export BESU_HEAP=256m
  echo "O Docker tem ${memoria_mib} MiB: usando ${BESU_HEAP} por validador Besu."
  if [ "$memoria_mib" -lt 4800 ]; then
    echo "Aviso: recomendo ao menos 5 GB para o Docker (Docker Desktop: Settings > Resources)."
  fi
fi

docker compose up -d

# Faz o Node confiar na autoridade local criada por gerar-rede.js.
export NODE_EXTRA_CA_CERTS="$PWD/generated/tls/ca.crt"

# esperar <descrição> <segundos> <comando...>
esperar() {
  local descricao=$1 limite=$2 inicio=$SECONDS
  shift 2
  until "$@" >/dev/null 2>&1; do
    if [ $((SECONDS - inicio)) -ge "$limite" ]; then
      echo "Falhou: $descricao não respondeu em ${limite} s. Veja: cd infra && docker compose logs" >&2
      exit 1
    fi
    sleep 2
  done
  echo "ok: $descricao"
}

https() { curl -fsS -m 10 --cacert generated/tls/ca.crt "$1"; }
validar() {
  curl -fsS -m 900 --cacert generated/tls/ca.crt -H 'content-type: application/fhir+json' \
    -d @hapi/aquecimento.json 'https://127.0.0.1:8081/fhir/Observation/$validate'
}
ipfs_responde() { curl -fsS -m 5 -X POST "http://127.0.0.1:$1/api/v0/id"; }

ligar_ipfs() {
  local id
  id=$(docker compose exec -T ipfs-node-1 ipfs id -f '<id>')
  docker compose exec -T ipfs-node-2 ipfs bootstrap add "/dns4/ipfs-node-1/tcp/4001/p2p/$id"
  docker compose exec -T ipfs-node-2 ipfs swarm connect "/dns4/ipfs-node-1/tcp/4001/p2p/$id"
}

esperar "rede Besu (produzindo blocos)" 180 node scripts/verificar-rede.js
esperar "ipfs-node-1" 60 ipfs_responde 5001
esperar "ipfs-node-2" 60 ipfs_responde 5002
esperar "ligação entre os nós IPFS" 60 ligar_ipfs
esperar "hapi-fhir" 300 https https://127.0.0.1:8081/fhir/metadata
# A primeira validação carrega perfis e terminologias do FHIR. Com pouca memória no Docker, já levou
# mais de 5 minutos, acima do limite do gateway. As seguintes levam segundos.
echo "Aquecendo o validador FHIR; na primeira vez pode levar alguns minutos..."
esperar "hapi-fhir (validando)" 900 validar
esperar "keycloak" 180 https https://127.0.0.1:8443/realms/rehab
esperar "openbao (inicializado e aberto)" 90 node scripts/configurar-cofre.js
echo "Ambiente no ar."
