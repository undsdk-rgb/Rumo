import type { Category, PaymentMethod, Transaction } from '../types';
import { normalizeText, resolvePixCategory } from './pixParser';

export interface ParsedStatementItem {
  tempId: string;
  fitId?: string;
  data: string; // YYYY-MM-DDTHH:mm
  estabelecimento: string;
  rawDescription: string;
  valor: number; // positive float
  categoria: Category;
  metodo: PaymentMethod;
  isPix: boolean;
  isDuplicate: boolean;
  selected: boolean;
}

export interface StatementParseResult {
  format: 'ofx' | 'csv' | 'unknown';
  bankHint: string;
  totalOutgoing: number;
  totalPixOutgoing: number;
  ignoredIncomingCount: number;
  items: ParsedStatementItem[];
  error?: string;
}

const TITLE_CONNECTORS = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);

const BANK_SEGMENT_RE =
  /^(?:nu\s*pagamentos|nubank|banco\s*inter|inter|bradesco|banco\s*bradesco|santander|banco\s*santander|itau|itau\s*unibanco|banco\s*do\s*brasil|c6\s*bank|banco\s*c6|caixa\s*economica|pagseguro|mercado\s*pago|picpay|stone|btg|xp\s*investimentos)(?:\s+s\.?a\.?)?$/i;

const BOILERPLATE_PREFIXES = [
  'transferencia enviada pelo pix',
  'transferencia pix enviada',
  'transferencia enviada pix',
  'pix enviado para',
  'pix enviado',
  'pix transf',
  'pagamento pix',
  'pagto pix',
  'transferencia pix',
  'pix qr code',
  'pix qrcode',
  'envio pix',
  'compra no debito',
  'compra debito',
  'pagamento de boleto',
  'pagamento efetuado',
  'pagto boleto',
];

