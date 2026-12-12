/**
 * Seed de demostración de DocumentChain.
 *
 * Crea (si no existen) el usuario "demo", su wallet (una cuenta pública del
 * nodo Hardhat) y un acta con dos versiones registradas en la cadena y en IPFS.
 * También escribe los ficheros de prueba en /app/demo para poder verificar
 * uno auténtico y uno alterado desde la interfaz.
 *
 * Es idempotente: si ya hay datos demo válidos, no hace nada. Si la cadena se
 * reinició y el documento ya no existe on-chain, lo vuelve a crear.
 *
 * Uso:
 *   node prisma/seed-demo.js
 *   SEED_DEMO=false  -> el entrypoint no lo ejecuta
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const argon2 = require('argon2');
const { ethers } = require('ethers');
const { PrismaClient } = require('@prisma/client');
const lib = require('./demo-lib');

const prisma = new PrismaClient();

const DEMO_USERNAME = process.env.DEMO_USERNAME || 'demo';
const DEMO_EMAIL = process.env.DEMO_EMAIL || 'demo@example.com';
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo1234!';
const DEMO_FULL_NAME = 'Usuario de demostración';
const DEMO_DOC_NAME = 'Acta de reunión (demo).txt';
const DEMO_DIR = process.env.DEMO_DIR || '/app/demo';

// Cuenta #1 del mnemonic público por defecto de Hardhat. Clave de prueba: nunca usar en una red real.
const DEMO_WALLET_PRIVATE_KEY =
  process.env.DEMO_WALLET_PRIVATE_KEY ||
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

const RPC_URL = process.env.BLOCKCHAIN_RPC_URL || 'http://hardhat:8545';
const CONTRACT_ADDRESS = process.env.CONTRACT_DOCUMENT_REGISTRY || '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const IPFS_API_URL = process.env.IPFS_API_URL || 'http://ipfs-node:5001';

function writeDemoFiles() {
  const { v1, v2 } = lib.buildDemoFiles();
  try {
    fs.mkdirSync(DEMO_DIR, { recursive: true });
    fs.writeFileSync(path.join(DEMO_DIR, 'acta-reunion-v1.txt'), v1, 'utf8');
    fs.writeFileSync(path.join(DEMO_DIR, 'acta-reunion-v2.txt'), v2, 'utf8');
    console.log(`[seed-demo] Ficheros de prueba escritos en ${DEMO_DIR}`);
  } catch (error) {
    console.warn(`[seed-demo] No se pudieron escribir los ficheros demo en ${DEMO_DIR}: ${error.message}`);
  }
  return { v1, v2 };
}

async function main() {
  const { v1, v2 } = writeDemoFiles();

  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { polling: false, staticNetwork: true });
  await lib.waitForContract(provider, CONTRACT_ADDRESS);

  const walletSigner = new ethers.Wallet(DEMO_WALLET_PRIVATE_KEY, provider);
  const abi = JSON.parse(fs.readFileSync(lib.resolveContractAbiPath(), 'utf8')).abi;
  const registry = new ethers.Contract(CONTRACT_ADDRESS, abi, walletSigner);

  let user = await prisma.user.findUnique({
    where: { username: DEMO_USERNAME },
    include: { wallets: true },
  });

  if (user && user.fullName !== DEMO_FULL_NAME) {
    console.log(`[seed-demo] Ya existe un usuario "${DEMO_USERNAME}" que no es de demostración. No se toca.`);
    return;
  }

  if (!user) {
    const keyPair = lib.generateRsaKeyPair();
    const encryptedPrivateKey = lib.encryptPrivateKeyDer(keyPair.privateKeyDer, DEMO_PASSWORD);
    const passwordHash = await argon2.hash(DEMO_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
      hashLength: 32,
    });

    user = await prisma.user.create({
      data: {
        id: crypto.randomUUID(),
        username: DEMO_USERNAME,
        email: DEMO_EMAIL,
        passwordHash,
        fullName: DEMO_FULL_NAME,
        role: 'USER',
        publicKey: keyPair.publicKeyPem,
        encryptedPrivateKey,
        emailVerified: true,
      },
      include: { wallets: true },
    });

    await prisma.notificationPreference.create({
      data: { userId: user.id },
    }).catch(() => undefined);

    console.log(`[seed-demo] Usuario demo creado (${DEMO_EMAIL}).`);
  } else {
    console.log('[seed-demo] El usuario demo ya existe; se comprueba el documento de ejemplo.');
  }

  let wallet = user.wallets.find(
    (item) => item.walletAddress.toLowerCase() === walletSigner.address.toLowerCase()
  );

  if (!wallet) {
    wallet = await prisma.wallet.create({
      data: {
        userId: user.id,
        walletAddress: ethers.getAddress(walletSigner.address),
        nickname: 'Wallet local (demo)',
        isPrimary: true,
      },
    });
    console.log(`[seed-demo] Wallet demo vinculada: ${wallet.walletAddress}`);
  }

  const existingDoc = await prisma.document.findFirst({
    where: { ownerId: user.id, name: DEMO_DOC_NAME, tags: { has: 'demo' } },
  });

  if (existingDoc && existingDoc.blockchainId) {
    try {
      const onchain = await registry.getDocument(existingDoc.blockchainId);
      if (
        onchain.owner !== ethers.ZeroAddress &&
        onchain.owner.toLowerCase() === walletSigner.address.toLowerCase() &&
        Number(onchain.latestVersion) >= 2
      ) {
        console.log('[seed-demo] El documento demo ya existe on-chain con sus dos versiones. Nada que hacer.');
        return;
      }
    } catch (error) {
      console.warn(`[seed-demo] No se pudo comprobar el documento on-chain: ${error.message}`);
    }

    console.log('[seed-demo] La cadena ya no tiene el documento demo (nodo reiniciado). Se vuelve a crear.');
    await prisma.document.delete({ where: { id: existingDoc.id } }).catch(() => undefined);
  }

  const encryptionV1 = lib.encryptFile(Buffer.from(v1, 'utf8'), user.publicKey);
  const encryptionV2 = lib.encryptFile(Buffer.from(v2, 'utf8'), user.publicKey);

  const cid1 = await lib.uploadToIPFS(encryptionV1.encryptedFile, IPFS_API_URL);
  const cid2 = await lib.uploadToIPFS(encryptionV2.encryptedFile, IPFS_API_URL);
  console.log(`[seed-demo] Copias cifradas en IPFS: ${cid1} / ${cid2}`);

  const docId = ethers.id(`documentchain-demo-${walletSigner.address}-${Date.now()}`);
  const encryptedKeyHashV1 = ethers.id(encryptionV1.encryptedSymmetricKey);
  const encryptedKeyHashV2 = ethers.id(encryptionV2.encryptedSymmetricKey);

  console.log('[seed-demo] Registrando documento y versión 1 en la cadena...');
  const nonce1 = await lib.waitForNonce(RPC_URL, walletSigner.address, 0);
  const tx1 = await registry.createDocument(
    docId,
    cid1,
    encryptedKeyHashV1,
    `0x${encryptionV1.contentHash}`,
    { nonce: nonce1 }
  );
  const receipt1 = await tx1.wait();

  console.log('[seed-demo] Registrando versión 2 en la cadena...');
  const nonce2 = await lib.waitForNonce(RPC_URL, walletSigner.address, nonce1 + 1);
  const tx2 = await registry.createVersion(
    docId,
    cid2,
    encryptedKeyHashV2,
    `0x${encryptionV2.contentHash}`,
    { nonce: nonce2 }
  );
  const receipt2 = await tx2.wait();

  const [block1, block2] = await Promise.all([
    provider.getBlock(receipt1.blockNumber).catch(() => null),
    provider.getBlock(receipt2.blockNumber).catch(() => null),
  ]);

  const documentId = crypto.randomUUID();
  const metadataHash = lib.sha256(
    Buffer.from(JSON.stringify({ name: DEMO_DOC_NAME, mimeType: 'text/plain', cid1, cid2 }), 'utf8')
  );

  await prisma.document.create({
    data: {
      id: documentId,
      blockchainId: docId,
      name: DEMO_DOC_NAME,
      description: 'Documento de ejemplo con dos versiones ya registradas en blockchain.',
      mimeType: 'text/plain',
      size: BigInt(encryptionV2.encryptedFile.length),
      contentHash: encryptionV1.contentHash,
      metadataHash,
      fileExtension: '.txt',
      ownerId: user.id,
      creatorWalletId: wallet.id,
      visibility: 'PRIVATE',
      encryptedSymmetricKey: encryptionV1.encryptedSymmetricKey,
      encryptionIV: encryptionV1.iv,
      encryptionAuthTag: encryptionV1.authTag,
      blockchainTxHash: tx1.hash,
      tags: ['demo'],
    },
  });

  await prisma.version.createMany({
    data: [
      {
        id: crypto.randomUUID(),
        documentId,
        userId: user.id,
        versionNumber: 1,
        encryptedSymmetricKey: encryptionV1.encryptedSymmetricKey,
        encryptionIV: encryptionV1.iv,
        encryptionAuthTag: encryptionV1.authTag,
        comment: 'Versión inicial del acta',
        blockchainTxHash: tx1.hash,
        ipfsCid: cid1,
        contentHash: encryptionV1.contentHash,
      },
      {
        id: crypto.randomUUID(),
        documentId,
        userId: user.id,
        versionNumber: 2,
        encryptedSymmetricKey: encryptionV2.encryptedSymmetricKey,
        encryptionIV: encryptionV2.iv,
        encryptionAuthTag: encryptionV2.authTag,
        comment: 'Se añade la prueba con archivo alterado',
        blockchainTxHash: tx2.hash,
        ipfsCid: cid2,
        contentHash: encryptionV2.contentHash,
      },
    ],
  });

  await prisma.event.createMany({
    data: [
      {
        id: crypto.randomUUID(),
        eventType: 'DOCUMENT_CREATED',
        userId: user.id,
        documentId,
        transactionHash: tx1.hash,
        blockNumber: receipt1.blockNumber,
        blockTimestamp: block1 ? new Date(block1.timestamp * 1000) : null,
        metadata: { blockchainId: docId, source: 'seed-demo' },
      },
      {
        id: crypto.randomUUID(),
        eventType: 'VERSION_CREATED',
        userId: user.id,
        documentId,
        transactionHash: tx2.hash,
        blockNumber: receipt2.blockNumber,
        blockTimestamp: block2 ? new Date(block2.timestamp * 1000) : null,
        metadata: { blockchainId: docId, versionNumber: 2, source: 'seed-demo' },
      },
    ],
  });

  console.log('');
  console.log('============================================================');
  console.log(' Datos de demostración listos');
  console.log(`   Usuario:    ${DEMO_USERNAME}`);
  console.log(`   Contraseña: ${DEMO_PASSWORD}`);
  console.log(`   Wallet:     ${wallet.walletAddress}`);
  console.log(`   Documento:  ${DEMO_DOC_NAME} (2 versiones)`);
  console.log(`   Blockchain: ${docId}`);
  console.log(`   IPFS:       ${cid1} (v1) / ${cid2} (v2)`);
  console.log('============================================================');
  console.log('');
}

main()
  .catch((error) => {
    console.error('[seed-demo] Error:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
