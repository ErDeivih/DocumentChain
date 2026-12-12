#!/bin/sh
set -eu

cd /app

STATE_FILE="${ANVIL_STATE_FILE:-/app/data/anvil-state.json}"
# Cada cuántos segundos se vuelca el estado a disco. Así, aunque el contenedor
# se pare de golpe, se pierden como mucho estos segundos de cadena.
STATE_INTERVAL="${ANVIL_STATE_INTERVAL:-2}"
DEFAULT_CONTRACT="${CONTRACT_DOCUMENT_REGISTRY:-0x5FbDB2315678afecb367f032d93F642f64180aa3}"

mkdir -p "$(dirname "$STATE_FILE")"

# Un fichero de estado vacío o corrupto impide arrancar Anvil. Si está vacío se
# ignora (equivale a cadena nueva).
if [ -f "$STATE_FILE" ] && [ ! -s "$STATE_FILE" ]; then
  echo "Aviso: el estado de la cadena ($STATE_FILE) está vacío; se ignora."
  rm -f "$STATE_FILE"
fi

echo "Arrancando nodo Anvil con estado persistente en $STATE_FILE ..."
anvil \
  --host 0.0.0.0 \
  --port 8545 \
  --chain-id 31337 \
  --state "$STATE_FILE" \
  --state-interval "$STATE_INTERVAL" &
NODE_PID=$!

cleanup() {
  kill "$NODE_PID" 2>/dev/null || true
  wait "$NODE_PID" 2>/dev/null || true
}

trap cleanup INT TERM EXIT

echo "Esperando a que el RPC esté disponible..."
until node -e "const http=require('http');const body=JSON.stringify({jsonrpc:'2.0',method:'eth_blockNumber',params:[],id:1});const req=http.request({hostname:'127.0.0.1',port:8545,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},(res)=>{let data='';res.on('data',(chunk)=>data+=chunk);res.on('end',()=>{try{const parsed=JSON.parse(data);process.exit(parsed.result!==undefined?0:1);}catch{process.exit(1);}})});req.on('error',()=>process.exit(1));req.write(body);req.end();"; do
  sleep 1
done

echo "RPC listo en http://0.0.0.0:8545"

# Dirección que ya conoce el backend: la del despliegue guardado o, si aún no
# hay despliegue, la dirección determinista de la primera cuenta y nonce 0.
TARGET="$DEFAULT_CONTRACT"
if [ -f deployments/localhost.json ]; then
  SAVED=$(node -e "try{const d=require('./deployments/localhost.json');process.stdout.write((d.contracts&&d.contracts.DocumentRegistry)||'')}catch(e){process.stdout.write('')}" || true)
  if [ -n "$SAVED" ]; then
    TARGET="$SAVED"
  fi
fi

code_at() {
  node -e "const http=require('http');const addr=process.argv[1];const body=JSON.stringify({jsonrpc:'2.0',method:'eth_getCode',params:[addr,'latest'],id:1});const req=http.request({hostname:'127.0.0.1',port:8545,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},(res)=>{let data='';res.on('data',(chunk)=>data+=chunk);res.on('end',()=>{try{const parsed=JSON.parse(data);process.stdout.write(typeof parsed.result==='string'?parsed.result:'ERR');}catch{process.stdout.write('ERR');}})});req.on('error',()=>process.stdout.write('ERR'));req.write(body);req.end();" "$1"
}

write_deployment() {
  node -e "const fs=require('fs');const path=require('path');const addr=process.argv[1];const dir=path.join(process.cwd(),'deployments');if(!fs.existsSync(dir))fs.mkdirSync(dir,{recursive:true});const data={network:'localhost',deployer:'0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',timestamp:new Date().toISOString(),contracts:{DocumentRegistry:addr},roles:{}};fs.writeFileSync(path.join(dir,'localhost.json'),JSON.stringify(data,null,2)+'\n');fs.writeFileSync(path.join(dir,'localhost.env'),'CONTRACT_DOCUMENT_REGISTRY='+addr+'\n');" "$1"
}

CODE=$(code_at "$TARGET")

if [ -n "$CODE" ] && [ "$CODE" != "0x" ] && [ "$CODE" != "ERR" ]; then
  echo "El contrato DocumentRegistry ya existe en $TARGET (estado persistente): no se redespliega."
  if [ ! -f deployments/localhost.json ]; then
    echo "Se recupera deployments/localhost.json a partir de la cadena."
    write_deployment "$TARGET"
  fi
else
  echo "Desplegando contrato DocumentRegistry..."
  if npx hardhat run scripts/deploy.js --network localhost; then
    echo "Despliegue completado."
  else
    echo "ERROR: el despliegue del contrato falló. Revisa los logs; si el estado está corrupto, ejecuta 'docker compose down -v'."
  fi
fi

if [ -f deployments/localhost.json ]; then
  REGISTRY_ADDR=$(node -e "try{console.log(require('./deployments/localhost.json').contracts.DocumentRegistry)}catch(e){process.exit(1)}" || true)
  if [ -n "$REGISTRY_ADDR" ]; then
    echo "DocumentRegistry en: $REGISTRY_ADDR"
  fi
fi

wait "$NODE_PID"
