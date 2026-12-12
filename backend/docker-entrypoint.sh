#!/bin/sh
set -e

echo "[entrypoint] Esperando a que PostgreSQL esté disponible..."

MAX_ATTEMPTS="${POSTGRES_WAIT_ATTEMPTS:-60}"
ATTEMPT=1
until pg_isready -h postgres -p 5432 -U documentchain > /dev/null 2>&1; do
  if [ "$ATTEMPT" -ge "$MAX_ATTEMPTS" ]; then
    echo "[entrypoint] PostgreSQL no respondió tras $MAX_ATTEMPTS intentos. Abortando."
    exit 1
  fi
  echo "[entrypoint] PostgreSQL no está listo, esperando... ($ATTEMPT/$MAX_ATTEMPTS)"
  ATTEMPT=$((ATTEMPT + 1))
  sleep 2
done

echo "[entrypoint] PostgreSQL listo. Aplicando esquema..."
npx prisma db push --accept-data-loss

# El nodo Hardhat despliega el contrato al arrancar. Esperamos a que el
# despliegue esté escrito en el volumen compartido y pasamos la dirección real
# al backend para que no haya que copiarla a mano en ningún sitio.
CONTRACT_FILE="/smart-contracts/deployments/localhost.json"
if [ "${WAIT_FOR_CONTRACT:-true}" = "true" ]; then
  echo "[entrypoint] Esperando el despliegue del contrato en $CONTRACT_FILE..."
  WAIT=0
  while [ ! -f "$CONTRACT_FILE" ] && [ "$WAIT" -lt 180 ]; do
    WAIT=$((WAIT + 1))
    sleep 1
  done

  if [ -f "$CONTRACT_FILE" ]; then
    CONTRACT_ADDRESS=$(node -e "try{const d=require('$CONTRACT_FILE');process.stdout.write(d.contracts&&d.contracts.DocumentRegistry||'')}catch(e){process.stdout.write('')}" 2>/dev/null || true)
    if [ -n "$CONTRACT_ADDRESS" ]; then
      export CONTRACT_DOCUMENT_REGISTRY="$CONTRACT_ADDRESS"
      echo "[entrypoint] Contrato DocumentRegistry: $CONTRACT_ADDRESS"
    else
      echo "[entrypoint] No se pudo leer la dirección del contrato; se usará CONTRACT_DOCUMENT_REGISTRY del entorno."
    fi
  else
    echo "[entrypoint] Aviso: no apareció $CONTRACT_FILE; se usará CONTRACT_DOCUMENT_REGISTRY del entorno."
  fi
fi

# Datos de demostración: usuario "demo" y un acta con dos versiones.
# Se puede desactivar con SEED_DEMO=false.
if [ "${SEED_DEMO:-true}" = "true" ]; then
  echo "[entrypoint] Preparando datos de demostración..."
  if node prisma/seed-demo.js; then
    echo "[entrypoint] Datos de demostración listos."
  else
    echo "[entrypoint] Aviso: el seed de demostración falló. La aplicación arranca sin datos demo."
  fi
else
  echo "[entrypoint] SEED_DEMO=false: se omite el seed de demostración."
fi

# Comprobación BD <-> cadena al arrancar: deja un aviso en /app/shared si no casan.
echo "[entrypoint] Comprobando que la base de datos y la cadena coinciden..."
node prisma/check-consistency.js || echo "[entrypoint] Aviso: la comprobación de cadena no terminó correctamente."

echo "[entrypoint] Iniciando aplicación..."
exec node dist/index.js
