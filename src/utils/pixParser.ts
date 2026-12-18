import type { Category } from '../types';

export type PixBank =
  | 'Nubank'
  | 'Inter'
  | 'Bradesco'
  | 'Santander'
  | 'Banco do Brasil'
  | 'C6 Bank'
  | 'Outro';

export type PixOrigin = 'comprovante' | 'notificacao' | 'desconhecido';

export interface PixParseResult {
  ok: boolean;
  ignored: boolean;
  reason?: 'pix_recebido' | 'texto_vazio' | 'valor_nao_encontrado';
  message?: string;
  banco: PixBank;
  origem: PixOrigin;
  data: string; // YYYY-MM-DDTHH:mm
  estabelecimento: string;
  valor: number;
  categoria: Category;
  metodo: 'Pix';
  summary: string;
}

export interface ParsePixOptions {
  categoria?: string;
  origem?: PixOrigin;
  now?: Date;
}

const CATEGORY_LIST: Category[] = [
  'Geral',
  'Cartão',
  'Luz+Agua',
  'Internet',
  'Aluguel',
  'Combustível',
  'Alimentação',
  'Mercado',
  'Investimento',
  'Salário',
  'Extra',
  'Remédio',
  'Academia',
  'Netflix',
  'Amazon Prime',
  'Google Drive',
  'Transporte',
  'Lazer',
  'Assinaturas',
  'Outros',
];

const PT_MONTHS: Record<string, string> = {
  jan: '01',
  janeiro: '01',
  fev: '02',
  fevereiro: '02',
  mar: '03',
  marco: '03',
  abr: '04',
  abril: '04',
  mai: '05',
  maio: '05',
  jun: '06',
  junho: '06',
  jul: '07',
  julho: '07',
  ago: '08',
  agosto: '08',
  set: '09',
  setembro: '09',
  out: '10',
  outubro: '10',
  nov: '11',
  novembro: '11',
  dez: '12',
  dezembro: '12',
};

const TITLE_CONNECTORS = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);

export function normalizeText(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function detectIncomingPix(rawText: string): boolean {
  const norm = normalizeText(rawText);
  if (!norm.trim()) return false;

  // Explicit outgoing markers override ambiguous substrings
  const incomingPhrases = [
    'pix recebido',
    'recebeu um pix',
    'voce recebeu',
    'transferencia recebida',
    'credito pix',
    'credito de pix',
    'recebimento de pix',
    'recebimento pix',
    'te enviou um pix',
    'enviou um pix para voce',
    'pix de entrada',
    'voce recebeu uma transferencia',
    'novo pix na sua conta',
    'entrada via pix',
  ];

  return incomingPhrases.some((phrase) => norm.includes(phrase));
}

export function detectPixBank(rawText: string): PixBank {
  const norm = normalizeText(rawText);
  if (norm.includes('nubank') || norm.includes('nu pagamentos') || norm.includes('nu financeira')) {
    return 'Nubank';
  }
  if (norm.includes('banco inter') || /\binter\b/.test(norm)) {
    return 'Inter';
  }
  if (norm.includes('bradesco')) {
    return 'Bradesco';
  }
  if (norm.includes('santander')) {
    return 'Santander';
  }
  if (norm.includes('banco do brasil') || /\bbb\b/.test(norm)) {
    return 'Banco do Brasil';
  }
  if (norm.includes('c6 bank') || norm.includes('c6bank') || /\bc6\b/.test(norm)) {
    return 'C6 Bank';
  }
  return 'Outro';
}

export function detectPixOrigin(rawText: string): PixOrigin {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const norm = normalizeText(rawText);

  if (
    lines.length >= 4 ||
    norm.includes('comprovante') ||
    norm.includes('dados do recebedor') ||
    norm.includes('id da transacao') ||
    norm.includes('autenticacao') ||
    norm.includes('e2e') ||
    norm.includes('codigo da operacao')
  ) {
    return 'comprovante';
  }
  return lines.length > 0 ? 'notificacao' : 'desconhecido';
}

function parseBrazilianNumber(numStr: string): number {
  const cleaned = String(numStr || '').replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? Math.abs(parsed) : 0;
}

export function extractPixAmount(rawText: string): number {
  const text = String(rawText || '');
  if (!text.trim()) return 0;

  const amountCapture = '([0-9]{1,3}(?:\\.[0-9]{3})*,[0-9]{2}|[0-9]+,[0-9]{2}|[0-9]+\\.[0-9]{2})';

  const labeledPatterns = [
    new RegExp(
      `(?:valor(?:\\s+da\\s+transfer[eê]ncia|\\s+do\\s+pix|\\s+pago)?|total|pix\\s+de|transferiu|enviou(?:\\s+um\\s+pix)?\\s+de|no\\s+valor\\s+de)\\s*[:\\-]?\\s*(?:\\r?\\n\\s*)?(?:R\\$|BRL)?\\s*${amountCapture}`,
      'i'
    ),
  ];

  for (const regex of labeledPatterns) {
    const match = text.match(regex);
    if (match && match[1]) {
      const val = parseBrazilianNumber(match[1]);
      if (val > 0) return val;
    }
  }

  // Fallback: explicit currency prefix anywhere (avoids matching CPF, agency, account, or dates)
  const currencyRegex = new RegExp(`(?:R\\$|BRL)\\s*${amountCapture}`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = currencyRegex.exec(text)) !== null) {
    if (m[1]) {
      const val = parseBrazilianNumber(m[1]);
      if (val > 0) return val;
    }
  }

  return 0;
}

function isNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[\d\s.\-/*•·,:;()]+$/.test(trimmed)) return true;

  // Masked CPF/CNPJ or document numbers
  if (/[•*]{2,}/.test(trimmed)) return true;
  if (/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(trimmed)) return true;
  if (/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(trimmed)) return true;

  const norm = normalizeText(trimmed);
  const noisePrefixes = [
    'cpf',
    'cnpj',
    'instituicao',
    'banco',
    'agencia',
    'conta',
    'chave',
    'tipo de conta',
    'tipo de transferencia',
    'ispb',
    'identificador',
    'id da transacao',
    'codigo',
    'autenticacao',
    'data',
    'hora',
    'valor',
    'r$',
    'brl',
    'dados do pagador',
    'origem',
    'pagador',
    'quem pagou',
    'descricao',
    'mensagem',
    'observacao',
  ];

  if (noisePrefixes.some((p) => norm === p || norm.startsWith(`${p}:`) || norm.startsWith(`${p} `))) {
    return true;
  }

  const exactBanks = [
    'nu pagamentos',
    'nu pagamentos s.a.',
    'nubank',
    'banco inter',
    'banco inter s.a.',
    'inter',
    'banco bradesco',
    'bradesco',
    'banco santander',
    'santander',
    'banco do brasil',
    'c6 bank',
    'banco c6',
    'itau unibanco',
    'itau',
  ];
  if (exactBanks.some((b) => norm === b || norm.startsWith(`${b} s.a`))) {
    return true;
  }

  return false;
}

function cleanRecipientName(raw: string): string {
  let cleaned = String(raw || '')
    .replace(/^[\s:\-•*]+|[\s:\-•*,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.endsWith('.') && !/\b(?:s\.a|ltda|cia)\.?$/i.test(cleaned)) {
    cleaned = cleaned.replace(/\.+$/, '').trim();
  }

  if (!cleaned || isNoiseLine(cleaned)) return '';

  if (cleaned.length > 80) {
    cleaned = cleaned.slice(0, 80).trim();
  }

  // Convert ALL CAPS (e.g. "PADARIA CENTRAL LTDA") to readable Title Case
  const letters = cleaned.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letters.length > 0 && letters === letters.toUpperCase()) {
    cleaned = cleaned
      .toLowerCase()
      .split(' ')
      .map((word, idx) => {
        if (word === 's.a.' || word === 's.a') return 'S.A.';
        if (idx > 0 && TITLE_CONNECTORS.has(word)) return word;
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }

  return cleaned;
}

export function extractPixRecipient(rawText: string): string {
  const text = String(rawText || '');
  if (!text.trim()) return 'Transferência Pix';

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Multi-line receipt strategy
  const recipientHeaderRe =
    /^(?:dados\s+d[eo]\s+(?:recebedor|destinatario|favorecido|beneficiario)|dados\s+de\s+quem\s+recebeu|quem\s+recebeu|destinatario|favorecido|recebedor|beneficiario|destino|para)\b\s*[:\-]?\s*(.*)$/i;

  for (let i = 0; i < lines.length; i++) {
    const normLine = normalizeText(lines[i]);
    const headerMatch = normLine.match(recipientHeaderRe);
    if (!headerMatch) continue;

    // Preserve original casing from lines[i] if there is inline text after ':'
    const colonIdx = lines[i].indexOf(':');
    if (colonIdx !== -1) {
      const inlinePart = lines[i].slice(colonIdx + 1).trim();
      const inlineClean = cleanRecipientName(inlinePart);
      if (inlineClean && normalizeText(inlineClean) !== 'nome') {
        return inlineClean;
      }
    }

    // Look ahead up to 5 lines for Nome or first non-noise line
    for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
      const candidateLine = lines[j];
      const normCand = normalizeText(candidateLine);

      // Stop if we entered another section (e.g. "Dados do pagador")
      if (normCand.startsWith('dados do pagador') || normCand.startsWith('quem pagou')) {
        break;
      }

      if (/^nome(?:\s+completo)?\b/i.test(normCand)) {
        const subColon = candidateLine.indexOf(':');
        if (subColon !== -1) {
          const inlineName = cleanRecipientName(candidateLine.slice(subColon + 1));
          if (inlineName) return inlineName;
        }
        if (j + 1 < lines.length) {
          const nextName = cleanRecipientName(lines[j + 1]);
          if (nextName) return nextName;
        }
        continue;
      }

      const cleaned = cleanRecipientName(candidateLine);
      if (cleaned) return cleaned;
    }
  }

  // Fallback for "Nome: <Fulano>" when receipt has no section header before it
  for (let i = 0; i < lines.length; i++) {
    const normCand = normalizeText(lines[i]);
    if (/^nome(?:\s+completo)?\s*[:\-]/i.test(normCand)) {
      const colonIdx = lines[i].indexOf(':');
      if (colonIdx !== -1) {
        const candidate = cleanRecipientName(lines[i].slice(colonIdx + 1));
        if (candidate) return candidate;
      }
    }
  }

  // 2. Single-line notification / SMS / Email strategy
  const singleLinePatterns = [
    /(?:transferiu|enviou(?:\s+um\s+pix)?|pix\s+enviado(?:\s+no\s+valor\s+de)?|pagamento\s+pix|transfer[eê]ncia\s+pix)[^\n]*?\bpara\s+([^\n;]+)/i,
    /\bpara\s+([A-Za-zÀ-ÿ0-9][^\n;]{1,90})/i,
  ];

  for (const re of singleLinePatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      let segment = m[1]
        .replace(/\b(?:no\s+valor\s+de|valor\s+de|de\s+R\$|em\s+\d{1,2}\/\d{1,2}|dia\s+\d{1,2}|[àa]s\s+\d{1,2}:\d{2}|via\s+pix|pelo\s+app|com\s+sucesso|cpf\b|cnpj\b|chave\b).*$/i, '')
        .replace(/(?<!\bS\.A)(?<!\bLtda)\.\s+[A-ZÀ-Ÿ].*$/, '')
        .trim();
      segment = segment.replace(/,\s*(?:cpf|cnpj|chave|no\s+valor|em\s+\d|r\$).*$/i, '').trim();
      const cleaned = cleanRecipientName(segment);
      if (cleaned) return cleaned;
    }
  }

  return 'Transferência Pix';
}

function formatLocalDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function extractPixDate(rawText: string, fallbackNow?: Date): string {
  const text = String(rawText || '');
  const now = fallbackNow || new Date();

  // 1. ISO format YYYY-MM-DD[T ]HH:mm
  const isoMatch = text.match(/(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const hh = isoMatch[4] || String(now.getHours()).padStart(2, '0');
    const mm = isoMatch[5] || String(now.getMinutes()).padStart(2, '0');
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T${hh}:${mm}`;
  }

  // 2. Brazilian DD/MM/YYYY with optional time
  const brMatch = text.match(
    /(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s*(?:[àa]s|-|,|\s)\s*(\d{1,2}):(\d{2})(?::\d{2})?)?/i
  );
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    const year = brMatch[3].length === 2 ? `20${brMatch[3]}` : brMatch[3];
    const hh = brMatch[4] ? brMatch[4].padStart(2, '0') : String(now.getHours()).padStart(2, '0');
    const mm = brMatch[5] ? brMatch[5].padStart(2, '0') : String(now.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hh}:${mm}`;
  }

  // 3. Portuguese written months: "18 DEZ 2026 - 11:45" or "18 de dezembro de 2026 às 11:45"
  const norm = normalizeText(text);
  const ptMonthMatch = norm.match(
    /(\d{1,2})\s+(?:de\s+)?(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s+(?:de\s+)?(\d{4})(?:\s*(?:-|as|,|\s)\s*(\d{1,2}):(\d{2})(?::\d{2})?)?/i
  );
  if (ptMonthMatch) {
    const day = ptMonthMatch[1].padStart(2, '0');
    const month = PT_MONTHS[ptMonthMatch[2].toLowerCase()] || '01';
    const year = ptMonthMatch[3];
    const hh = ptMonthMatch[4] ? ptMonthMatch[4].padStart(2, '0') : String(now.getHours()).padStart(2, '0');
    const mm = ptMonthMatch[5] ? ptMonthMatch[5].padStart(2, '0') : String(now.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hh}:${mm}`;
  }

  return formatLocalDateTime(now);
}

export function resolvePixCategory(merchant: string, rawCategory?: string): Category {
  const catInput = String(rawCategory || '').trim();
  const exact = CATEGORY_LIST.find((c) => c.toLowerCase() === catInput.toLowerCase());
  if (exact) return exact;

  const combined = normalizeText(`${catInput} ${merchant}`);

  if (
    combined.includes('luz') ||
    combined.includes('agua') ||
    combined.includes('energia') ||
    combined.includes('enel') ||
    combined.includes('sabesp') ||
    combined.includes('copasa') ||
    combined.includes('cemig')
  ) {
    return 'Luz+Agua';
  }
  if (
    combined.includes('internet') ||
    combined.includes('wifi') ||
    combined.includes('fibra') ||
    combined.includes('vivo') ||
    combined.includes('claro') ||
    combined.includes('tim')
  ) {
    return 'Internet';
  }
  if (
    combined.includes('aluguel') ||
    combined.includes('condominio') ||
    combined.includes('imovel') ||
    combined.includes('moradia')
  ) {
    return 'Aluguel';
  }
  if (
    combined.includes('combustivel') ||
    combined.includes('gasolina') ||
    combined.includes('etanol') ||
    combined.includes('posto') ||
    combined.includes('shell') ||
    combined.includes('ipiranga') ||
    combined.includes('petrobras')
  ) {
    return 'Combustível';
  }
  if (
    combined.includes('remedio') ||
    combined.includes('farmacia') ||
    combined.includes('drogaria') ||
    combined.includes('drogasil') ||
    combined.includes('droga raia') ||
    combined.includes('raia') ||
    combined.includes('pague menos') ||
    combined.includes('dentista') ||
    combined.includes('clinica') ||
    combined.includes('consulta') ||
    combined.includes('saude')
  ) {
    return 'Remédio';
  }
  if (
    combined.includes('academia') ||
    combined.includes('fitness') ||
    combined.includes('smart fit') ||
    combined.includes('bluefit') ||
    combined.includes('gym')
  ) {
    return 'Academia';
  }
  if (combined.includes('netflix')) return 'Netflix';
  if (combined.includes('amazon prime') || combined.includes('prime video')) return 'Amazon Prime';
  if (combined.includes('google drive') || combined.includes('icloud') || combined.includes('nuvem')) {
    return 'Google Drive';
  }
  if (
    combined.includes('invest') ||
    combined.includes('tesouro') ||
    combined.includes('cdb') ||
    combined.includes('corretora') ||
    combined.includes('xp ') ||
    combined.includes('btg')
  ) {
    return 'Investimento';
  }
  if (combined.includes('salario') || combined.includes('provento')) return 'Salário';
  if (
    normalizeText(catInput).includes('extra') ||
    combined.includes('freela') ||
    combined.includes('bico') ||
    combined.includes('renda extra')
  ) {
    return 'Extra';
  }
  if (combined.includes('fatura') || combined.includes('cartao')) return 'Cartão';

  if (
    combined.includes('aliment') ||
    combined.includes('restaurante') ||
    combined.includes('padaria') ||
    combined.includes('cafe') ||
    combined.includes('refeicao') ||
    combined.includes('ifood') ||
    combined.includes('mcdonald') ||
    combined.includes('burger') ||
    combined.includes('marmita') ||
    combined.includes('lanche') ||
    combined.includes('pizzaria') ||
    combined.includes('lanchonete') ||
    combined.includes('acai')
  ) {
    return 'Alimentação';
  }
  if (
    combined.includes('mercad') ||
    combined.includes('supermercado') ||
    combined.includes('pao de acucar') ||
    combined.includes('carrefour') ||
    combined.includes('hortifruti') ||
    combined.includes('acougue') ||
    combined.includes('feira') ||
    combined.includes('assai') ||
    combined.includes('atacadao')
  ) {
    return 'Mercado';
  }
  if (
    combined.includes('transport') ||
    combined.includes('uber') ||
    combined.includes('99app') ||
    combined.includes('99 pop') ||
    combined.includes('taxi') ||
    combined.includes('metro') ||
    combined.includes('onibus') ||
    combined.includes('sem parar') ||
    combined.includes('veloe') ||
    combined.includes('estacionamento')
  ) {
    return 'Transporte';
  }
  if (
    combined.includes('lazer') ||
    combined.includes('cinema') ||
    combined.includes('show') ||
    combined.includes('teatro') ||
    combined.includes('viagem') ||
    combined.includes('bar ') ||
    combined.includes('barbeiro') ||
    combined.includes('salao')
  ) {
    return 'Lazer';
  }
  if (
    combined.includes('assinat') ||
    combined.includes('spotify') ||
    combined.includes('youtube') ||
    combined.includes('hbo') ||
    combined.includes('disney') ||
    combined.includes('boleto')
  ) {
    return 'Assinaturas';
  }

  return 'Geral';
}

export function formatBrlCurrency(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
}

export function formatPixSummary(valor: number, estabelecimento: string, categoria: string): string {
  return `Pix de ${formatBrlCurrency(valor)} para ${estabelecimento} (${categoria})`;
}

export function parsePixText(rawText: string, options: ParsePixOptions = {}): PixParseResult {
  const text = String(rawText || '').trim();
  const banco = detectPixBank(text);
  const origem: PixOrigin = options.origem || detectPixOrigin(text);
  const data = extractPixDate(text, options.now);

  if (!text) {
    return {
      ok: false,
      ignored: false,
      reason: 'texto_vazio',
      message: 'Nenhum texto de comprovante ou notificação foi informado.',
      banco,
      origem,
      data,
      estabelecimento: '',
      valor: 0,
      categoria: 'Geral',
      metodo: 'Pix',
      summary: 'Nenhum texto de Pix recebido para processar.',
    };
  }

  if (detectIncomingPix(text)) {
    return {
      ok: true,
      ignored: true,
      reason: 'pix_recebido',
      message: 'Pix recebido ignorado automaticamente.',
      banco,
      origem,
      data,
      estabelecimento: '',
      valor: 0,
      categoria: 'Geral',
      metodo: 'Pix',
      summary: 'Pix recebido ignorado automaticamente.',
    };
  }

  const valor = extractPixAmount(text);
  if (valor <= 0) {
    return {
      ok: false,
      ignored: false,
      reason: 'valor_nao_encontrado',
      message: 'Não foi possível identificar um valor monetário (R$) no texto.',
      banco,
      origem,
      data,
      estabelecimento: '',
      valor: 0,
      categoria: 'Geral',
      metodo: 'Pix',
      summary: 'Não foi possível identificar o valor do Pix.',
    };
  }

  const estabelecimento = extractPixRecipient(text);
  const categoria = resolvePixCategory(estabelecimento, options.categoria);
  const summary = formatPixSummary(valor, estabelecimento, categoria);

  return {
    ok: true,
    ignored: false,
    banco,
    origem,
    data,
    estabelecimento,
    valor,
    categoria,
    metodo: 'Pix',
    summary,
  };
}
