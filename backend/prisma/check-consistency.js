/**
 * Comprobación de arranque: ¿la base de datos y la cadena cuentan la misma
 * historia?
 *
 * Con el nodo persistente lo normal es que sí. Si alguien borra solo uno de los
 * volúmenes (por ejemplo `hardhat-data` pero no `postgres-data`), la base de
 * datos conserva documentos cuyo registro on-chain ya no existe. Este script
 * detecta ese caso y deja un aviso legible en /app/shared para que el banner de
 * arranque lo muestre al usuario.
 *
 * Nunca aborta el arranque: solo informa. Si la cadena aún no responde, también
 * deja un aviso.
 *
 * Uso (dentro del contenedor backend):
 *   node prisma/check-consistency.js
 */

const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const { PrismaClient } = require('@prisma/client');
const lib = require('./demo-lib');

const prisma = new PrismaClient();

const RPC_URL = process.env.BLOCKCHAIN_RPC_URL || 'http://hardhat:8545';
const CONTRACT_ADDRESS =
  process.env.CONTRACT_DOCUMENT_REGISTRY || '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const STATUS_DIR = process.env.STATUS_DIR || '/app/shared';
const WARNING_FILE = path.join(STATUS_DIR, 'startup-warning.txt');

const FIX_HINT =
  'Para volver a una demo limpia: `docker compose down -v` y vuelve a arrancar.';

function writeWarning(message) {
  fs.mkdirSync(STATUS_DIR, { recursive: true });
  fs.writeFileSync(WARNING_FILE, message ? `${message}\n` : '', 'utf8');
}

async function main() {
  let warning = '';

  try {
    const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, {
      polling: false,
      staticNetwork: true,
    });
    await lib.waitForContract(provider, CONTRACT_ADDRESS, 30000);

    const abi = JSON.parse(fs.readFileSync(lib.resolveContractAbiPath(), 'utf8')).abi;
    const registry = new ethers.Contract(CONTRACT_ADDRESS, abi, provider);

    const documents = await prisma.document.findMany({
      where: { blockchainId: { not: null } },
      select: { id: true, name: true, blockchainId: true },
    });

    const missing = [];
    for (const document of documents) {
      try {
        const onchain = await registry.getDocument(document.blockchainId);
        if (onchain.owner === ethers.ZeroAddress) {
          missing.push(document);
        }
      } catch {
        // Si una consulta concreta falla, se cuenta como no verificada.
        missing.push(document);
      }
    }

    if (missing.length > 0) {
      const sample = missing
        .slice(0, 3)
        .map((document) => `«${document.name}»`)
        .join(', ');
      const more = missing.length > 3 ? ` y ${missing.length - 3} más` : '';
      warning =
        `La base de datos tiene ${documents.length} documentos con registro on-chain, ` +
        `pero ${missing.length} no existen en la cadena actual (${sample}${more}). ` +
        'Suele ocurrir si se borró el volumen de la cadena sin borrar el de la base de datos. ' +
        FIX_HINT;
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    warning =
      `No se pudo comprobar la cadena al arrancar (${detail}). ` +
      'La lista puede mostrar documentos que la cadena ya no contiene. ' +
      FIX_HINT;
  }

  writeWarning(warning);

  if (warning) {
    console.warn(`[consistency] ${warning}`);
  } else {
    console.log('[consistency] Base de datos y cadena coinciden.');
  }
}

main()
  .catch((error) => {
    const detail = error instanceof Error ? error.message : String(error);
    writeWarning(
      `No se pudo comprobar la consistencia entre base de datos y cadena (${detail}). ` +
        FIX_HINT
    );
    console.error(`[consistency] Error inesperado: ${detail}`);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
