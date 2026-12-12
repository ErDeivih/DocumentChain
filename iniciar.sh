#!/usr/bin/env sh
# Arranque de DocumentChain en local con Docker.
# Uso:  ./iniciar.sh

set -eu

cd "$(dirname "$0")"

fail() {
  printf '\nERROR: %s\n' "$1" >&2
  exit 1
}

command -v docker >/dev/null 2>&1 || fail "No se encuentra 'docker'. Instala Docker Desktop (o Docker Engine) y vuelve a intentarlo."

docker info >/dev/null 2>&1 || fail "Docker no responde. Abre Docker Desktop / arranca el servicio y espera."

docker compose version >/dev/null 2>&1 || fail "No se encuentra 'docker compose'. Actualiza Docker."

printf 'Construyendo y arrancando DocumentChain (la primera vez tarda unos minutos)...\n'
docker compose up --build -d || fail "Docker Compose ha fallado. Revisa los mensajes de arriba."

# FRONTEND_PORT puede venir de un .env (lo que lee docker compose), no solo del entorno.
if [ -z "${FRONTEND_PORT:-}" ] && [ -f .env ]; then
  FRONTEND_PORT="$(grep -E '^[[:space:]]*FRONTEND_PORT[[:space:]]*=' .env | head -n 1 | cut -d= -f2 | tr -d ' \r')"
  export FRONTEND_PORT
fi

FRONTEND_PORT="${FRONTEND_PORT:-5173}"
printf 'Esperando a que la aplicación esté lista...\n'
i=0
ready=0
while [ "$i" -lt 180 ]; do
  if curl -fsS "http://localhost:${FRONTEND_PORT}/health" >/dev/null 2>&1; then
    ready=1
    break
  fi
  i=$((i + 1))
  sleep 2
done

if [ "$ready" -ne 1 ]; then
  printf '\nLa aplicación no ha respondido a tiempo. Revisa los logs con:\n'
  printf '  docker compose logs -f backend frontend hardhat\n' >&2
  exit 1
fi

printf '\n'
printf '============================================================\n'
printf ' DocumentChain está listo\n'
printf ' Abre en el navegador:  http://localhost:%s\n' "$FRONTEND_PORT"
printf ' Usuario demo:          demo\n'
printf ' Contraseña demo:       Demo1234!\n'
printf ' Ficheros de prueba:    demo/acta-reunion-v1.txt y -v2.txt\n'
printf ' Parar:                 docker compose down\n'
printf ' Borrar todo y resetear: docker compose down -v\n'
printf '============================================================\n'
printf '\n'
