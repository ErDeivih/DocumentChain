# DocumentChain

Plataforma web para guardar documentos cifrados, conservar el historial de sus versiones y permisos, y poder comprobar después que un archivo no ha cambiado. El contenido se cifra en el navegador y vive fuera de la cadena (IPFS); la cadena (Ethereum, en red local) solo guarda hashes, versiones, firmas, permisos y eventos.

## Contexto: es un TFG

Es el Trabajo de Fin de Grado de David Pérez Velasco, del Grado en Ingeniería Informática de la Universidad de Salamanca (memoria de julio de 2026). Es un **prototipo académico**: se ha validado en una red local de Hardhat, el contrato no ha pasado una auditoría y no hay despliegue público. Sirve para estudiar y probar el flujo, no para guardar documentos reales.

## Arquitectura en cinco líneas

1. **Navegador** (React, TypeScript, Vite): cifra el archivo con AES-256-GCM y protege su clave con RSA-OAEP-4096 (Web Crypto API) antes de enviar nada.
2. **Backend** (Node, Express, Prisma): autentica con JWT y Argon2id y coordina cada operación con el patrón *prepare/confirm*: prepara el registro, la persona firma con su wallet y entonces se confirma.
3. **PostgreSQL**: estado operativo (usuarios, documentos, versiones, notificaciones).
4. **IPFS**: guarda el archivo ya cifrado, direccionado por su CID (nodo propio o servicio Pinata).
5. **Contrato `DocumentRegistry.sol`** (Solidity, OpenZeppelin, Hardhat): registra documentos, versiones, firmas ECDSA, permisos y transferencias, y emite un evento por operación.

## Requisitos

- Docker Desktop (PostgreSQL, la cadena local y el nodo IPFS).
- Node.js 20 o superior (probado con Node 24) y npm.
- Un navegador con una wallet compatible con MetaMask, apuntando a la red local (`http://127.0.0.1:8545`, id de cadena `31337`) y con una de las cuentas de prueba que imprime Hardhat al arrancar (`docker logs documentchain-hardhat`). **Esas claves son públicas: no las uses nunca en una red real.**
- Git.

## Arranque

Esta es la ruta con la que se tomaron las capturas de abajo (11/12/2026). `docker compose up -d --build` de una sola vez **no funciona hoy**: mira «Problemas comunes».

```bash
git clone https://github.com/ErDeivih/DocumentChain.git
cd DocumentChain

# 1. Base de datos y cadena local (Hardhat despliega el contrato al arrancar)
docker compose up -d postgres hardhat

# 2. Nodo IPFS propio (el compose apunta a Pinata por defecto, que pide cuenta)
docker run -d --name documentchain-ipfs -p 127.0.0.1:5001:5001 ipfs/kubo:latest

# 3. Backend (puerto 3000)
cd backend
cp .env.example .env
#   Edita .env y deja estas dos líneas (la primera está vacía en el ejemplo):
#   CONTRACT_DOCUMENT_REGISTRY="0x5FbDB2315678afecb367f032d93F642f64180aa3"
#   SKIP_EMAIL_VERIFICATION=true
npm ci
npx prisma generate
npx prisma db push
npm run build
node dist/index.js

# 4. Frontend (otra terminal, desde la raíz del repo; puerto 5173, /api va por proxy al backend)
cd frontend
npm ci
npm run dev
```

Abre `http://127.0.0.1:5173/`. Comprobación rápida del backend: `http://localhost:3000/api/health`.

| Servicio | Dirección |
| --- | --- |
| Frontend | `http://127.0.0.1:5173` |
| API | `http://localhost:3000/api/health` |
| Cadena local (Hardhat) | `http://127.0.0.1:8545` |
| IPFS (API) | `http://127.0.0.1:5001` |
| PostgreSQL | `127.0.0.1:5433` (usuario, clave y base `documentchain`) |

Para parar todo: `Ctrl+C` en backend y frontend, `docker rm -f documentchain-ipfs` y `docker compose down -v`.

## Usuarios de prueba

**No hay.** La base de datos empieza vacía (el repositorio no incluye semilla): crea tu cuenta desde la pantalla de registro. Con `SKIP_EMAIL_VERIFICATION=true` no hace falta ningún correo. Si quieres repetir el recorrido de abajo, crea un segundo usuario para compartir con él.

## Recorrido de cinco pasos

Todas las capturas son de este recorrido en local, con Hardhat, IPFS y PostgreSQL en Docker.

**1. Crea la cuenta y vincula una wallet.** Al registrarte se muestra **una sola vez** la clave de recuperación (sin ella, los documentos cifrados no se pueden recuperar si olvidas la contraseña). Después, en *Ajustes → Wallets → Conectar wallet*, firma el reto para demostrar que controlas la dirección.

