# Auditeca Mobile

Aplicativo mobile do **Auditeca — Audiolivros Sincronizados** desenvolvido com **React Native**, **Expo SDK 58**, **Expo Router** e **TypeScript**.

## Recursos Principais

- **Autenticação & Sincronização:** Login e cadastro integrados ao backend Auditeca (`better-auth`) com sessão segura via `expo-secure-store` e opção de modo demonstração offline.
- **Biblioteca & Estante:** Card Hero com cor de destaque do livro, carrossel horizontal, busca, filtros (`Todos`, `Em andamento`, `Concluídos`), visualização Lista/Grade e exclusão com confirmação.
- **Leitor Sincronizado (Texto Corrido & Folha Real PDF):** Destaque palavra a palavra via busca binária `O(log N)`, áudio em segundo plano (`expo-audio`), toque em qualquer palavra para buscar no áudio, temas (`Âmbar Sepia`, `Papel Claro`, `Dark Velvet`), Modo Foco, índice de capítulos e marca-texto com 5 categorias semânticas.
- **Ingestão de Livros & Atividades:** Geração de audiobooks via IA (Edge-TTS na VPS), upload manual (Áudio + JSON + PDF) e Central de Tarefas com acompanhamento em tempo real.

---

## Executar Localmente

1. Instale as dependências:
   ```powershell
   npm install
   ```
2. Configure as variáveis de ambiente copiando `.env.example` para `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
   - `EXPO_PUBLIC_API_URL`: URL do backend Next.js (`https://3-d-synchronized-audiobook-reader.vercel.app`)
   - `EXPO_PUBLIC_AUDIOBOOK_API_URL`: URL da VPS Edge-TTS (`https://auditeca-api.duckdns.org`)
3. Inicie o servidor Expo:
   ```powershell
   npx expo start
   ```
   - Web (com proxy same-origin em `src/app/api/[...path]+api.ts` para evitar CORS): `npm run web`
   - Android: `npm run android`
   - iOS: `npm run ios`

---

## Build Android (`.apk`) via EAS Build

O arquivo `eas.json` já está configurado com perfis `development`, `preview` (`.apk` instalável diretamente no Android) e `production`:

```powershell
npx eas-cli login
npx eas-cli build -p android --profile preview
```

---

## Build iOS Gratuito (`.ipa` Unsigned para SideStore)

É possível gerar um arquivo `.ipa` compilado para iPhone físico (`iphoneos` / `arm64`) gratuitamente via **GitHub Actions (`macos-15`)** sem precisar de Mac nem de conta Apple Developer paga, para assinatura e instalação no iPhone via **SideStore**.

- Workflow: [`.github/workflows/ios-unsigned-ipa.yml`](.github/workflows/ios-unsigned-ipa.yml)
- Script de validação: [`scripts/verify-ios-ipa.sh`](scripts/verify-ios-ipa.sh)
- Guia passo a passo completo: [**`IOS_SIDESTORE_BUILD.md`**](IOS_SIDESTORE_BUILD.md)

---

## Verificação de Qualidade

```powershell
npx tsc --noEmit
npm run lint
```
