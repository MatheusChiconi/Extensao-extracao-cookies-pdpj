# AGENTS.md — Extrator de Cookies PDPJ

## Projeto

Extensão Chrome Manifest V3 que detecta acesso ao portal `https://portaldeservicos.pdpj.jus.br/consulta`, extrai cookies de SSO de `sso.cloud.pje.jus.br` via `chrome.cookies.getAll` e baixa `storage_state.json` (formato Playwright).

## Arquivos-fonte (apenas estes dois)

- `manifest.json` — permissões: `tabs`, `cookies`, `downloads`; `host_permissions` para ambos os domínios
- `background.js` — Service Worker com toda a lógica

Não há build, npm, package.json, ou testes automatizados. Carregar como "Load unpacked" no `chrome://extensions/`.

## Gatilho e Controle

- `chrome.tabs.onUpdated` escuta, dispara apenas quando `changeInfo.status === 'complete'` AND `tab.url.startsWith('https://portaldeservicos.pdpj.jus.br/consulta')`
- Flag `isProcessing` prevê disparos duplicados; resetada com `setTimeout(1500ms)` no `finally` de `checkAndExtractCookies()`

## Extração e Validação (ordem exata no código)

1. `chrome.cookies.getAll({ domain: 'sso.cloud.pje.jus.br' })`
2. Filtrar: descartar `AWSALB`, `AWSALBCORS`
3. Validar: `AUTH_SESSION_ID`, `KEYCLOAK_IDENTITY`, `KEYCLOAK_SESSION` — se qualquer um faltar, abortar silenciosamente com `console.warn`
4. Mapear cada cookie restante:

| campo | regra |
|---|---|
| `domain` | `"sso.cloud.pje.jus.br"` |
| `path` | `"/"` |
| `secure` | `true` |
| `httpOnly` | `true` se name contém `IDENTITY` ou `SESSION_ID`, senão `false` |
| `sameSite` | `"Lax"` se name contém `LEGACY`, senão `"None"` |

5. Montar `{ cookies: [...], origins: [] }` e converter para JSON com `JSON.stringify(obj, null, 2)`

## Download (Service Worker quirk)

`URL.createObjectURL` NÃO funciona em Service Worker. Usar `FileReader.readAsDataURL(blob)` para gerar Data URI e passar para `chrome.downloads.download({ url: dataUrl, filename: 'storage_state.json', saveAs: false })`.

## Logs exigidos (6 pontos, prefixo `[PDPJ Extractor]`)

1. `console.info` — listener registrado
2. `console.log` — URL detectada e o valor
3. `console.info` — início da consulta cookies.getAll
4. `console.log` — array bruto de cookies OU `console.warn` se vazio/ausente
5. `console.info` — mapeamento concluído
6. `console.info` — download disparado (ou `console.error` em falha)

## Depuração

- Abrir `chrome://extensions/` → card da extensão → link "Service Worker" → Console
- Se o SW entrar em idle, recarregar página do portal ou clicar "Atualizar" no card

## Outros

- `opencode.json` neste repo é apenas para LSP Python (pyright), irrelevante para a extensão
- `.gitignore` exclui `opencode.json`
- Repositório monolítico, sem monorepo, sem workspaces
