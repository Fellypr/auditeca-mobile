# Build Gratuito de iOS `.ipa` (Unsigned) via GitHub Actions + SideStore

Este guia explica como compilar o **Auditeca Mobile** para **iPhone físico (`iphoneos` / `arm64`)** sem possuir um Mac e sem pagar a conta Apple Developer (US$ 99/ano), gerando um arquivo `.ipa` **não assinado (unsigned)** no **GitHub Actions (macOS)** para ser assinado e instalado no seu iPhone pelo **SideStore**.

> **Importante — Transparência Técnica:**  
> Um arquivo `.ipa` **unsigned** (sem assinatura criptográfica da Apple) **NÃO pode ser instalado diretamente no iOS** (o iPhone recusa qualquer app sem assinatura válida). O papel do GitHub Actions é compilar o binário nativo real (`arm64` / `iPhoneOS`) com o bundle JavaScript embarcado; o **SideStore** faz a assinatura com o seu **Apple ID gratuito** e instala o aplicativo no aparelho.

---

## 1. Pré-requisitos

- Uma conta gratuita no **GitHub**.
- Git instalado no Windows.
- Um **iPhone** com o **SideStore** configurado (e o pareamento inicial realizado com Apple ID gratuito + WireGuard/StosVPN conforme a documentação oficial do SideStore).

---

## 2. Subir o Projeto para o GitHub (a partir do Windows)

A partir da pasta `AudioBook` no PowerShell:

```powershell
cd C:\Users\Gal\Documents\Projetos\BookAudioMobile\AudioBook

# Verifique o status do repositório
git status

# Adicione os arquivos e faça o commit (o arquivo .env já está no .gitignore)
git add .
git commit -m "feat: configure Auditeca mobile app and iOS SideStore workflow"

# Conecte ao seu repositório remoto no GitHub (substitua pela sua URL)
git remote add origin https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git
git branch -M main
git push -u origin main
```

> **Dica de custo no GitHub Actions:**  
> Em repositórios **públicos**, runners `macos-15` são gratuitos e ilimitados para projetos open-source. Em repositórios **privados**, o GitHub oferece 2.000 minutos/mês no plano gratuito, porém runners macOS possuem **multiplicador de 10x** (1 minuto de macOS consome 10 minutos da cota — um build de ~15 min consome ~150 minutos da cota mensal).

---

## 3. Configurar Variáveis Opcionais no GitHub (Sem Segredos)

O workflow já vem com as URLs públicas padrão do Auditeca:
- `EXPO_PUBLIC_API_URL`: `https://3-d-synchronized-audiobook-reader.vercel.app`
- `EXPO_PUBLIC_AUDIOBOOK_API_URL`: `https://auditeca-api.duckdns.org`

Se quiser sobrescrever esses valores sem editar código:
1. No GitHub, abra **Settings → Secrets and variables → Actions → Variables**.
2. Crie as variáveis públicas (em **Variables**, não Secrets):
   - `EXPO_PUBLIC_API_URL`
   - `EXPO_PUBLIC_AUDIOBOOK_API_URL`

Você também pode informar URLs diferentes diretamente no formulário de execução manual do workflow.

> **Segurança:** Nunca coloque senhas de banco de dados, `BETTER_AUTH_SECRET`, tokens privados ou certificados no app mobile ou em `EXPO_PUBLIC_*`.

---

## 4. Executar o Build do `.ipa` no GitHub Actions

1. No repositório do GitHub, clique na aba **Actions**.
2. No menu lateral esquerdo, selecione o workflow **`iOS Unsigned IPA (SideStore)`**.
3. Clique em **Run workflow** (canto superior direito).
4. Confirme a branch (`main`) e, se desejar, ajuste `api_url` ou `audiobook_api_url`.
5. Clique em **Run workflow** e aguarde o término (~12 a 20 minutos na primeira execução; mais rápido nas próximas graças ao cache de CocoaPods e npm).

