const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { initializeApp, deleteApp } = require('firebase/app');
const { ref, get, set, update } = require('firebase/database');
const {
  getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, EmailAuthProvider, reauthenticateWithCredential, updatePassword
} = require('firebase/auth');

const projeto = 'demo-frequencia-icm';
let ambiente;
let superDb;

before(async () => {
  ambiente = await initializeTestEnvironment({
    projectId: projeto,
    database: { rules: readFileSync('database.rules.json', 'utf8') }
  });
  await ambiente.clearDatabase();
  await ambiente.withSecurityRulesDisabled(async context => {
    await set(ref(context.database()), {
      superAdmins: { plataforma: true },
      diretorioIgrejas: { pinhos: 'ICM Pinhos' },
      igrejas: { pinhos: { config: { nome: 'ICM Pinhos' } } },
      acessos: { pinhosAdmin: { igreja: 'pinhos', perfil: 'admin' }, pinhosMembro: { igreja: 'pinhos', perfil: 'membro' } },
      cultos_app: {
        membros: { pessoa: { nome: 'Pessoa de teste' } },
        registros: { culto: { finalizado: true } }
      },
      registros_louvor: { '2026-11-30': { pessoa: { nome: 'Pessoa de teste', status: 'presente' } } }
    });
  });
  superDb = ambiente.authenticatedContext('plataforma').database();
});

after(async () => ambiente?.cleanup());

test('Super Admin cadastra igreja e o administrador em uma operação atômica', async () => {
  const cadastro = {
    'igrejas/igreja-b/config': { nome: 'Igreja B' },
    'diretorioIgrejas/igreja-b': 'Igreja B',
    'acessos/bAdmin': { igreja: 'igreja-b', perfil: 'admin' }
  };
  const pinhosDb = ambiente.authenticatedContext('pinhosAdmin').database();
  await assertFails(update(ref(pinhosDb), cadastro));
  await assertSucceeds(update(ref(superDb), cadastro));
  await assertFails(update(ref(superDb), cadastro));
  await assertFails(set(ref(superDb, 'acessos/pinhosAdmin'), { igreja: 'igreja-b', perfil: 'admin' }));
  await assertFails(set(ref(superDb, 'acessos/orfao'), { igreja: 'inexistente', perfil: 'admin' }));
  await assertFails(update(ref(superDb), {
    'igrejas/igreja-c/config': { nome: 'Igreja C' },
    'diretorioIgrejas/igreja-c': 'Igreja C',
    'acessos/bAdmin': { igreja: 'igreja-c', perfil: 'admin' }
  }));
  assert.equal((await get(ref(superDb, 'diretorioIgrejas/igreja-c'))).exists(), false);
  await assertSucceeds(set(ref(superDb, 'acessos/bMembro'), { igreja: 'igreja-b', perfil: 'membro' }));
  assert.equal((await get(ref(superDb, 'diretorioIgrejas/igreja-b'))).val(), 'Igreja B');
});

test('Ambas as igrejas isolam usuários, membros, presenças e histórico', async () => {
  const bAdmin = ambiente.authenticatedContext('bAdmin').database();
  const bMembro = ambiente.authenticatedContext('bMembro').database();
  const pinhos = ambiente.authenticatedContext('pinhosAdmin').database();
  const pinhosMembro = ambiente.authenticatedContext('pinhosMembro').database();
  const desconhecido = ambiente.authenticatedContext('semAcesso').database();
  const anonimo = ambiente.unauthenticatedContext().database();
  const dadosB = 'igrejas/igreja-b/dados';
  assert.equal((await get(ref(bAdmin, dadosB + '/cultos_app/membros'))).exists(), false);
  await assertSucceeds(set(ref(bAdmin, dadosB + '/cultos_app/membros/novo'), { nome: 'Pessoa B' }));
  await assertSucceeds(get(ref(bMembro, dadosB + '/cultos_app/membros')));
  await assertSucceeds(set(ref(bMembro, dadosB + '/cultos_app/pendentes/culto/presencas/novo'), 'presente'));
  await assertSucceeds(get(ref(bAdmin, dadosB + '/cultos_app/pendentes')));
  await assertFails(get(ref(bMembro, dadosB + '/cultos_app/pendentes')));
  await assertFails(set(ref(bMembro, dadosB + '/cultos_app/registros/culto'), { finalizado: true }));
  await assertFails(set(ref(bMembro, dadosB + '/cultos_app/membros/novo'), { nome: 'Outro' }));
  for (const contexto of [bAdmin, bMembro, superDb, desconhecido, anonimo]) {
    for (const path of ['cultos_app/membros', 'cultos_app/registros', 'registros_louvor']) {
      await assertFails(get(ref(contexto, path)));
    }
  }
  for (const contexto of [pinhos, pinhosMembro, superDb, desconhecido, anonimo]) {
    await assertFails(get(ref(contexto, dadosB + '/cultos_app/membros')));
    await assertFails(set(ref(contexto, dadosB + '/cultos_app/pendentes/culto'), { finalizado: true }));
  }
  await assertFails(get(ref(bAdmin, 'acessos/pinhosAdmin')));
  await assertFails(set(ref(bAdmin, 'superAdmins/bAdmin'), true));
  await assertFails(set(ref(bMembro, 'acessos/bMembro/perfil'), 'admin'));
  await assertFails(get(ref(superDb, 'igrejas')));
  assert.deepEqual((await get(ref(pinhos, 'cultos_app/registros/culto'))).val(), { finalizado: true });
  assert.equal((await get(ref(pinhos, 'membros_louvor'))).exists(), false);
  await assertSucceeds(get(ref(pinhosMembro, 'registros_louvor')));
});

test('Firebase Auth troca senha e passa a recusar a anterior', async () => {
  const app = initializeApp({ projectId: projeto, apiKey: 'demo-key' });
  try {
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST, { disableWarnings: true });
    for (const perfil of ['admin', 'membro']) {
      const email = perfil + '@example.test';
      const { user } = await createUserWithEmailAndPassword(auth, email, 'senha-antiga-123');
      await assert.rejects(reauthenticateWithCredential(user, EmailAuthProvider.credential(email, 'senha-incorreta')));
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, 'senha-antiga-123'));
      await updatePassword(user, 'senha-nova-123');
      await signOut(auth);
      await assert.rejects(signInWithEmailAndPassword(auth, email, 'senha-antiga-123'));
      await signInWithEmailAndPassword(auth, email, 'senha-nova-123');
      await signOut(auth);
    }
  } finally {
    await deleteApp(app);
  }
});
