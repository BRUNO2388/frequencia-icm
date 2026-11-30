# frequencia-icm
Lista de presença

## Validação local

Com Node.js e Java 21, instale as dependências em um diretório de teste ou
com `npm install --no-save --package-lock=false firebase@12 firebase-tools@15 @firebase/rules-unit-testing@5`.

```sh
node --test tests/minha-conta.test.cjs
npx firebase emulators:exec --project demo-frequencia-icm --only auth,database 'node --test tests/firebase.test.cjs'
```

## Ativação do modo multi-igrejas

1. Exporte a raiz do Realtime Database e guarde uma cópia privada das regras
   ativas. Antes da troca, sincronize alterações offline nos dispositivos de
   Pinhos. A versão nova usa um cache por UID, igreja e perfil.
2. Confira os UIDs existentes no Firebase Authentication. Use uma atualização
   parcial para cadastrar `igrejas/pinhos/config/nome`, `diretorioIgrejas/pinhos`
   e `acessos/<uid>` com `{ "igreja": "pinhos", "perfil": "admin" }` ou
   `"membro"`. Os caminhos existentes de cultos, membros e louvor continuam
   sendo lidos diretamente. Nenhum dado precisa ser movido.
3. Cadastre `superAdmins/<uid>` com o valor booleano `true` para uma conta
   individual de plataforma. Os clientes Firebase não têm permissão de gravar
   nesse caminho. A conta entra no painel Super Admin.
4. Publique as regras do Realtime Database com `firebase deploy --only database
   --project louvorapp-4f609` após verificar a compatibilidade com os demais
   clientes desse banco. Depois publique o site e valide os dois perfis de Pinhos.
5. No painel Super Admin, cadastre a igreja com nome e UID de um administrador
   que já possua conta no Firebase Authentication. Cadastre usuários da mesma
   forma. Cada UID pertence a uma igreja e cada igreja nova começa com a base
   de frequência vazia.
