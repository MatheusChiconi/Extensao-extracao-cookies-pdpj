# Extrator de Cookies PDPJ — Playwright Storage State

Extensão **background-only** para Google Chrome (Manifest V3) que detecta automaticamente o acesso autenticado ao portal `https://portaldeservicos.pdpj.jus.br/consulta`, extrai os cookies de sessão do provedor de SSO (`sso.cloud.pje.jus.br`) via API nativa do navegador e faz o download do arquivo `storage_state.json` — formato compatível com a funcionalidade **storage state** do Playwright.

---

## Objetivo

Eliminar a necessidade de autenticação manual repetitiva em scripts de automação de testes (_end-to-end_) no ambiente PDPJ. Em vez de depender de interceptação de pacotes HTTP (`webRequest`) — frágil e sujeita a _race conditions_ — a extensão consulta o banco de cookies do navegador de forma determinística e gera o _storage state_ que pode ser reutilizado pelo Playwright para iniciar sessões já autenticadas.

---

## Arquitetura

A extensão é composta por dois arquivos: `manifest.json` (declara permissões `tabs`, `cookies`, `downloads` e `host_permissions` para os dois domínios) e `background.js` (Service Worker com toda a lógica).

O fluxo é linear: o Service Worker escuta navegação via `chrome.tabs.onUpdated`. Quando o usuário acessa `https://portaldeservicos.pdpj.jus.br/consulta`, a extensão consulta os cookies de `sso.cloud.pje.jus.br` via `chrome.cookies.getAll`, valida a presença dos tokens de sessão, aplica as regras de mapeamento e dispara o download automático do `storage_state.json`.

### Princípios

| Princípio | Descrição |
|---|---|
| **Zero UI** | Sem popup, sem ícone clicável. Tudo ocorre em background. |
| **Manifest V3** | Service Worker efêmero, sem permissão para `window` ou `document`. |
| **API Nativa** | `chrome.cookies.getAll` em vez de interceptação de rede. |
| **Determinístico** | Sem parsing de headers ou bodies HTTP. |
| **Logs Verbose** | Rastreabilidade completa via console do Service Worker. |

---

## Estrutura dos Arquivos

```
.
├── manifest.json        # Declaração de permissões e configuração V3
├── background.js        # Service Worker com toda a lógica de negócio
├── README.md            # Documentação do projeto
├── AGENTS.md            # Instruções para o agente opencode
└── opencode.json        # Configuração do opencode
```

---

## Como Funciona

### 1. Gatilho (Trigger)

O `chrome.tabs.onUpdated` escuta mudanças em todas as abas. Quando uma aba completa o carregamento (`status === 'complete'`) e a URL corresponde ao padrão `https://portaldeservicos.pdpj.jus.br/consulta*`, o processamento é iniciado.

### 2. Controle de Estado (Debounce)

Uma variável booleana `isProcessing` bloqueia execuções simultâneas. A flag é resetada automaticamente após **1.5 segundos** no bloco `finally`, garantindo que:

- Múltiplos eventos `onUpdated` para a mesma página não gerem downloads duplicados.
- O usuário possa atualizar a página minutos depois e a extensão esteja pronta para um novo ciclo.

### 3. Extração de Cookies

```js
const rawCookies = await chrome.cookies.getAll({ domain: 'sso.cloud.pje.jus.br' });
```

A API `chrome.cookies.getAll` retorna todos os cookies armazenados pelo navegador para o domínio `sso.cloud.pje.jus.br`. Esta abordagem:

- É **determinística** — o resultado reflete exatamente o que o navegador armazenou.
- É **imune a race conditions** — diferente de interceptar requests HTTP 302.
- Não depende de permissões de rede ou `webRequest`.

### 4. Filtro de Relevância

Cookies de infraestrutura são descartados:

| Cookie | Motivo |
|---|---|
| `AWSALB` | Balanceamento de carga AWS |
| `AWSALBCORS` | Balanceamento de carga AWS (CORS) |

### 5. Validação de Autenticação

A presença conjunta dos três tokens abaixo é obrigatória para prosseguir:

- `AUTH_SESSION_ID`
- `KEYCLOAK_IDENTITY`
- `KEYCLOAK_SESSION`

Se um ou mais estiverem ausentes, a operação é abortada silenciosamente com um aviso no console — indicando que o usuário não está autenticado.

### 6. Transformação (Mapeamento)

Cada cookie é convertido para o schema do Playwright aplicando **regras de negócio estritas** que ignoram as flags de segurança nativas do navegador:

| Campo | Regra |
|---|---|
| `domain` | `"sso.cloud.pje.jus.br"` (hardcoded) |
| `path` | `"/"` (hardcoded) |
| `secure` | `true` (hardcoded) |
| `httpOnly` | `true` se o nome contiver `IDENTITY` ou `SESSION_ID`; `false` caso contrário |
| `sameSite` | `"Lax"` se o nome contiver `LEGACY`; `"None"` caso contrário |

