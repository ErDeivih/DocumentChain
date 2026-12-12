/**
 * Prueba automática del recorrido de DocumentChain contra una instancia local
 * ya arrancada (docker compose up).
 *
 * Comprueba, a través de la API real y firmando con la cuenta pública del nodo
 * Hardhat:
 *   1. Login del usuario demo.
 *   2. El acta demo aparece con dos versiones y sus transacciones.
 *   3. Verificación de un fichero auténtico y de una copia alterada.
 *   4. Subida de un documento nuevo y de una segunda versión (prepare/confirm),
 *      incluyendo subida cifrada a IPFS y transacción en la cadena.
 *
 * Uso (dentro del contenedor backend):
 *   node prisma/verify-demo.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ethers } = require('ethers');
const { PrismaClient } = require('@prisma/client');
const lib = require('./demo-lib');

const prisma = new PrismaClient();

const API_URL = (process.env.API_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const RPC_URL = process.env.BLOCKCHAIN_RPC_URL || 'http://hardhat:8545';
const CONTRACT_ADDRESS = process.env.CONTRACT_DOCUMENT_REGISTRY || '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const IPFS_API_URL = process.env.IPFS_API_URL || 'http://ipfs-node:5001';
const DEMO_DIR = process.env.DEMO_DIR || '/app/demo';
const DEMO_USERNAME = process.env.DEMO_USERNAME || 'demo';
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo1234!';
const WALLET_PRIVATE_KEY =
  process.env.DEMO_WALLET_PRIVATE_KEY ||
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

let passed = 0;

function check(label, condition, detail) {
  if (!condition) {
    throw new Error(`FALLO: ${label}${detail ? ` (${detail})` : ''}`);
  }
  passed += 1;
  console.log(`  OK  ${label}${detail ? ` — ${detail}` : ''}`);
}

async function requestJson(pathname, options = {}) {
  const response = await fetch(`${API_URL}${pathname}`, options);
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    throw new Error(`${options.method || 'GET'} ${pathname} -> ${response.status}: ${text.slice(0, 400)}`);
  }
  return body;
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

async function login() {
  return requestJson('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: DEMO_USERNAME, password: DEMO_PASSWORD }),
  });
}

async function verifyFile(buffer, filename, mimetype = 'text/plain') {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimetype }), filename);
  const body = await requestJson('/api/verify/file', { method: 'POST', body: form });
  return body.result;
}

async function main() {
  console.log('');
  console.log('Prueba automática DocumentChain');
  console.log(`API: ${API_URL}`);

  console.log('\n[1] Login del usuario demo');
  const loginResponse = await login();
  check('login devuelve accessToken', Boolean(loginResponse.accessToken));
  check('usuario demo', loginResponse.user && loginResponse.user.username === DEMO_USERNAME);
  const token = loginResponse.accessToken;
  const publicKey = loginResponse.user.publicKey;

  console.log('\n[2] Documento demo y versiones');
  const walletsResponse = await requestJson('/api/wallets', { headers: authHeaders(token) });
  check('wallet vinculada', walletsResponse.wallets.length >= 1, walletsResponse.wallets[0] && walletsResponse.wallets[0].address);
  const walletId = walletsResponse.wallets[0].id;

  const documentsResponse = await requestJson('/api/documents?limit=50', { headers: authHeaders(token) });
  const demoDoc = documentsResponse.documents.find((doc) => doc.name.includes('Acta de reunión'));
  check('acta demo visible en la lista', Boolean(demoDoc), demoDoc && demoDoc.name);
  check('el acta tiene blockchainId', Boolean(demoDoc.blockchainId));

  const demoVersions = await requestJson(`/api/documents/${demoDoc.id}/versions`, {
    headers: authHeaders(token),
  });
  check('el acta tiene 2 versiones', demoVersions.versions.length === 2, demoVersions.versions.map((v) => v.versionNumber).join(','));
  check(
    'cada versión tiene hash de transacción',
    demoVersions.versions.every((version) => Boolean(version.blockchainTxHash))
  );
  const operational = demoVersions.versions.find((version) => version.isOperational);
  check('la versión 2 es la operacional', operational && operational.versionNumber === 2);

  console.log('\n[3] Verificación auténtica y alterada');
  const v1Path = path.join(DEMO_DIR, 'acta-reunion-v1.txt');
  if (!fs.existsSync(v1Path)) {
    throw new Error(`No existe ${v1Path}. ¿Se ejecutó el seed de demo?`);
  }
  const v1 = fs.readFileSync(v1Path);
  const authentic = await verifyFile(v1, 'acta-reunion-v1.txt');
  check('el fichero original se verifica', authentic.exists === true, authentic.document && authentic.document.name);

  const altered = Buffer.concat([v1, Buffer.from('\nALTERADO\n', 'utf8')]);
  const alteredResult = await verifyFile(altered, 'acta-reunion-v1-alterado.txt');
  check('el fichero alterado no se encuentra', alteredResult.exists === false);

  console.log('\n[3b] La verificación exige el registro en la cadena');
  // Documento que existe SOLO en la base de datos (sin registro on-chain). Antes
  // de este arreglo se daba por verificado; ahora debe rechazarse con un motivo.
  const ghostContent = Buffer.from(`Documento sin registro en cadena ${Date.now()}\n`, 'utf8');
  const ghostHash = crypto.createHash('sha256').update(ghostContent).digest('hex');
  const ghostId = crypto.randomUUID();
  await prisma.document.create({
    data: {
      id: ghostId,
      blockchainId: ethers.id(`ghost-${Date.now()}-${Math.random()}`),
      name: 'fantasma-solo-bd.txt',
      mimeType: 'text/plain',
      size: BigInt(ghostContent.length),
      contentHash: ghostHash,
      metadataHash: ghostHash,
      fileExtension: '.txt',
      ownerId: loginResponse.user.id,
      creatorWalletId: walletId,
      visibility: 'PRIVATE',
      encryptedSymmetricKey: 'UNENCRYPTED',
      tags: ['qa'],
    },
  });
  try {
    const ghostResult = await verifyFile(ghostContent, 'fantasma-solo-bd.txt');
    check(
      'un fichero que solo está en BD no se da por verificado',
      ghostResult.exists === false,
      ghostResult.reason || 'sin motivo'
    );
  } finally {
    await prisma.document.delete({ where: { id: ghostId } }).catch(() => undefined);
  }

  console.log('\n[4] Recorrido completo: subir documento y nueva versión');
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { polling: false, staticNetwork: true });
  const signer = new ethers.Wallet(WALLET_PRIVATE_KEY, provider);
  const abi = JSON.parse(fs.readFileSync(lib.resolveContractAbiPath(), 'utf8')).abi;
  const registry = new ethers.Contract(CONTRACT_ADDRESS, abi, signer);

  const stamp = Date.now();
  const contentV1 = Buffer.from(`Carta de prueba creada por verify-demo ${stamp}\nContenido de la primera version.\n`, 'utf8');
  const contentV2 = Buffer.from(`Carta de prueba creada por verify-demo ${stamp}\nContenido de la segunda version.\n`, 'utf8');

  const encryptedV1 = lib.encryptFile(contentV1, publicKey);
  const prepareForm = new FormData();
  prepareForm.append('encryptedFile', new Blob([new Uint8Array(encryptedV1.encryptedFile)], { type: 'text/plain' }), `carta-${stamp}.txt`);
  prepareForm.append('name', `carta-${stamp}.txt`);
  prepareForm.append('mimeType', 'text/plain');
  prepareForm.append('visibility', 'PRIVATE');
  prepareForm.append('walletId', walletId);
  prepareForm.append('encryptedSymmetricKey', encryptedV1.encryptedSymmetricKey);
  prepareForm.append('contentHash', encryptedV1.contentHash);
  prepareForm.append('encryptionIV', encryptedV1.iv);
  prepareForm.append('encryptionAuthTag', encryptedV1.authTag);

  const prepared = await requestJson('/api/documents/prepare', {
    method: 'POST',
    headers: authHeaders(token),
    body: prepareForm,
  });
  check('prepare de documento devuelve docId e ipfsCid', Boolean(prepared.docId && prepared.ipfsCid));

  const nonceCreate = await lib.waitForNonce(RPC_URL, signer.address, 0);
  const txCreate = await registry.createDocument(
    prepared.docId,
    prepared.ipfsCid,
    prepared.encryptedKeyHash,
    prepared.contentHash,
    { nonce: nonceCreate }
  );
  const receiptCreate = await txCreate.wait();
  check('transacción createDocument confirmada', receiptCreate.status === 1, txCreate.hash);

  await requestJson('/api/documents/confirm', {
    method: 'POST',
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ documentId: prepared.documentId, txHash: txCreate.hash, blockchainId: prepared.docId }),
  });
  check('documento confirmado en el backend', true);

  const encryptedV2 = lib.encryptFile(contentV2, publicKey);
  const versionForm = new FormData();
  versionForm.append('encryptedFile', new Blob([new Uint8Array(encryptedV2.encryptedFile)], { type: 'text/plain' }), `carta-${stamp}.txt`);
  versionForm.append('walletId', walletId);
  versionForm.append('comment', 'Segunda versión creada por la prueba automática');
  versionForm.append('encryptedSymmetricKey', encryptedV2.encryptedSymmetricKey);
  versionForm.append('contentHash', encryptedV2.contentHash);
  versionForm.append('encryptionIV', encryptedV2.iv);
  versionForm.append('encryptionAuthTag', encryptedV2.authTag);

  const preparedVersion = await requestJson(`/api/documents/${prepared.documentId}/versions/prepare`, {
    method: 'POST',
    headers: authHeaders(token),
    body: versionForm,
  });
  check('prepare de versión devuelve versionId e ipfsCid', Boolean(preparedVersion.versionId && preparedVersion.ipfsCid));

  const nonceVersion = await lib.waitForNonce(RPC_URL, signer.address, nonceCreate + 1);
  const txVersion = await registry.createVersion(
    prepared.docId,
    preparedVersion.ipfsCid,
    preparedVersion.encryptedKeyHash,
    preparedVersion.contentHash,
    { nonce: nonceVersion }
  );
  const receiptVersion = await txVersion.wait();
  check('transacción createVersion confirmada', receiptVersion.status === 1, txVersion.hash);

  await requestJson(`/api/documents/${prepared.documentId}/versions/confirm`, {
    method: 'POST',
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      versionId: preparedVersion.versionId,
      txHash: txVersion.hash,
      blockchainVersionNumber: preparedVersion.versionNumber,
    }),
  });
  check('versión confirmada en el backend', true);

  const finalVersions = await requestJson(`/api/documents/${prepared.documentId}/versions`, {
    headers: authHeaders(token),
  });
  check('el documento nuevo tiene 2 versiones', finalVersions.versions.length === 2, finalVersions.versions.map((v) => v.versionNumber).join(','));
  const finalOperational = finalVersions.versions.find((version) => version.isOperational);
  check('la versión 2 del documento nuevo es la operacional', finalOperational && finalOperational.versionNumber === 2);

  const newFileCheck = await verifyFile(contentV2, `carta-${stamp}-v2.txt`);
  check('el fichero de la versión nueva se verifica', newFileCheck.exists === true);

  console.log(`\nRESULTADO: ${passed} comprobaciones correctas. Recorrido completo OK.\n`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error('\nRESULTADO: FALLO\n');
    console.error(error.message || error);
    await prisma.$disconnect().catch(() => undefined);
    process.exitCode = 1;
  });
