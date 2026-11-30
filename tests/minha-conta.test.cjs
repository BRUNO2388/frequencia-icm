const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const firebase = html.match(/window\.alterarSenhaFirebase = async [\s\S]*?\n    };/)[0];
const formCode = html.slice(html.indexOf('    function alterarSenhaAdministrador()'), html.indexOf('    function alternarFiltroMembro()'));
function fixture(role, reauthenticate) {
  const user = { uid: role, email: role + '@example.test' };
  const auth = { currentUser: user };
  const calls = [];
  const elements = {};
  for (const id of ['dialog','form','atual','nova','confirmar','status','salvar']) {
    elements['senha-' + id] = { addEventListener(event, handler) { this[event] = handler; }, showModal() { this.open = true; }, reset() { this.resetCalled = true; } };
  }
  const get = id => elements['senha-' + id];
  const window = { firebaseAuth: auth };
  const context = vm.createContext({
    window, auth, document: { getElementById: id => elements[id] },
    EmailAuthProvider: { credential: (email, password) => ({ email, password }) },
    reauthenticateWithCredential: async (account, credential) => {
      calls.push(['reauth', account, credential]);
      await reauthenticate?.(auth);
    },
    updatePassword: async (account, password) => calls.push(['update', account, password]),
  });
  vm.runInContext(firebase + formCode, context);
  context.alterarSenhaAdministrador();
  return { get, calls, user, submit: () => get('form').submit({ preventDefault() {}, target: get('form') }) };
}
for (const role of ['admin', 'member']) {
  test(role + ' opens Minha conta and changes password after reauthentication', async () => {
    const { get, calls, user, submit } = fixture(role);
    assert.equal(get('dialog').open, true);
    get('atual').value = 'old-pass';
    get('nova').value = get('confirmar').value = 'new-pass';
    await submit();
    assert.deepEqual(calls, [
      ['reauth', user, { email: user.email, password: 'old-pass' }],
      ['update', user, 'new-pass'],
    ]);
    assert.match(get('status').textContent, /sucesso/);
    assert.equal(get('salvar').disabled, false);
  });
}
test('password mismatch, weak and same password are rejected', async () => {
  const { get, calls, submit } = fixture('member');
  get('atual').value = 'old-pass';
  for (const [password, confirmation] of [['new-pass', 'new-other'], ['short', 'short'], ['old-pass', 'old-pass']]) {
    get('nova').value = password;
    get('confirmar').value = confirmation;
    await submit();
  }
  assert.equal(calls.length, 0);
});
for (const [scenario, reauth] of [
  ['wrong password', () => { throw Object.assign(new Error(), { code: 'auth/invalid-credential' }); }],
  ['session changed', auth => { auth.currentUser = { uid: 'other' }; }],
]) {
  test(scenario + ' prevents password update', async () => {
    const { get, calls, submit } = fixture('admin', reauth);
    get('atual').value = 'old-pass';
    get('nova').value = get('confirmar').value = 'new-pass';
    await submit();
    assert.equal(calls.length, 1);
    assert.doesNotMatch(get('status').textContent, /sucesso/);
  });
}