### 7. Download

O JSON final é convertido em **Data URI (Base64)** via `FileReader.readAsDataURL` e baixado com `chrome.downloads.download`:

```json
{
  "cookies": [
    {
      "name": "AUTH_SESSION_ID",
      "value": "abc123...",
      "domain": "sso.cloud.pje.jus.br",
      "path": "/",
      "secure": true,
      "httpOnly": true,
      "sameSite": "None"
    }
  ],
  "origins": []
}
```

Nome do arquivo: **`storage_state.json`**.

---

## Permissões (manifest.json)

| Permissão | Finalidade |
|---|---|
| `tabs` | Escutar eventos de navegação (`onUpdated`) e acessar `tab.url` |
| `cookies` | Consultar cookies armazenados via `chrome.cookies.getAll` |
| `downloads` | Disparar download automático do arquivo gerado |

### host_permissions

| Origem | Motivo |
|---|---|
| `https://portaldeservicos.pdpj.jus.br/consulta*` | Acesso ao portal (gatilho de URL) |
| `https://sso.cloud.pje.jus.br/*` | Domínio dos cookies de SSO a serem extraídos |

---

## Instalação e Ativação

1. Abra `chrome://extensions/` no Google Chrome.
2. Ative o **Modo do Desenvolvedor** (canto superior direito).
3. Clique em **"Carregar sem compactação"**.
4. Selecione a pasta raiz do projeto.
5. A extensão "Extrator de Cookies PDPJ" aparecerá na lista.

> ⚠️ A extensão não possui ícone visível na barra de ferramentas — ela age exclusivamente em background.

---

## Depuração (Logs do Service Worker)

Para visualizar os logs em tempo real:

1. Em `chrome://extensions/`, localize o card da extensão.
2. Clique no link **"Service Worker"** (abaixo do nome, ao lado de "Inspect views").
3. O DevTools será aberto com o console do Worker.
4. Navegue até `https://portaldeservicos.pdpj.jus.br/consulta` em qualquer aba.

### Etapas com Logs

| Etapa | Tipo | Mensagem |
|---|---|---|
| Inicialização | `console.info` | Service Worker iniciado. Registrando listener... |
| URL detectada | `console.log` | Mudança de URL detectada e correspondente ao padrão: {url} |
| Início extração | `console.info` | Iniciando consulta chrome.cookies.getAll... |
| Resultado bruto | `console.log` | Resultado bruto da extração: {array} |
| Cookies ausentes | `console.warn` | Nenhum cookie / Cookies vitais ausentes |
| Mapeamento OK | `console.info` | Mapeamento do JSON concluído com sucesso. |
| Download | `console.info` | Download iniciado com sucesso. ID: {id} |

> 💡 Se o Service Worker entrar em estado ocioso (idle), recarregue a página do portal ou clique em **"Atualizar"** no card da extensão em `chrome://extensions/` para reativá-lo.

---

## Uso com Playwright (Exemplo)

Após o download automático do `storage_state.json`, utilize-o no Playwright:

```js
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  use: {
    storageState: 'caminho/para/storage_state.json',
  },
});
```

Ou diretamente no teste:

```js
// test.spec.ts
test('acessar portal autenticado', async ({ browser }) => {
  const context = await browser.newContext({
    storageState: 'storage_state.json',
  });
  const page = await context.newPage();
  await page.goto('https://portaldeservicos.pdpj.jus.br/consulta');
  // Sessão já autenticada
});
```

---

## Decisões Técnicas

### Por que `chrome.cookies.getAll` em vez de `chrome.webRequest`?

O fluxo de autenticação do SSO envolve um redirect HTTP 302 que define os cookies. Interceptar este redirect com `webRequest` apresenta:

- **Race conditions:** O cookie pode não estar disponível no momento da interceptação.
- **Parsing frágil:** Headers `Set-Cookie` têm formatos complexos (path, domain, flags).
- **Manifest V3:** `webRequest` é bloqueante e perdeu suporte a algumas funcionalidades.

`chrome.cookies.getAll` resolve todos estes problemas: é uma consulta direta ao banco de cookies, sempre consistente e sem parsing.

### Por que FileReader + Data URI em vez de Blob URL?

Em Service Workers (Manifest V3), `URL.createObjectURL` não é suportado de forma confiável. `FileReader.readAsDataURL` gera uma Data URI inline que funciona consistentemente com `chrome.downloads.download`.

---

## Compatibilidade

| Navegador | Suporte |
|---|---|
| Google Chrome | ✅ Testado (Manifest V3) |
| Microsoft Edge | ✅ Compatível (Chromium) |
| Brave | ✅ Compatível (Chromium) |
| Opera | ✅ Compatível (Chromium) |
| Firefox | ❌ Não suportado (Manifest V2) |
