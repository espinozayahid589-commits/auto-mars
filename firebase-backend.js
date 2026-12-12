import { firebaseConfig } from './firebase-config.js';

const sdk = 'https://www.gstatic.com/firebasejs/12.7.0';
const publicCollections = ['amClients', 'amVehicles', 'amOrders', 'amPhotos'];
const privateCollections = ['amContacts', 'amPayments'];
const migrationLimit = 400;

export function workshopDocuments(data, role) {
  const docs = new Map();
  const put = (collection, id, value) => {
    if (typeof id !== 'string' || !/^[\w.-]{1,128}$/.test(id) || id === '.' || id === '..') {
      throw new Error('El registro tiene un identificador inválido.');
    }
    const path = collection + '/' + id;
    if (docs.has(path)) throw new Error('Hay registros con identificadores repetidos.');
    docs.set(path, value);
  };

  data.clients.forEach(({ id, n, t, e }) => {
    put('amClients', id, { n });
    if (role !== 'mecanico') put('amContacts', id, { t: t ?? '', e: e ?? '' });
  });
  data.vehicles.forEach(({ id, ...vehicle }) => put('amVehicles', id, vehicle));
  data.orders.forEach(({ id, fotos, pays, disc, ent, ...order }) => {
    put('amOrders', id, { ...order, fotos: fotos.map(photo => photo.id) });
    fotos.forEach(({ id: photoId, ...photo }) => put('amPhotos', photoId, photo));
    if (role !== 'mecanico') {
      put('amPayments', id, { pays, disc, ent: ent ?? null });
    }
  });
  if (role === 'admin') {
    data.users.forEach(({ id, user, rol, on }) => put('amUsers', id, { user, rol, on: on !== false }));
  }
  data.audit.forEach(({ id, ...entry }) => put('amAudit', id, entry));
  put('amMeta', 'config', data.cfg);
  put('amMeta', 'folio', { seq: data.seq });
  return docs;
}

function unpack(docs) {
  const all = name => [...docs].filter(([path]) => path.startsWith(name + '/'))
    .map(([path, value]) => ({ ...value, id: path.split('/')[1] }));
  const byDate = field => (a, b) => String(a[field] ?? '').localeCompare(String(b[field] ?? ''));
  return {
    users: all('amUsers'),
    clients: all('amClients').map(client => ({ ...client, ...docs.get('amContacts/' + client.id) })),
    vehicles: all('amVehicles'),
    orders: all('amOrders').map(order => ({
      ...order,
      ...docs.get('amPayments/' + order.id),
      fotos: order.fotos.flatMap(id => {
        const photo = docs.get('amPhotos/' + id);
        return photo ? [{ ...photo, id }] : [];
      })
    })).sort(byDate('fecha')),
    audit: all('amAudit').sort(byDate('t')),
    cfg: docs.get('amMeta/config') ?? {},
    seq: docs.get('amMeta/folio')?.seq ?? 0
  };
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

export function workshopChanges(before, after) {
  const changes = [...after].filter(([key, value]) => !same(before.get(key), value));
  for (const key of before.keys()) {
    if (!after.has(key)) changes.push([key, null]);
  }
  return changes;
}

export async function connectFirebase() {
  if (!firebaseConfig?.projectId || !firebaseConfig?.appId || !firebaseConfig?.apiKey) return null;
  const [appSdk, authSdk, fs] = await Promise.all([
    import(sdk + '/firebase-app.js'),
    import(sdk + '/firebase-auth.js'),
    import(sdk + '/firebase-firestore.js')
  ]);
  const app = appSdk.initializeApp(firebaseConfig);
  const auth = authSdk.getAuth(app);
  await authSdk.setPersistence(auth, authSdk.browserSessionPersistence);
  const db = fs.getFirestore(app);
  const versionRef = fs.doc(db, 'amMeta/version');
  let loadedVersion = null;

  async function load(user) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const start = (await fs.getDocFromServer(versionRef)).data()?.number ?? 0;
      const profile = await fs.getDocFromServer(fs.doc(db, 'amUsers', user.uid));
      const me = profile.data();
      if (!me || me.on !== true || !['admin', 'cajero', 'mecanico'].includes(me.rol)) {
        throw new Error('Tu cuenta aún no tiene acceso al taller. Pide al administrador que revise tu perfil.');
      }
      const names = [...publicCollections];
      if (me.rol !== 'mecanico') names.push(...privateCollections);
      if (me.rol === 'admin') names.push('amUsers', 'amAudit');

      const [collections, metadata] = await Promise.all([
        Promise.all(names.map(name => fs.getDocsFromServer(fs.collection(db, name)))),
        Promise.all(['config', 'folio'].map(id => fs.getDocFromServer(fs.doc(db, 'amMeta', id))))
      ]);
      const end = (await fs.getDocFromServer(versionRef)).data()?.number ?? 0;
      if (start !== end) continue;
      const documents = new Map();
      collections.forEach(collection => collection.forEach(doc => documents.set(doc.ref.path, doc.data())));
      metadata.filter(doc => doc.exists()).forEach(doc => documents.set(doc.ref.path, doc.data()));
      loadedVersion = end;
      return { data: unpack(documents), profile: { ...me, id: profile.id } };
    }
    throw new Error('Los registros cambiaron durante la carga. Vuelve a intentar.');
  }

  async function save(before, after) {
    const changes = workshopChanges(before, after);
    if (!changes.length) return;
    if (changes.length > migrationLimit) {
      throw new Error('El respaldo supera los 400 cambios que pueden aplicarse en una sola restauración.');
    }
    const expectedVersion = loadedVersion;
    await fs.runTransaction(db, async transaction => {
      const snapshot = await transaction.get(versionRef);
      const current = snapshot.data()?.number ?? 0;
      if (current !== expectedVersion) {
        throw new Error('Otro equipo actualizó los registros. Se cargarán los datos nuevos. Repite tu cambio.');
      }
      for (const [path, value] of changes) {
        const ref = fs.doc(db, path);
        if (value === null) transaction.delete(ref);
        else transaction.set(ref, value);
      }
      transaction.set(versionRef, { number: current + 1 });
    });
    loadedVersion = expectedVersion + 1;
  }

  return {
    observe: handler => authSdk.onAuthStateChanged(auth, handler),
    login: (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
    logout: () => authSdk.signOut(auth),
    resetPassword: () => authSdk.sendPasswordResetEmail(auth, auth.currentUser.email),
    load,
    save
  };
}
