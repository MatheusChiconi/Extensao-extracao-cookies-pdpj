/**
 * background.js
 * Service Worker da extensão Extrator de Cookies PDPJ.
 * Detecta navegação no portal, extrai cookies de SSO e faz download do storage_state.json.
 */

console.info('[PDPJ Extractor] Service Worker iniciado. Registrando listener chrome.tabs.onUpdated...');

// ------------------------------------------------------------------
// Configurações e Constantes
// ------------------------------------------------------------------
const TARGET_URL_PATTERN = 'https://portaldeservicos.pdpj.jus.br/consulta';
const SSO_DOMAIN = 'sso.cloud.pje.jus.br';
const REQUIRED_COOKIES = ['AUTH_SESSION_ID', 'KEYCLOAK_IDENTITY', 'KEYCLOAK_SESSION'];
const IGNORED_COOKIES = ['AWSALB', 'AWSALBCORS'];
const OUTPUT_FILENAME = 'storage_state.json';

// ------------------------------------------------------------------
// Controle de Estado (Debounce/Bloqueio)
// ------------------------------------------------------------------
let isProcessing = false;

/**
 * Reseta a flag de processamento após um breve delay.
 * Garante que o Service Worker possa disparar novamente em navegações futuras,
 * mesmo que ocorram minutos depois.
 */
function resetProcessingFlag() {
  setTimeout(() => {
    isProcessing = false;
    console.log('[PDPJ Extractor] Flag de processamento resetada. Pronto para nova extração.');
  }, 1500);
}

// ------------------------------------------------------------------
// Listener Principal de Navegação
// ------------------------------------------------------------------
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Disparar apenas quando o carregamento da página estiver completo
  // e a URL corresponder ao padrão do portal.
  if (changeInfo.status === 'complete' && tab.url && tab.url.startsWith(TARGET_URL_PATTERN)) {
    console.log(`[PDPJ Extractor] Mudança de URL detectada e correspondente ao padrão: ${tab.url}`);
    checkAndExtractCookies();
  }
});

// ------------------------------------------------------------------
// Lógica Principal de Extração, Validação e Download
// ------------------------------------------------------------------
async function checkAndExtractCookies() {
  if (isProcessing) {
    console.warn('[PDPJ Extractor] Processamento já em andamento. Ignorando evento duplicado (debounce ativo).');
    return;
  }

  isProcessing = true;
  console.info('[PDPJ Extractor] Iniciando consulta chrome.cookies.getAll para o domínio SSO...');

  try {
    // 1. Extração determinística via API nativa
    const rawCookies = await chrome.cookies.getAll({ domain: SSO_DOMAIN });
    console.log('[PDPJ Extractor] Resultado bruto da extração:', rawCookies);

    if (!rawCookies || rawCookies.length === 0) {
      console.warn('[PDPJ Extractor] Nenhum cookie retornado pela API. Abortando operação.');
      return;
    }

    // 2. Filtrar lixo de infraestrutura
    const relevantCookies = rawCookies.filter(cookie => !IGNORED_COOKIES.includes(cookie.name));
    console.log(`[PDPJ Extractor] Após filtro de infraestrutura: ${relevantCookies.length} cookie(s) relevante(s).`);

    // 3. Validação de Login (presença de cookies vitais)
    const missingRequired = REQUIRED_COOKIES.filter(reqName =>
      !relevantCookies.some(c => c.name === reqName)
    );

    if (missingRequired.length > 0) {
      console.warn(`[PDPJ Extractor] Cookies vitais ausentes: ${missingRequired.join(', ')}. Usuário provavelmente não está autenticado. Abortando silenciosamente.`);
      return;
    }

    const foundRequired = REQUIRED_COOKIES.filter(reqName =>
      relevantCookies.some(c => c.name === reqName)
    );
    console.info(`[PDPJ Extractor] Cookies obrigatórios confirmados: ${foundRequired.join(', ')}. Prosseguindo com o mapeamento.`);

    // 4. Transformação/Mapeamento Estrito para Schema Playwright
    const mappedCookies = relevantCookies.map(cookie => {
      const name = cookie.name;

      // Regra de negócio: httpOnly
      const httpOnly = name.includes('IDENTITY') || name.includes('SESSION_ID');

      // Regra de negócio: sameSite
      const sameSite = name.includes('LEGACY') ? 'Lax' : 'None';

      return {
        name: name,
        value: cookie.value,
        domain: SSO_DOMAIN,
        path: '/',
        secure: true,
        httpOnly: httpOnly,
        sameSite: sameSite
      };
    });

    const storageState = {
      cookies: mappedCookies,
      origins: []
    };

    console.info('[PDPJ Extractor] Mapeamento do JSON concluído com sucesso.');
    console.log('[PDPJ Extractor] Objeto final gerado:', storageState);

    // 5. Ação Final: Download do arquivo storage_state.json
    await triggerDownload(storageState);

  } catch (error) {
    console.error('[PDPJ Extractor] Erro inesperado durante o processamento:', error);
  } finally {
    // Garante o reset da flag mesmo em caso de exceção ou return prematuro
    resetProcessingFlag();
  }
}

// ------------------------------------------------------------------
// Função de Download
// ------------------------------------------------------------------
function triggerDownload(storageState) {
  return new Promise((resolve) => {
    const jsonString = JSON.stringify(storageState, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });

    const reader = new FileReader();
    reader.onloadend = function () {
      const dataUrl = reader.result;

      console.info('[PDPJ Extractor] Disparando evento de download via chrome.downloads.download...');
      chrome.downloads.download({
        url: dataUrl,
        filename: OUTPUT_FILENAME,
        saveAs: false
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          console.error('[PDPJ Extractor] Falha ao iniciar download:', chrome.runtime.lastError.message);
        } else {
          console.info(`[PDPJ Extractor] Download iniciado com sucesso. ID: ${downloadId} | Arquivo: ${OUTPUT_FILENAME}`);
        }
        resolve();
      });
    };

    reader.onerror = function (err) {
      console.error('[PDPJ Extractor] Erro ao ler Blob para Data URL:', err);
      resolve();
    };

    reader.readAsDataURL(blob);
  });
}
