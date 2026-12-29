#!/usr/bin/env bash
# Prepara a PoC inteira: rede, contratos, dados sintéticos, contas e gateway em contêiner.
# Pode ser repetido: cada etapa já concluída é reaproveitada.
#
# Uso: npm run poc:subir -- [--pacientes 100] [--recursos 50 | todos]
set -euo pipefail
cd "$(dirname "$0")/../.."

etapa() { printf '\n== %s\n' "$1"; }

etapa "Ferramentas"
bash scripts/check-env.sh
if [ ! -d node_modules ]; then npm ci; fi

etapa "Rede e serviços"
bash infra/scripts/subir.sh

etapa "Contratos"
# Implantar de novo criaria contratos vazios e abandonaria os dados já registrados.
if [ -f infra/generated/contratos.json ]; then
  echo "Já implantados."
else
  npm run -s contratos:implantar
fi

etapa "Pacientes sintéticos"
if [ $# -gt 0 ] || [ ! -f synthetic-data/output/pacientes.ndjson ]; then
  npm run -s dados:gerar -- "$@"
else
  echo "Já gerados."
fi
npm run -s dados:contas

etapa "Gateway"
export REHAB_UID REHAB_GID
REHAB_UID=$(id -u)
REHAB_GID=$(id -g)
(
  cd infra
  if [ -z "$(docker compose --profile completo ps -q gateway)" ]; then
    node scripts/verificar-portas.js --gateway
  fi
  # Recriado sempre, porque lê as contas e os contratos ao iniciar.
  docker compose --profile completo up -d --build --force-recreate --no-deps --wait gateway
)

etapa "Carga dos dados"
npm run -s dados:carregar
npm run -s dados:conferir

printf '\nPoC pronta: https://127.0.0.1:3000 (usuários e senhas em infra/generated/contas.json)\n'