export async function readStatementFileText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1252').decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function toReadableTitleCase(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';

  const letters = trimmed.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letters.length > 0 && letters === letters.toUpperCase()) {
    return trimmed
      .toLowerCase()
      .split(' ')
      .map((word, idx) => {
        if (word === 's.a.' || word === 's.a') return 'S.A.';
        if (idx > 0 && TITLE_CONNECTORS.has(word)) return word;
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }
  return trimmed;
}

function isMaskedDocumentOrBank(segment: string): boolean {
  const trimmed = segment.trim();
  if (!trimmed) return true;
  if (/[•*]{2,}/.test(trimmed)) return true;
  if (/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(trimmed)) return true;
  if (/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(trimmed)) return true;
  if (/^\d{4,}$/.test(trimmed)) return true;
  const norm = normalizeText(trimmed);
  if (BANK_SEGMENT_RE.test(norm)) return true;
  if (norm.startsWith('agencia ') || norm.startsWith('conta ') || norm.startsWith('ispb')) {
    return true;
  }
  return false;
}

export function cleanStatementDescription(raw: string): {
  estabelecimento: string;
  isPix: boolean;
  metodo: PaymentMethod;
} {
  const original = String(raw || '').replace(/\s+/g, ' ').trim();
  const norm = normalizeText(original);

  const isPix =
    /\bpix\b/.test(norm) ||
    norm.includes('transferencia enviada pelo pix') ||
    norm.includes('pix enviado') ||
    norm.includes('pagto pix') ||
    norm.includes('envio pix') ||
    norm.includes('pix qr') ||
    norm.includes('pix copia');

  let metodo: PaymentMethod = 'Cartão de Débito';
  if (isPix) {
    metodo = 'Pix';
  } else if (norm.includes('fatura') || norm.includes('credito')) {
    metodo = 'Cartão de Crédito';
  } else if (norm.includes('saque')) {
    metodo = 'Dinheiro';
  } else if (norm.includes('debito') || norm.includes('compra')) {
    metodo = 'Cartão de Débito';
  }

  if (!original) {
    return {
      estabelecimento: isPix ? 'Transferência Pix' : 'Saída do extrato',
      isPix,
      metodo,
    };
  }

  let candidate = '';

  // Strategy 1: Dash-separated bank descriptions (e.g. Nubank "Transferência enviada pelo Pix - PADARIA - ••• - NU PAGAMENTOS")
  const parts = original
    .split(/\s+[-–]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    for (const part of parts) {
      const partNorm = normalizeText(part);
      const isBoilerplate = BOILERPLATE_PREFIXES.some(
        (prefix) => partNorm === prefix || partNorm.startsWith(`${prefix} `)
      );
      if (isBoilerplate || isMaskedDocumentOrBank(part)) continue;
      candidate = part;
      break;
    }
  }

  // Strategy 2: Strip known leading prefixes from single-block descriptions
  if (!candidate) {
    let stripped = original;
    const prefixPatterns = [
      /^transfer[eê]ncia\s+enviada\s+pelo\s+pix\s*[:\-–]?\s*/i,
      /^transfer[eê]ncia\s+pix\s+(?:enviada\s*)?[:\-–]?\s*/i,
      /^pix\s+enviado\s+(?:para\s*)?[:\-–]?\s*/i,
      /^pix\s+transf(?:er[eê]ncia)?\s*[:\-–]?\s*/i,
      /^pag(?:amen)?to\s+pix\s*[:\-–]?\s*/i,
      /^pix\s+qr\s*code\s*[:\-–]?\s*/i,
      /^envio\s+pix\s*[:\-–]?\s*/i,
      /^compra\s+(?:no\s+)?d[eé]bito\s*[:\-–]?\s*/i,
      /^pag(?:amen)?to\s+(?:de\s+)?boleto\s*[:\-–]?\s*/i,
    ];
    for (const re of prefixPatterns) {
      stripped = stripped.replace(re, '');
    }
    stripped = stripped
      .replace(/\s*[-–]?\s*(?:cpf|cnpj)?\s*[•*]{2,}[^\s]*.*$/i, '')
      .replace(/^[\s:\-–•*]+|[\s:\-–•*]+$/g, '')
      .trim();

    if (stripped && !isMaskedDocumentOrBank(stripped)) {
      candidate = stripped;
    }
  }

  const finalName = toReadableTitleCase(candidate).slice(0, 80).trim();
  return {
    estabelecimento: finalName || (isPix ? 'Transferência Pix' : 'Saída do extrato'),
    isPix,
    metodo,
  };
}

export function parseOfxDate(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length >= 8) {
    const year = digits.slice(0, 4);
    const month = digits.slice(4, 6);
    const day = digits.slice(6, 8);
    const hh = digits.length >= 12 ? digits.slice(8, 10) : '12';
    const mm = digits.length >= 12 ? digits.slice(10, 12) : '00';
    return `${year}-${month}-${day}T${hh}:${mm}`;
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T12:00`;
}

function extractOfxTag(block: string, tagName: string): string {
  const xmlRegex = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i');
  const xmlMatch = block.match(xmlRegex);
  if (xmlMatch && xmlMatch[1]) {
    return xmlMatch[1].trim();
  }
  const sgmlRegex = new RegExp(`<${tagName}>([^<\\r\\n]+)`, 'i');
  const sgmlMatch = block.match(sgmlRegex);
  return sgmlMatch && sgmlMatch[1] ? sgmlMatch[1].trim() : '';
}

function parseSignedStatementNumber(raw: string): number | null {
  let str = String(raw || '').trim();
  if (!str) return null;

  let isNegative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    isNegative = true;
    str = str.slice(1, -1);
  }
  if (str.includes('-')) {
    isNegative = true;
  }

  str = str.replace(/[^0-9.,]/g, '');
  if (!str) return null;

  // Handle Brazilian 1.234,56 vs US 1,234.56 vs plain -45.90
  if (str.includes(',') && str.includes('.')) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }

  const num = Number.parseFloat(str);
  if (!Number.isFinite(num) || num === 0) return null;
  return isNegative ? -Math.abs(num) : num;
}

export function parseOfxStatement(text: string): StatementParseResult {
  const orgRaw = extractOfxTag(text, 'ORG');
  const bankHint = orgRaw ? toReadableTitleCase(orgRaw) : 'Extrato OFX';

  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const items: ParsedStatementItem[] = [];
  let ignoredIncomingCount = 0;

  blocks.forEach((rawBlock, idx) => {
    const endIdx = rawBlock.search(/<\/STMTTRN>/i);
    const block = endIdx !== -1 ? rawBlock.slice(0, endIdx) : rawBlock;

    const amtRaw = extractOfxTag(block, 'TRNAMT');
    const signedAmt = parseSignedStatementNumber(amtRaw);
    if (signedAmt === null) return;

    if (signedAmt > 0) {
      ignoredIncomingCount++;
      return;
    }

    const valor = Math.abs(signedAmt);
    const dtRaw = extractOfxTag(block, 'DTPOSTED');
    const data = parseOfxDate(dtRaw);
    const fitId = extractOfxTag(block, 'FITID') || undefined;
    const name = extractOfxTag(block, 'NAME');
    const memo = extractOfxTag(block, 'MEMO');

    let rawDescription = '';
    if (name && memo) {
      rawDescription = normalizeText(memo).includes(normalizeText(name))
        ? memo
        : `${name} - ${memo}`;
    } else {
      rawDescription = memo || name || '';
    }

    const { estabelecimento, isPix, metodo } = cleanStatementDescription(rawDescription);
    const categoria = resolvePixCategory(estabelecimento);

    items.push({
      tempId: `ofx-${idx}-${fitId || idx}`,
      fitId,
      data,
      estabelecimento,
      rawDescription,
      valor,
      categoria,
      metodo,
      isPix,
      isDuplicate: false,
      selected: true,
    });
  });

  return {
    format: 'ofx',
    bankHint,
    totalOutgoing: items.length,
    totalPixOutgoing: items.filter((i) => i.isPix).length,
    ignoredIncomingCount,
    items,
  };
}

export function parseCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseCsvDate(raw: string): string | null {
  const str = String(raw || '').trim();
  if (!str) return null;

  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{2}):(\d{2}))?/);
  if (iso) {
    return `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4] || '12'}:${iso[5] || '00'}`;
  }

  const br = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (br) {
    const day = br[1].padStart(2, '0');
    const month = br[2].padStart(2, '0');
    const year = br[3].length === 2 ? `20${br[3]}` : br[3];
    const hh = br[4] ? br[4].padStart(2, '0') : '12';
    const mm = br[5] ? br[5].padStart(2, '0') : '00';
    return `${year}-${month}-${day}T${hh}:${mm}`;
  }

  return null;
}

export function parseCsvStatement(text: string): StatementParseResult {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return {
      format: 'csv',
      bankHint: 'CSV',
      totalOutgoing: 0,
      totalPixOutgoing: 0,
      ignoredIncomingCount: 0,
      items: [],
      error: 'O arquivo CSV não possui linhas suficientes.',
    };
  }

  // Find header row (skipping preamble metadata lines common in Inter/Bradesco/BB CSVs)
  let headerIdx = -1;
  let delimiter = ',';
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const line = lines[i];
    const semiCount = (line.match(/;/g) || []).length;
    const commaCount = (line.match(/,/g) || []).length;
    const candidateDelim = semiCount >= commaCount && semiCount > 0 ? ';' : ',';
    const cols = parseCsvLine(line, candidateDelim).map((c) => normalizeText(c));
    const hasDateCol = cols.some((c) => c === 'data' || c.startsWith('data ') || c === 'dt');
    const hasValueOrDesc = cols.some(
      (c) =>
        c.includes('valor') ||
        c.includes('debito') ||
        c.includes('descricao') ||
        c.includes('historico') ||
        c.includes('lancamento')
    );
    if (hasDateCol && hasValueOrDesc) {
      headerIdx = i;
      delimiter = candidateDelim;
      break;
    }
  }

  if (headerIdx === -1) {
    return {
      format: 'csv',
      bankHint: 'CSV',
      totalOutgoing: 0,
      totalPixOutgoing: 0,
      ignoredIncomingCount: 0,
      items: [],
      error: 'Não foi possível identificar o cabeçalho (Data, Descrição, Valor) no CSV.',
    };
  }

  const headers = parseCsvLine(lines[headerIdx], delimiter).map((h) => normalizeText(h));
  const dateIdx = headers.findIndex((h) => h === 'data' || h.startsWith('data ') || h === 'dt');
  const histIdx = headers.findIndex((h, idx) => idx !== dateIdx && h.includes('historico'));
  let descOnlyIdx = headers.findIndex(
    (h, idx) =>
      idx !== dateIdx &&
      (h.includes('descricao') ||
        h.includes('estabelecimento') ||
        h.includes('detalhes') ||
        h.includes('titulo'))
  );
  if (descOnlyIdx === -1) {
    descOnlyIdx = headers.findIndex(
      (h, idx) => idx !== dateIdx && h.includes('lancamento')
    );
  }
  const amountIdx = headers.findIndex(
    (h) => h === 'valor' || h.startsWith('valor ') || h === 'amount' || h === 'quantia'
  );
  const debitIdx = headers.findIndex((h) => h.includes('debito') || h === 'saida');
  const creditIdx = headers.findIndex((h) => h.includes('credito') || h === 'entrada');
  const idIdx = headers.findIndex((h) => h === 'identificador' || h === 'id' || h === 'fitid');

  const bankHint = headers.includes('identificador')
    ? 'Nubank CSV'
    : histIdx !== -1 && descOnlyIdx !== -1
      ? 'Inter CSV'
      : 'Extrato CSV';

  const items: ParsedStatementItem[] = [];
  let ignoredIncomingCount = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i], delimiter);
    if (cols.length < 2) continue;

    const rawDate = dateIdx >= 0 ? cols[dateIdx] : '';
    const parsedDate = parseCsvDate(rawDate);
    if (!parsedDate) continue;

    let valor = 0;
    if (debitIdx !== -1) {
      const debitAmt = parseSignedStatementNumber(cols[debitIdx] || '');
      if (debitAmt !== null && debitAmt !== 0) {
        valor = Math.abs(debitAmt);
      } else {
        const creditAmt = creditIdx !== -1 ? parseSignedStatementNumber(cols[creditIdx] || '') : null;
        if (creditAmt !== null && creditAmt !== 0) {
          ignoredIncomingCount++;
        }
        continue;
      }
    } else if (amountIdx !== -1) {
      const signed = parseSignedStatementNumber(cols[amountIdx] || '');
      if (signed === null) continue;
      if (signed > 0) {
        ignoredIncomingCount++;
        continue;
      }
      valor = Math.abs(signed);
    } else {
      continue;
    }

    const hist = histIdx !== -1 ? cols[histIdx] || '' : '';
    const desc = descOnlyIdx !== -1 ? cols[descOnlyIdx] || '' : '';
    const rawDescription =
      hist && desc && !normalizeText(desc).includes(normalizeText(hist))
        ? `${hist} - ${desc}`
        : desc || hist;

    const fitId = idIdx !== -1 && cols[idIdx] ? cols[idIdx] : undefined;
    const { estabelecimento, isPix, metodo } = cleanStatementDescription(rawDescription);
    const categoria = resolvePixCategory(estabelecimento);

    items.push({
      tempId: `csv-${i}-${fitId || i}`,
      fitId,
      data: parsedDate,
      estabelecimento,
      rawDescription,
      valor,
      categoria,
      metodo,
      isPix,
      isDuplicate: false,
      selected: true,
    });
  }

  return {
    format: 'csv',
    bankHint,
    totalOutgoing: items.length,
    totalPixOutgoing: items.filter((i) => i.isPix).length,
    ignoredIncomingCount,
    items,
  };
}

export function parseStatementText(text: string, fileName?: string): StatementParseResult {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return {
      format: 'unknown',
      bankHint: 'Desconhecido',
      totalOutgoing: 0,
      totalPixOutgoing: 0,
      ignoredIncomingCount: 0,
      items: [],
      error: 'O arquivo selecionado está vazio.',
    };
  }

  const lowerName = String(fileName || '').toLowerCase();
  if (lowerName.endsWith('.ofx') || /<OFX>|<STMTTRN>/i.test(trimmed)) {
    return parseOfxStatement(trimmed);
  }

  return parseCsvStatement(trimmed);
}

export function markStatementDuplicates(
  items: ParsedStatementItem[],
  existingTransactions: Transaction[]
): ParsedStatementItem[] {
  return items.map((item) => {
    const itemDay = item.data.slice(0, 10);
    const itemName = normalizeText(item.estabelecimento);

    const isDup = existingTransactions.some((tx) => {
      const txDay = String(tx.data || '').slice(0, 10);
      if (txDay !== itemDay) return false;
      if (Math.abs(tx.valor - item.valor) >= 0.02) return false;

      const txName = normalizeText(tx.estabelecimento);
      if (itemName && txName && (itemName === txName || itemName.includes(txName) || txName.includes(itemName))) {
        return true;
      }

      if (item.isPix && normalizeText(tx.metodo) === 'pix') {
        return true;
      }

      return false;
    });

    return {
      ...item,
      isDuplicate: isDup,
      selected: !isDup,
    };
  });
}
