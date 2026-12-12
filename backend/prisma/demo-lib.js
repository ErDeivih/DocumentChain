/**
 * Utilidades compartidas por el seed de demostración y la prueba automática.
 *
 * Reproducen en Node el cifrado que hace el navegador (AES-256-GCM + RSA-OAEP
 * SHA-256) para poder crear documentos de ejemplo válidos sin abrir la interfaz.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const RSA_MODULUS_LENGTH = 4096;
const PBKDF2_ITERATIONS = 600000;

function b64(buffer) {
  return Buffer.from(buffer).toString('base64');
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function generateRsaKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: RSA_MODULUS_LENGTH,
    publicExponent: 0x10001,
  });

  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString().trim(),
    privateKeyDer: privateKey.export({ type: 'pkcs8', format: 'der' }),
  };
}

/**
 * Cifra la clave privada (DER PKCS#8) con la contraseña, en el formato que
 * espera el frontend: salt:iv:authTag:ciphertext (Base64).
 */
function encryptPrivateKeyDer(privateKeyDer, password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(privateKeyDer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${b64(salt)}:${b64(iv)}:${b64(authTag)}:${b64(ciphertext)}`;
}

/**
 * Cifra un contenido con una clave AES nueva y protege esa clave con RSA-OAEP.
 */
function encryptFile(content, publicKeyPem) {
  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const encrypted = Buffer.concat([cipher.update(content), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const encryptedSymmetricKey = crypto.publicEncrypt(
    { key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    aesKey
  );

  return {
    encryptedFile: encrypted,
    encryptedSymmetricKey: encryptedSymmetricKey.toString('base64'),
    contentHash: sha256(content),
    iv: b64(iv),
    authTag: b64(authTag),
  };
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadToIPFS(buffer, apiUrl) {
  const base = (apiUrl || process.env.IPFS_API_URL || 'http://ipfs-node:5001').replace(/\/$/, '');
  let lastError;

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    try {
      const formData = new FormData();
      formData.append('file', new Blob([new Uint8Array(buffer)]), 'documentchain.enc');
      const response = await fetch(`${base}/api/v0/add?pin=true&cid-version=1`, {
        method: 'POST',
        body: formData,
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        throw new Error(`IPFS ${response.status} ${response.statusText}`);
      }
      const text = (await response.text()).trim();
      const parsed = JSON.parse(text);
      if (!parsed.Hash) {
        throw new Error('IPFS no devolvió un CID');
      }
      return parsed.Hash;
    } catch (error) {
      lastError = error;
      await sleep(1000);
    }
  }

  throw new Error(`No se pudo subir a IPFS: ${lastError && lastError.message}`);
}

function resolveContractAbiPath() {
  const candidates = [
    '/smart-contracts/artifacts/contracts/DocumentRegistry.sol/DocumentRegistry.json',
    path.resolve(process.cwd(), 'smart-contracts/artifacts/contracts/DocumentRegistry.sol/DocumentRegistry.json'),
    path.resolve(process.cwd(), '../smart-contracts/artifacts/contracts/DocumentRegistry.sol/DocumentRegistry.json'),
    path.resolve(__dirname, '../../smart-contracts/artifacts/contracts/DocumentRegistry.sol/DocumentRegistry.json'),
    path.resolve(process.cwd(), '_prebuilt/contracts/DocumentRegistry.sol/DocumentRegistry.json'),
    path.resolve(__dirname, '../_prebuilt/contracts/DocumentRegistry.sol/DocumentRegistry.json'),
  ];

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error('No se encontró DocumentRegistry.json');
  }
  return found;
}

async function waitForContract(provider, address, timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const code = await provider.getCode(address);
      if (code && code !== '0x') {
        return;
      }
    } catch {
      // El nodo todavía no responde.
    }
    await sleep(1000);
  }
  throw new Error(`El contrato ${address} no apareció en la cadena`);
}

function buildDemoFiles() {
  const v1 = [
    'ACTA DE REUNIÓN - Documento de demostración de DocumentChain',
    'Versión 1',
    '',
    'Proyecto: DocumentChain (TFG de David Pérez Velasco)',
    'Fecha: 2026-12-11',
    'Asistentes: David, Marta y Lucía',
    '',
    'Acuerdos:',
    '1. Se aprueba el calendario de pruebas de la plataforma.',
    '2. Cada versión del acta se registra en blockchain con su hash.',
    '3. La verificación se hará subiendo el archivo original.',
    '',
    'Firmado: David',
    '',
  ].join('\n');

  const v2 = [
    'ACTA DE REUNIÓN - Documento de demostración de DocumentChain',
    'Versión 2',
    '',
    'Proyecto: DocumentChain (TFG de David Pérez Velasco)',
    'Fecha: 2026-12-11',
    'Asistentes: David, Marta y Lucía',
    '',
    'Acuerdos:',
    '1. Se aprueba el calendario de pruebas de la plataforma.',
    '2. Cada versión del acta se registra en blockchain con su hash.',
    '3. La verificación se hará subiendo el archivo original.',
    '4. Nueva versión: se añade una prueba con un archivo alterado.',
    '',
    'Firmado: David y Marta',
    '',
  ].join('\n');

  return { v1, v2 };
}

// Nonce leído por HTTP directo, sin la caché del provider de ethers: tras
// confirmar una transacción, getTransactionCount puede devolver el valor
// anterior y la siguiente transacción reutiliza el nonce (NONCE_EXPIRED).
async function fetchNonce(rpcUrl, address) {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_getTransactionCount',
      params: [address, 'latest'],
    }),
  });
  const payload = await response.json();
  if (payload.error || typeof payload.result !== 'string') {
    throw new Error(`No se pudo leer el nonce: ${payload.error?.message || 'respuesta RPC inválida'}`);
  }
  return parseInt(payload.result, 16);
}

async function waitForNonce(rpcUrl, address, minNonce) {
  let nonce = await fetchNonce(rpcUrl, address);
  for (let attempt = 0; attempt < 40 && nonce < minNonce; attempt++) {
    await sleep(250);
    nonce = await fetchNonce(rpcUrl, address);
  }
  return nonce;
}

module.exports = {
  sha256,
  generateRsaKeyPair,
  encryptPrivateKeyDer,
  encryptFile,
  uploadToIPFS,
  resolveContractAbiPath,
  waitForContract,
  buildDemoFiles,
  sleep,
  fetchNonce,
  waitForNonce,
};