![Clave de recuperación tras el registro](docs/capturas/01-registro-clave-recuperacion.png)
![Wallet vinculada](docs/capturas/02-wallet-vinculada.png)

**2. Sube un documento.** *Mis documentos → Subir documento*. El archivo se cifra en el navegador, se guarda cifrado en IPFS y la wallet firma la transacción que registra su hash en la cadena.

![Subir un documento](docs/capturas/03-subir-documento.png)
![Firma en la wallet](docs/capturas/04-firma-en-wallet.png)
![Mis documentos](docs/capturas/05-mis-documentos.png)

**3. Sube una nueva versión.** En la ficha del documento, pestaña *Versiones → Subir nueva versión*. Debe tener el mismo nombre base y el mismo tipo de archivo; la versión anterior no se pierde.

![Versiones](docs/capturas/06-versiones.png)

**4. Comparte y revoca.** *Compartir*: elige usuario y permiso (lectura o escritura) e indica tu contraseña; la clave del documento se vuelve a cifrar para esa persona y el permiso queda en la cadena. El botón rojo de la lista de compartidos lo revoca con otra transacción.

![Compartir](docs/capturas/07-compartir.png)
![Permiso revocado](docs/capturas/11-permiso-revocado.png)

**5. Comprueba el historial y verifica un archivo.** La pestaña *Historial* muestra cada evento con el hash de su transacción. *Verificar documento → Archivo* compara el hash del archivo con lo registrado: el original se reconoce y una copia con un solo byte cambiado, no.

![Historial con las transacciones](docs/capturas/08-historial-cadena.png)
![Verificación correcta](docs/capturas/09-verificar-ok.png)
![Verificación de un archivo alterado](docs/capturas/10-verificar-alterado.png)

## Pruebas del contrato

```bash
cd smart-contracts
npm ci
npx hardhat test
```

La copia de este repositorio trae una suite de 108 pruebas: el 11/12/2026 pasaban 106 y fallaban 2 (archivar o desarchivar un documento que ya estaba en ese estado: el test espera que no haga nada y el contrato revierte). La memoria cita 127 pruebas con el 100 % de líneas, 100 % de funciones y 91,27 % de ramas; esa suite no está en este repositorio.

## Problemas comunes

- **`docker compose up -d --build` falla.** En un clon limpio, `Dockerfile.backend.v2` copia `backend/scripts` (no está en el repositorio) y el Prisma Client generado en tu máquina (`backend/node_modules/.prisma`); además el compose usa Pinata como IPFS. Por eso el arranque de arriba usa Docker solo para PostgreSQL, la cadena y IPFS, y Node para backend y frontend.
- **`port is already allocated` en el 5433.** Otra cosa usa ese puerto. Cambia `127.0.0.1:5433:5432` en `docker-compose.yml` y el puerto de `DATABASE_URL` en `backend/.env`.
- **«No hay firmante disponible. Conecta tu wallet.»** La conexión con la wallet vive en la pestaña abierta: tras recargar la página hay que volver a *Ajustes → Wallets → Conectar wallet* y moverse con los enlaces de la propia aplicación.
- **Tras el registro aparece «Verifica tu correo».** Con `SKIP_EMAIL_VERIFICATION=true` en `backend/.env` puedes ignorarlo e iniciar sesión directamente; sin esa línea, no podrás entrar. Sin servidor SMTP real los correos fallan y solo quedan en el log del backend.
- **Los documentos dejan de aparecer o fallan al verificar tras reiniciar la cadena.** El nodo de Hardhat no conserva el estado al reiniciarse y vuelve a desplegar el contrato, pero la base de datos recuerda lo anterior. Empieza de cero con `docker compose down -v` y vuelve a ejecutar `npx prisma db push`.
- **Falla la subida de una nueva versión, la revocación o la verificación por archivo.** Eran tres fallos del código original (la clave AES se importaba como no extraíble, el validador de `userId` solo admitía CUID y los usuarios se crean con UUID, y la búsqueda por archivo añadía `0x` a un hash guardado sin prefijo). Están corregidos en los dos commits previos a este README, en la rama `readme-portfolio`.

## Limitaciones

- Solo se ha probado en una red local; en una pública habría gas y confirmaciones más lentas.
- El contrato no ha pasado una auditoría profesional.
- IPFS no garantiza que el archivo siga disponible: depende de que alguien lo mantenga anclado.
- El cifrado protege el contenido, no los metadatos (usuarios, versiones, permisos, eventos).
- La seguridad depende de que cada persona custodie su wallet y su clave de recuperación.
- La firma es criptográfica; no es una firma electrónica cualificada (eIDAS).
- Sin firma colectiva, sin aplicación móvil y sin despliegue público.
