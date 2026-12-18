import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  BellRing,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Link as LinkIcon,
  MessageSquare,
  ScanText,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { getAppsScriptConfig } from '../services/api';
import { formatBrlCurrency, parsePixText, type PixOrigin } from '../utils/pixParser';

const EASE_IOS: [number, number, number, number] = [0.16, 1, 0.3, 1];

interface PixAutomationPanelProps {
  onNotifyFeedback: (type: 'success' | 'error' | 'info', text: string) => void;
}

type ShortcutGuideTab = 'comprovante' | 'notificacao';

const PIX_EXAMPLES: Array<{
  id: string;
  label: string;
  origem: PixOrigin;
  text: string;
}> = [
  {
    id: 'nubank-receipt',
    label: 'Comprovante Nubank',
    origem: 'comprovante',
    text: `Comprovante de transferência
18 DEZ 2026 - 11:45:12
Valor
R$ 45,90
Tipo de transferência
Pix
Dados do recebedor
Nome
PADARIA CENTRAL ARTESANAL
CPF
•••.456.789-••
Instituição
NU PAGAMENTOS S.A.
ID da transação
E18236120202612181445s123456`,
  },
  {
    id: 'inter-notif',
    label: 'Notificação Inter',
    origem: 'notificacao',
    text: 'Banco Inter: Você enviou um Pix de R$ 128,50 para DROGASIL S.A. em 18/12/2026 às 10:22.',
  },
  {
    id: 'bradesco-c6-sms',
    label: 'SMS Bradesco/C6',
    origem: 'notificacao',
    text: 'C6 Bank: Pix enviado no valor de R$ 89,00 para POSTO IPIRANGA CENTRO dia 18/12/2026 as 08:15.',
  },
  {
    id: 'incoming-pix',
    label: 'Pix Recebido',
    origem: 'notificacao',
    text: 'Nubank: Você recebeu um Pix de R$ 250,00 de MARIA OLIVEIRA em 18/12/2026.',
  },
];

function maskToken(token: string): string {
  if (!token) return 'Não configurado';
  if (token.length <= 8) return '••••••••';
  return `${token.slice(0, 4)}••••••••${token.slice(-4)}`;
}

