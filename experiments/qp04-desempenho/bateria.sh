#!/usr/bin/env bash
# Mede a QP04 com cada número de validadores, criando uma rede nova para cada um.
#
# Uso: npm run qp04:bateria -- --apagar-rede [--ensaio] [--validadores "4 7"]
# Pode ser interrompida: o mesmo comando continua de onde parou.
set -euo pipefail
cd "$(dirname "$0")/../.."

LISTA="4 7"
APAGAR=""
OPCOES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --apagar-rede) APAGAR=1 ;;
    --ensaio) OPCOES+=(--ensaio) ;;
    --validadores) LISTA=$2; shift ;;
    *) echo "Opção desconhecida: $1" >&2; exit 2 ;;
  esac
  shift
done
if [ -z "$APAGAR" ]; then
  echo "A bateria apaga a rede atual da PoC, com os contratos e os dados carregados (sintéticos)." >&2
  echo "Guarde o que interessar e confirme com --apagar-rede." >&2
  exit 1
fi

validadores_da_rede() { node -p "try { JSON.parse(require('fs').readFileSync('infra/generated/rede.json')).validadores } catch { 0 }"; }

preparar() {
  local n=$1 servicos=(gateway)
  # A rede desta bateria é reconhecida pela pasta qp04: a da PoC nunca é reaproveitada. Também não se
  # reaproveita a que teve um contêiner reiniciado, nem a de antes dos limites de memória atuais.
  if [ "$(validadores_da_rede)" != "$n" ] || [ ! -d infra/generated/qp04 ] || [ -f infra/generated/qp04/refazer ] ||
    ! grep -qs 1400m infra/generated/compose.validadores.json; then
    bash infra/scripts/parar.sh --limpar
    npm run -s rede:gerar -- --validadores "$n"
    mkdir -p infra/generated/qp04/sem-blockchain
  fi
  # O validador FHIR é parado antes da carga, quando os nós Besu ainda ocupam pouco.
  REHAB_MEMORIA_SEM=hapi-fhir bash infra/scripts/subir.sh || return 1
  [ -f infra/generated/contratos.json ] || npm run -s contratos:implantar
  # O gateway monta este arquivo, que na PoC vem dos pacientes sintéticos.
  [ -f infra/generated/pacientes.json ] || echo '{}' >infra/generated/pacientes.json
  if [ "$n" = 4 ]; then servicos+=(gateway-sem-blockchain); fi
  export REHAB_UID REHAB_GID
  REHAB_UID=$(id -u)
  REHAB_GID=$(id -g)
  (cd infra && docker compose --profile completo --profile qp04 up -d --build --force-recreate --no-deps --wait "${servicos[@]}")
}

for n in $LISTA; do
  printf '\n===== %s validadores =====\n' "$n"
  if npm run -s qp04 -- "${OPCOES[@]}" --ja-medido "$n"; then
    echo "Já medido."
    continue
  fi
  if ! preparar "$n"; then
    echo "A rede com $n validadores não subiu nesta máquina. Se foi por memória, é a limitação prevista no" >&2
    echo "protocolo: ela deve ser declarada. O que já foi medido está guardado." >&2
    exit 1
  fi
  npm run -s qp04 -- "${OPCOES[@]}"
done
npm run -s qp04:resumo -- "${OPCOES[@]}"
