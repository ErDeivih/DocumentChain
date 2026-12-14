# DocumentChain

Plataforma web para guardar documentos cifrados, conservar el historial de sus versiones y permisos, y comprobar después que un archivo no ha cambiado. El contenido se cifra en el navegador y vive fuera de la cadena (IPFS); la cadena (Ethereum, en red local) solo guarda hashes, versiones, firmas, permisos y eventos.

Es el Trabajo de Fin de Grado de David Pérez Velasco (Grado en Ingeniería Informática, Universidad de Salamanca, julio de 2026). Es un **prototipo académico**: se ha validado en una red local, el contrato no ha pasado una auditoría y no hay despliegue público. Sirve para estudiar y probar el flujo, no para guardar documentos reales.

<img src="docs/capturas/05-mis-documentos.png" alt="Pantalla «Mis documentos» de DocumentChain" width="820" />

## Capturas

| Mis documentos | Verificación correcta | Verificación de uno alterado |
|---|---|---|
| <img src="docs/capturas/05-mis-documentos.png" alt="Lista de documentos del usuario" width="270" /> | <img src="docs/capturas/09-verificar-ok.png" alt="Un documento que verifica bien" width="270" /> | <img src="docs/capturas/10-verificar-alterado.png" alt="Un documento alterado, detectado" width="270" /> |

## Arranque en un comando

Requisito: **Docker Desktop** (Windows/macOS) o Docker Engine + Compose (Linux). No hace falta Node ni MetaMask para la demo.

```bash
docker compose up --build
```

La primera vez tarda unos minutos (compila el contrato, instala dependencias y construye las imágenes). Cuando termine, verás un aviso como este:

```
============================================================
 DocumentChain está listo
 Abre en el navegador:  http://localhost:5173
 Usuario demo:          demo
 Contraseña demo:       Demo1234!
 Ficheros de prueba:    demo/acta-reunion-v1.txt y -v2.txt
============================================================
```

En Windows también puedes usar el lanzador, que comprueba que Docker está encendido y espera a que la app responda:

```powershell
.\iniciar.cmd
# o, si tu política de PowerShell lo permite:
.\iniciar.ps1
```

Si Windows bloquea el `.ps1` por la política de ejecución, `iniciar.cmd` lo lanza con `-ExecutionPolicy Bypass`.

En Linux/macOS:

```bash
./iniciar.sh
```

Abre **http://localhost:5173** y entra con `demo` / `Demo1234!`.

### Qué levanta

| Servicio | Dirección | Para qué |
| --- | --- | --- |
| Frontend | http://localhost:5173 | Interfaz web (React + Nginx) |
| API | http://localhost:5173/api/health | Backend (Node + Express + Prisma), a través de Nginx |
| Blockchain | http://localhost:8545 | Nodo local Anvil (Foundry) con el contrato desplegado solo y estado persistente |
| IPFS | http://localhost:5001 (API) / http://localhost:8081 (gateway) | Nodo Kubo con los archivos cifrados |
| PostgreSQL | solo red interna | Usuarios, documentos y versiones |

Los puertos se pueden cambiar con un `.env` (`FRONTEND_PORT`, `HARDHAT_PORT`, `IPFS_GATEWAY_PORT`, etc.) si ya están ocupados. El backend no se expone al host: se usa a través del frontend.

El contrato `DocumentRegistry` se despliega la primera vez y después se conserva: el nodo guarda su estado en el volumen `hardhat-data` y el backend lee la dirección real del despliegue. No hay que copiarla a mano en ningún `.env`. El frontend también la recibe del backend al iniciar sesión.

## Recorrido de 2 minutos

La demo ya trae un usuario y un acta con dos versiones registradas, para que se vea el historial nada más entrar.