export function PixAutomationPanel({ onNotifyFeedback }: PixAutomationPanelProps) {
  const appsConfig = getAppsScriptConfig();
  const [guideTab, setGuideTab] = useState<ShortcutGuideTab>('comprovante');
  const [showToken, setShowToken] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [sampleText, setSampleText] = useState<string>(PIX_EXAMPLES[0].text);
  const [sampleOrigin, setSampleOrigin] = useState<PixOrigin | undefined>(PIX_EXAMPLES[0].origem);

  const dictionaryJson = useMemo(() => {
    return JSON.stringify(
      {
        token: appsConfig.token || 'SEU_API_TOKEN',
        action: 'pix',
        origem: guideTab,
        texto_bruto: '<Texto Extraído / Mensagem>',
      },
      null,
      2
    );
  }, [appsConfig.token, guideTab]);

  const parsedPreview = useMemo(() => {
    return parsePixText(sampleText, { origem: sampleOrigin });
  }, [sampleText, sampleOrigin]);

  const handleCopy = async (field: string, value: string, successLabel: string) => {
    if (!value) {
      onNotifyFeedback('error', 'Configure a URL e o Token na aba Geral primeiro.');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      onNotifyFeedback('success', successLabel);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      onNotifyFeedback('error', 'Não foi possível copiar para a área de transferência.');
    }
  };

  return (
    <section
      aria-label="Automação de Pix via Atalhos do iOS"
      className="mx-auto max-w-3xl space-y-4"
    >
      <div className="glass-surface overflow-hidden rounded-[28px] p-4 sm:p-6 space-y-5">
        {/* Header & Webhook Status */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className="glass-icon-orb flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/18 text-emerald-700 ring-1 ring-emerald-500/25 dark:bg-emerald-400/18 dark:text-emerald-300"
              aria-hidden="true"
            >
              <Zap className="h-5 w-5" />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Automação de Pix (iOS Atalhos)
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    appsConfig.isConfigured
                      ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300'
                  }`}
                >
                  {appsConfig.isConfigured ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      Conectado
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3 w-3" />
                      Configure na aba Geral
                    </>
                  )}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Capture Pix enviados em 1 toque via Comprovante (OCR) ou automaticamente por notificação de SMS/E-mail. Pix recebidos são ignorados.
              </p>
            </div>
          </div>
        </div>

        {/* Section 1: Quick Copy Credentials */}
        <div className="rounded-2xl border border-slate-200/70 bg-white/40 p-3.5 dark:border-white/10 dark:bg-white/[0.03] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Credenciais do Webhook
            </span>
            <button
              type="button"
              onClick={() => handleCopy('json', dictionaryJson, 'JSON do Dicionário copiado!')}
              className="glass-control inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-white/60 dark:hover:bg-white/10 transition-colors"
            >
              {copiedField === 'json' ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Code2 className="h-3.5 w-3.5 text-emerald-500" />
              )}
              <span>{copiedField === 'json' ? 'JSON copiado' : 'Copiar Dicionário JSON'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/60 px-3 py-2 dark:bg-black/25 border border-slate-200/60 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  URL do App da Web
                </p>
                <p className="truncate font-mono text-xs text-slate-700 dark:text-slate-200">
                  {appsConfig.scriptUrl || 'Não configurada'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleCopy('url', appsConfig.scriptUrl, 'URL do Apps Script copiada!')
                }
                aria-label="Copiar URL do Apps Script"
                className="glass-control flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-700 dark:text-slate-200"
              >
                {copiedField === 'url' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <LinkIcon className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/60 px-3 py-2 dark:bg-black/25 border border-slate-200/60 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  API Token
                </p>
                <p className="truncate font-mono text-xs text-slate-700 dark:text-slate-200">
                  {showToken ? appsConfig.token || 'Não configurado' : maskToken(appsConfig.token)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {appsConfig.token && (
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                    className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700 dark:text-slate-200"
                  >
                    {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleCopy('token', appsConfig.token, 'Token copiado!')}
                  aria-label="Copiar API Token"
                  className="glass-control flex h-8 w-8 items-center justify-center rounded-full text-slate-700 dark:text-slate-200"
                >
                  {copiedField === 'token' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Quick 2-Flow iOS Shortcuts Guide */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Como montar os atalhos no iPhone
            </h3>

            <div className="glass-chrome grid grid-cols-2 gap-1 rounded-full p-1">
              {(
                [
                  { id: 'comprovante', label: 'Comprovante (OCR)', icon: ScanText },
                  { id: 'notificacao', label: 'Notificação (SMS/E-mail)', icon: MessageSquare },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = guideTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setGuideTab(tab.id)}
                    className={`relative flex min-h-[32px] items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="pix-guide-pill"
                        transition={{ duration: 0.22, ease: EASE_IOS }}
                        className="glass-pill-active absolute inset-0 rounded-full"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {guideTab === 'comprovante' ? (
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-slate-600 dark:text-slate-300">
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  1. Menu Compartilhar / Print
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Crie o atalho <strong>Lançar Pix no Rumo</strong>, ative <em>Mostrar no Menu Compartilhar</em> (Imagens, PDF e Texto) e use <strong>Extrair Texto da Imagem</strong>.
                </p>
              </li>
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  2. Dicionário JSON
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Adicione <strong>Dicionário</strong> com <code className="font-mono">token</code>, <code className="font-mono">action: pix</code>, <code className="font-mono">origem: comprovante</code> e <code className="font-mono">texto_bruto</code> = texto extraído.
                </p>
              </li>
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  3. Obter Conteúdo de URL
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Método <strong>POST</strong> para a URL acima, cabeçalho <code className="font-mono">Content-Type: text/plain;charset=utf-8</code> e corpo apontando para o Dicionário.
                </p>
              </li>
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  4. Confirmação no iPhone
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Use <strong>Obter Valor do Dicionário</strong> para a chave <code className="font-mono">summary</code> e exiba em <strong>Mostrar Notificação</strong>.
                </p>
              </li>
            </ol>
          ) : (
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-slate-600 dark:text-slate-300">
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  1. Gatilho SMS ou E-mail
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Em <strong>Automação</strong>, crie gatilho de <em>Mensagem</em> ou <em>E-mail</em> contendo a palavra <strong>Pix</strong> e marque <strong>Executar Imediatamente</strong>.
                </p>
              </li>
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  2. Dicionário Automático
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Passe <code className="font-mono">token</code>, <code className="font-mono">action: pix</code>, <code className="font-mono">origem: notificacao</code> e <code className="font-mono">texto_bruto</code> = conteúdo da Entrada do Atalho.
                </p>
              </li>
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  3. Envio Silencioso
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  <strong>Obter Conteúdo de URL</strong> com método <strong>POST</strong> enviando o Dicionário como JSON para o endpoint do Apps Script.
                </p>
              </li>
              <li className="rounded-2xl border border-slate-200/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  4. Filtro anti-entrada
                </span>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Se chegar alerta de <strong>Pix recebido</strong>, o backend detecta e ignora automaticamente sem gravar despesa.
                </p>
              </li>
            </ol>
          )}
        </div>

        {/* Section 3: Interactive Pix Parser Tester */}
        <div className="space-y-3 border-t border-slate-200/60 pt-4 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-emerald-500" />
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Testador de Texto / Comprovante
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Simulação local idêntica ao backend
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PIX_EXAMPLES.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => {
                  setSampleText(ex.text);
                  setSampleOrigin(ex.origem);
                }}
                className="glass-control inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium text-slate-700 hover:text-slate-950 dark:text-slate-200 dark:hover:text-white transition-colors"
              >
                <FileText className="h-3 w-3 text-emerald-500" />
                <span>{ex.label}</span>
              </button>
            ))}
          </div>

          <textarea
            rows={5}
            value={sampleText}
            onChange={(e) => {
              setSampleText(e.target.value);
              setSampleOrigin(undefined);
            }}
            placeholder="Cole aqui o texto copiado de um comprovante de Pix ou notificação SMS/E-mail do seu banco..."
            className="w-full rounded-2xl border border-slate-200/70 bg-white/60 p-3 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-white/10 dark:bg-black/30 dark:text-slate-100"
          />

          {/* Live Parsed Result Preview */}
          <div className="rounded-2xl border border-slate-200/70 bg-white/50 p-3.5 dark:border-white/10 dark:bg-white/[0.04] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Resultado da Extração
                </span>
              </div>

              {parsedPreview.ignored ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Ignorado · Pix recebido
                </span>
              ) : parsedPreview.ok ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Pronto para lançar
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-400/15 dark:text-red-300">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Valor não identificado
                </span>
              )}
            </div>

            {parsedPreview.ok && !parsedPreview.ignored && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-xs">
                <div className="rounded-xl bg-white/70 px-3 py-2 dark:bg-black/25">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Valor</p>
                  <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white">
                    {formatBrlCurrency(parsedPreview.valor)}
                  </p>
                </div>
                <div className="rounded-xl bg-white/70 px-3 py-2 dark:bg-black/25">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Destinatário</p>
                  <p className="mt-0.5 truncate font-semibold text-slate-900 dark:text-white">
                    {parsedPreview.estabelecimento}
                  </p>
                </div>
                <div className="rounded-xl bg-white/70 px-3 py-2 dark:bg-black/25">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Categoria</p>
                  <p className="mt-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    {parsedPreview.categoria}
                  </p>
                </div>
                <div className="rounded-xl bg-white/70 px-3 py-2 dark:bg-black/25">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Data / Hora</p>
                  <p className="mt-0.5 font-mono text-slate-700 dark:text-slate-200">
                    {parsedPreview.data.replace('T', ' ')}
                  </p>
                </div>
                <div className="rounded-xl bg-white/70 px-3 py-2 dark:bg-black/25">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Banco</p>
                  <p className="mt-0.5 text-slate-700 dark:text-slate-200">
                    {parsedPreview.banco}
                  </p>
                </div>
                <div className="rounded-xl bg-white/70 px-3 py-2 dark:bg-black/25">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Origem</p>
                  <p className="mt-0.5 capitalize text-slate-700 dark:text-slate-200">
                    {parsedPreview.origem}
                  </p>
                </div>
              </div>
            )}

            {/* iOS Notification Preview Bubble */}
            <div className="flex items-center gap-2.5 rounded-xl bg-slate-900/90 px-3.5 py-2.5 text-white dark:bg-black/50 border border-white/10">
              <BellRing className="h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Prévia da notificação no iPhone (campo summary)
                </p>
                <p className="truncate text-xs font-medium text-white">
                  {parsedPreview.summary}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
