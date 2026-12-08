# Auto Mars con Firebase

## Proyecto del equipo

1. En [Firebase Console](https://console.firebase.google.com/), crea el proyecto **Auto Mars** desde una cuenta administrada por el equipo. Registra una app **Web** y copia el objeto `firebaseConfig` en `firebase-config.js` donde dice `null`. Ese objeto es la configuración del cliente web.
2. En **Authentication → Sign-in method**, habilita **Correo electrónico/contraseña**.
3. En **Firestore Database**, crea la base predeterminada en **modo de producción**. Publica el contenido de `firestore.rules` en la pestaña **Reglas**, o ejecuta `firebase deploy --only firestore:rules --project ID_DEL_PROYECTO` con Firebase CLI.
4. En **Authentication → Users**, crea la primera cuenta y copia su **UID**. En Firestore, crea un documento en la colección `amUsers` cuyo ID sea ese UID. Agrega los campos `user` (string con el nombre mostrado), `rol` (string con valor `admin`) y `on` (booleano `true`). Para las demás cuentas repite el proceso con `admin`, `cajero` o `mecanico`.
5. Abre el proyecto con Live Server en Visual Studio Code o sirve la carpeta con `python -m http.server 5500` y abre [localhost:5500](http://localhost:5500). Inicia sesión con el correo de la cuenta que creaste. Prueba un cliente y una orden ficticios, y consulta esos registros desde otra sesión. Verifica también que un mecánico no pueda leer contactos ni pagos.
6. Para cambiar la contraseña de una cuenta, el usuario puede solicitar un enlace desde **Mi contraseña**. Si el enlace apunta a un dominio distinto al que usa el equipo, revisa la plantilla de correo de Authentication.

## Registros existentes

En la versión anterior, desde el navegador que conserva los datos, inicia sesión como administrador y pulsa **Respaldar**. Guarda ese archivo en privado porque la versión anterior incluía contraseñas. En la versión con Firebase, inicia sesión como administrador y pulsa **Restaurar**. La importación conserva clientes, vehículos, órdenes, fotos, configuración y entradas de bitácora. Las cuentas se crean en Authentication y los perfiles se asignan en Firestore. Las contraseñas antiguas se descartan.

Una restauración sustituye los registros operativos y agrega la bitácora importada. Admite hasta 400 cambios de documento por operación, sujetos también al límite de tamaño de una transacción de Firestore. Las fotos se almacenan en documentos separados. Si ya usabas Google Drive, los enlaces y miniaturas se conservan y los archivos originales siguen sujetos a los permisos de Drive.

Recepción y administración capturan cargos. Los mecánicos consultan las órdenes, actualizan diagnósticos, tareas, fotos y avance. Usa **Actualizar registros** para consultar cambios de otros equipos. Ante un cambio concurrente, el sistema recarga la copia guardada y pide repetir la operación.