1. **Entra** en http://localhost:5173 con `demo` / `Demo1234!`. En *Mis documentos* verás **Acta de reunión (demo).txt**.
2. **Historial y versiones.** Abre el acta y mira la pestaña *Versiones*: v2 es la operativa y v1 sigue disponible. En *Historial* cada versión muestra el hash de su transacción en la cadena.
3. **Verifica un documento auténtico.** Ve a *Verificar* (también está en `/verify`, sin necesidad de iniciar sesión) y sube `demo/acta-reunion-v1.txt`. Debe decir que el documento está verificado, con su propietario, versión y CID.
4. **Verifica uno alterado.** Copia ese mismo fichero, añade cualquier texto al final y súbelo. Debe decir que no se encuentra: un solo byte de diferencia cambia el hash.
5. **Sube un documento y una nueva versión.** Con la sesión de demo, *Mis documentos → Subir documento*, elige un `.txt` o `.pdf` pequeño. Después abre ese documento y usa *Versiones → Subir nueva versión* con otro archivo del mismo tipo. La wallet local firma sola: no hay que configurar MetaMask.

La wallet de la demo es una cuenta desbloqueada del nodo Hardhat (la #1). Sus claves son públicas y solo existen en tu máquina.

## Parar, reanudar y borrar

La base de datos **y la cadena** se guardan en volúmenes de Docker, así que se puede parar y volver a arrancar sin perder nada:

```bash
# Parar los contenedores (conserva la BD, la cadena y IPFS)
docker compose down

# Volver a arrancar donde lo dejaste: los documentos siguen en la lista y verifican
docker compose up -d

# Reiniciar solo el nodo de la cadena (el estado se conserva)
docker compose restart hardhat

# Parar y BORRAR TODO: base de datos, cadena, IPFS y despliegues
docker compose down -v
```

El nodo es **Anvil** con el estado volcado a `hardhat-data` cada pocos segundos y al parar. Al arrancar, si el contrato ya existe en ese estado **no se redespliega**; si el volumen de la cadena se borró pero el despliegue no, se vuelve a desplegar en la misma dirección. Solo `docker compose down -v` deja el entorno como recién descargado. Los ficheros `demo/acta-reunion-*.txt` se generan de nuevo en cada arranque.

Si al arrancar la base de datos y la cadena no cuadran (por ejemplo, porque se borró solo uno de los volúmenes), el banner de inicio muestra un **aviso de consistencia** con la forma de arreglarlo.

La primera vez tarda más porque se descarga la imagen de Foundry/Anvil y se compila el contrato.

## Datos de demostración

Se crean solos si `SEED_DEMO=true` (valor por defecto). Para arrancar con la base vacía:

```bash
SEED_DEMO=false docker compose up --build
# En PowerShell:
$env:SEED_DEMO="false"; docker compose up --build
```

También puedes lanzar el seed a mano sobre un entorno ya arrancado:

```bash
docker compose exec backend node prisma/seed-demo.js
```

Usuario: `demo` — Contraseña: `Demo1234!`. Puedes cambiarlos en un `.env` a partir de `.env.example` antes del primer arranque.

## Sin MetaMask (wallet local de demo)

En la imagen de Docker, el frontend se compila con `VITE_LOCAL_WALLET=true`. Si el navegador no tiene ninguna wallet instalada, la app inyecta un proveedor EIP-1193 que reenvía las peticiones al nodo Hardhat y firma con su cuenta desbloqueada. Al iniciar sesión, esa wallet se conecta sola, así que subir documentos, crear versiones y compartir funciona sin instalar nada.

### Usar MetaMask (opcional)

Si prefieres la wallet real, arranca con `VITE_LOCAL_WALLET=false` y:

1. Instala MetaMask y añade la red: RPC `http://127.0.0.1:8545`, chain ID `31337`, moneda `ETH`.
2. Importa una cuenta de prueba del nodo (por ejemplo, la cuenta #1):
   `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d`.
3. En *Ajustes → Wallets → Conectar wallet*, firma el reto. La cuenta demo ya está guardada; si usas otra cuenta, añádela.

**Esas claves son públicas: no las uses nunca en una red real.**

## Pruebas

Prueba automática del recorrido completo contra la instancia Docker (login, historial, verificación auténtica y alterada, subida de documento y de una segunda versión):

```bash
docker compose exec backend node prisma/verify-demo.js
```

Pruebas del contrato:

```bash
cd smart-contracts
npm ci
npx hardhat test
```

La copia de este repositorio trae una suite de 108 pruebas: el 11/12/2026 pasaban 106 y fallaban 2 (archivar o desarchivar un documento que ya estaba en ese estado: el test espera un que no haga nada y el contrato revierte). La memoria cita 127 pruebas con el 100 % de líneas; esa suite no está en este repositorio.

## Problemas frecuentes

- **`docker compose up` falla al construir.** Comprueba que Docker Desktop está encendido y con conexión a Internet la primera vez (se descargan imágenes y dependencias). Si el error es de puertos, mira el punto siguiente.
- **`port is already allocated`.** Otro proceso usa 8545, 5001, 8081 o 5173. Crea un `.env` y cambia el puerto correspondiente (`HARDHAT_PORT`, `IPFS_GATEWAY_PORT`, `FRONTEND_PORT`…). PostgreSQL y el backend no se exponen al host, así que no chocan con otros contenedores.
- **La app carga pero no hay datos demo.** Mira `docker compose logs backend`; si el seed falló, ejecuta `docker compose exec backend node prisma/seed-demo.js`. Si vienes de una ejecución anterior, `docker compose down -v` y vuelve a arrancar.
- **La cadena y la BD no cuadran.** Si el banner avisa de inconsistencia, se borró uno de los volúmenes sin el otro. Para empezar de cero sin restos: `docker compose down -v` y arranca otra vez. `down` sin `-v`, en cambio, conserva todo.
- **«No hay firmante disponible. Conecta tu wallet.»** Con MetaMask, la conexión vive en la pestaña abierta: vuelve a *Ajustes → Wallets → Conectar wallet*. Con la wallet local de Docker no debería ocurrir; si ocurre, recarga la página.
- **Tras registrarte aparece «Verifica tu correo».** En local `SKIP_EMAIL_VERIFICATION=true`; puedes iniciar sesión directamente. No hay servidor SMTP real y los correos solo quedan en el log.
- **Quiero ver los logs.** `docker compose logs -f backend frontend hardhat ipfs-node`.

## Limitaciones

- Solo se ha probado en una red local; en una pública habría gas y confirmaciones más lentas.
- El contrato no ha pasado una auditoría profesional.
- IPFS no garantiza que el archivo siga disponible: depende de que alguien lo mantenga anclado.
- El cifrado protege el contenido, no los metadatos (usuarios, versiones, permisos, eventos).
- La seguridad depende de que cada persona custodie su wallet y su clave de recuperación.
- La firma es criptográfica; no es una firma electrónica cualificada (eIDAS).
- Sin firma colectiva, sin aplicación móvil y sin despliegue público.
- Es una demo para tu propio equipo: los puertos solo escuchan en `127.0.0.1` y trae secretos de desarrollo (`JWT_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_REGISTRATION_SECRET`) y cuentas de prueba públicas de Hardhat. No expongas estos puertos fuera de tu equipo; si lo haces, pon secretos propios en `.env`.

## Licencia

Este repositorio **no tiene fichero `LICENSE`**: no puede darse por licenciado. Si quieres usarlo o reutilizarlo, pregúntale antes al autor.

## Presentación

[Ficha de presentación en el portfolio](https://davidperezvelasco.github.io/proyectos/documentchain/)

## English (short version)

DocumentChain is a web app to store encrypted documents, keep a verifiable version history and check later that a file has not changed. Files are encrypted in the browser and stored on IPFS; the local Ethereum chain only stores hashes, versions, signatures, permissions and events. It is an academic prototype (BSc thesis) and has not been audited.

Requirements: Docker Desktop (or Docker Engine + Compose). No Node or MetaMask needed for the demo.

```bash
docker compose up --build
```

Open **http://localhost:5173** and log in with `demo` / `Demo1234!`. A sample document with two registered versions is created automatically. Verify `demo/acta-reunion-v1.txt` (authentic) or an altered copy in the *Verify* page. The demo uses a local account through an injected wallet, so no browser extension is required. The local chain (Anvil) and the database are stored in Docker volumes: `docker compose down` keeps everything and `docker compose up -d` resumes where you left off; `docker compose down -v` wipes everything. Run the automated end-to-end check with `docker compose exec backend node prisma/verify-demo.js`.
