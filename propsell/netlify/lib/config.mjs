// Valores propostos (a confirmar com o docente, TAR-15). Aplicados no servidor.
// Cada um pode ser alterado por variável de ambiente no Netlify (por exemplo QUOTA_DIA=10 durante os testes, para poupar créditos de IA).
const env = (nome, def) => { const v = Number(process.env[nome]); return Number.isFinite(v) && v > 0 ? Math.floor(v) : def; };
export const TRIAL_DIAS = env('TRIAL_DIAS', 7);            // duração do trial
export const TRIAL_GERACOES = env('TRIAL_GERACOES', 5);        // gerações de anúncio incluídas no trial
export const TRIALS_POR_IP_DIA = env('TRIALS_POR_IP_DIA', 3);     // novos trials por IP em 24 h (contra abuso, AP-02)
export const QUOTA_DIA = env('QUOTA_DIA', 100);           // pedidos de IA por utilizador e por dia (SEG-04)
export const REGEN_MAX = env('REGEN_MAX', 10);            // regenerações por anúncio (SEG-04)
export const STG_MAX_TENT = env('STG_MAX_TENT', 20);         // tentativas de Virtual Staging por anúncio
export const SESSAO_DIAS = 30;
export const LOGIN_FALHAS_MAX = 5;      // falhas por email em 15 min
export const LOGIN_FALHAS_IP_MAX = 20;  // falhas por IP em 15 min
export const PASS_MIN = 8;
export const MAX_FOTOS = 20;
export const MAX_DECORADAS = 20;
export const MAX_AUDIO_B64 = 4_000_000; // conteúdo de áudio só é guardado até este tamanho (limite de 6 MB do Netlify)