### O que o workflow faz automaticamente
- Executa em `macos-15` com Node 22 e o Xcode mais recente disponível.
- Roda `npm ci` e `npx expo prebuild --platform ios --clean --no-install`.
- Instala os pods nativos (`pod install --repo-update`).
- Compila em modo `Release` para dispositivo físico (`-sdk iphoneos`, `-destination "generic/platform=iOS"`, `arm64`) com assinatura de código desabilitada (`CODE_SIGNING_ALLOWED=NO`).
- Empacota `Payload/Auditeca.app` em `Auditeca-ios-unsigned.ipa`, removendo assinaturas residuais (`_CodeSignature` e `embedded.mobileprovision`).
- Executa `scripts/verify-ios-ipa.sh` para validar:
  - Existência de um único `Payload/*.app` e `Info.plist` íntegro;
  - Plataforma alvo **`iPhoneOS`** (bloqueia acidentalmente gerar build de simulador);
  - Binário nativo **`arm64`** com `PLATFORM_IOS`;
  - Presença de `main.jsbundle` (bundle JS Release embarcado);
  - Permissão `UIBackgroundModes` com `audio` (áudio em segundo plano);
  - Ausência de `_CodeSignature`, `embedded.mobileprovision` e entitlements pagos incompatíveis com Apple ID gratuito.

---

## 5. Baixar o `.ipa` e o Relatório de Verificação

1. Quando o job **`Build iOS Unsigned IPA (iphoneos / arm64)`** ficar verde, role até a seção **Artifacts** na parte inferior da página da execução.
2. Clique em **`auditeca-ios-unsigned-ipa`** para baixar o `.zip` (fica disponível por 30 dias).
3. Extraia o `.zip` — dentro dele você encontrará:
   - `Auditeca-ios-unsigned.ipa`
   - `ipa-verification-report.txt` (relatório de validação automática)

---

## 6. Assinar e Instalar no iPhone com SideStore

1. Transfira `Auditeca-ios-unsigned.ipa` para o seu iPhone (via iCloud Drive, Google Drive, AirDrop ou cabo no app **Arquivos**).
2. No iPhone, ative a VPN local exigida pelo **SideStore** (WireGuard / StosVPN).
3. Abra o **SideStore**, vá na aba **My Apps** e toque no botão **`+`** no canto superior esquerdo.
4. Selecione o arquivo `Auditeca-ios-unsigned.ipa`.
5. O SideStore irá assinar o aplicativo automaticamente com o seu **Apple ID gratuito** e instalá-lo na tela inicial.
6. Na primeira instalação com sua conta, vá em **Ajustes → Geral → Gestão de VPN e Dispositivo**, toque no seu Apple ID e selecione **Confiar**.
7. Abra o **Auditeca**!

---

## 7. Limitações Conhecidas do Apple ID Gratuito + SideStore

| Limitação | Detalhe |
| :--- | :--- |
| **Renovação a cada 7 dias** | Certificados de Apple ID gratuito expiram em 7 dias. Basta abrir o SideStore com a VPN local ativa (sem precisar de PC) e tocar em **Refresh All** antes de vencer. |
| **Limite de 3 apps ativos** | Contas gratuitas permitem até 3 apps sideloaded ativos simultaneamente (incluindo o próprio SideStore — logo restam 2 slots) e até 10 App IDs a cada 7 dias. |
| **Sem Push Notifications remotas (APNs)** | Apple ID gratuito não suporta `aps-environment`, App Groups, Associated Domains ou Sign in with Apple. O Auditeca Mobile já funciona sem depender desses recursos (áudio em background, `SecureStore`, leitura e síntese funcionam normalmente). |
| **Multiplicador 10x em repos privados** | Se o repositório no GitHub for privado, cada minuto de runner `macos-15` consome 10 minutos da cota gratuita mensal do GitHub Actions. |

---

## 8. Build Android (`.apk`) Preservado

O fluxo de build Android via **EAS Build** (`eas.json`) continua intacto e independente deste workflow de iOS:

```powershell
npx eas-cli login
npx eas-cli build -p android --profile preview
```
