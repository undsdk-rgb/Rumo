import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Filter,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../constants/categories';
import type { Category, CreateTransactionPayload, Transaction } from '../types';
import { formatCurrency } from '../utils/format';
import {
  markStatementDuplicates,
  parseStatementText,
  readStatementFileText,
  type ParsedStatementItem,
  type StatementParseResult,
} from '../utils/statementParser';

const EASE_IOS: [number, number, number, number] = [0.16, 1, 0.3, 1];

interface ImportStatementModalProps {
  isOpen: boolean;
  existingTransactions: Transaction[];
  onClose: () => void;
  onImportTransactions: (items: CreateTransactionPayload[]) => Promise<void>;
}

function formatDateBr(iso: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function ImportStatementModal({
  isOpen,
  existingTransactions,
  onClose,
  onImportTransactions,
}: ImportStatementModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [parseResult, setParseResult] = useState<StatementParseResult | null>(null);
  const [items, setItems] = useState<ParsedStatementItem[]>([]);
  const [onlyPix, setOnlyPix] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setDragging(false);
      setFileName('');
      setParseResult(null);
      setItems([]);
      setOnlyPix(true);
      setError(null);
      setSubmitting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, submitting, onClose]);

  const handleProcessFile = async (file: File) => {
    setError(null);
    try {
      const text = await readStatementFileText(file);
      const parsed = parseStatementText(text, file.name);
      if (parsed.error) {
        setError(parsed.error);
        setParseResult(null);
        setItems([]);
        return;
      }
      if (parsed.items.length === 0) {
        setError(
          'Nenhuma saída (débito ou Pix enviado) foi encontrada nesse arquivo.'
        );
        setParseResult(null);
        setItems([]);
        return;
      }

      const marked = markStatementDuplicates(parsed.items, existingTransactions);
      setFileName(file.name);
      setParseResult(parsed);
      setItems(marked);
      // If statement has no Pix items at all, automatically switch to "Todas as saídas"
      setOnlyPix(parsed.totalPixOutgoing > 0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao ler o arquivo selecionado.'
      );
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleProcessFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleProcessFile(file);
    }
  };

  const visibleItems = useMemo(() => {
    return onlyPix ? items.filter((item) => item.isPix) : items;
  }, [items, onlyPix]);

  const selectedVisibleItems = useMemo(() => {
    return visibleItems.filter((item) => item.selected);
  }, [visibleItems]);

  const totalSelectedValue = useMemo(() => {
    return selectedVisibleItems.reduce((acc, item) => acc + item.valor, 0);
  }, [selectedVisibleItems]);

  const duplicateVisibleCount = useMemo(() => {
    return visibleItems.filter((item) => item.isDuplicate).length;
  }, [visibleItems]);

  const toggleItemSelected = (tempId: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.tempId === tempId ? { ...item, selected: !item.selected } : item
      )
    );
  };

  const updateItemCategory = (tempId: string, categoria: Category) => {
    setItems((prev) =>
      prev.map((item) =>
        item.tempId === tempId ? { ...item, categoria } : item
      )
    );
  };

  const handleToggleSelectAllVisible = () => {
    const visibleIds = new Set(visibleItems.map((i) => i.tempId));
    const allNonDupSelected = visibleItems
      .filter((i) => !i.isDuplicate)
      .every((i) => i.selected);

    setItems((prev) =>
      prev.map((item) => {
        if (!visibleIds.has(item.tempId)) return item;
        if (allNonDupSelected) {
          return { ...item, selected: false };
        }
        return { ...item, selected: !item.isDuplicate };
      })
    );
  };

  const handleConfirmImport = async () => {
    if (selectedVisibleItems.length === 0 || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const payloads: CreateTransactionPayload[] = selectedVisibleItems.map((item) => ({
        estabelecimento: item.estabelecimento,
        valor: Math.round(item.valor * 100) / 100,
        categoria: item.categoria,
        metodo: item.metodo,
        data: item.data,
      }));
      await onImportTransactions(payloads);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao importar lançamentos.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="import-statement-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: EASE_IOS }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/35 backdrop-blur-md sm:items-center sm:p-4 dark:bg-black/60"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-statement-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) onClose();
          }}
        >
          <motion.div
            key="import-statement-panel"
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.24, ease: EASE_IOS }}
            className="glass-surface flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/60 px-5 py-4 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="glass-icon-orb flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/18 text-emerald-700 dark:bg-emerald-400/18 dark:text-emerald-300">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="import-statement-title"
                    className="text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    Importar extrato (OFX / CSV)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Puxa seus Pix enviados em lote sem duplicar o que já foi lançado
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                aria-label="Fechar importação"
                className="glass-control flex h-9 w-9 items-center justify-center rounded-full text-slate-600 dark:text-slate-300 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".ofx,.csv,text/csv,application/x-ofx"
                onChange={handleFileChange}
                className="hidden"
              />

              {error && (
                <div className="flex items-start gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {!parseResult ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed p-8 text-center transition-colors ${
                    dragging
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-slate-300/80 bg-white/40 hover:border-emerald-500/60 hover:bg-white/60 dark:border-white/15 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      Toque para escolher o arquivo .OFX ou .CSV
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Compatível com extratos de Nubank, Inter, Bradesco, Santander, Banco do Brasil e C6 Bank.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* File Summary + Filter Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-white/45 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                          {fileName}
                        </span>
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                          {parseResult.bankHint}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {parseResult.totalPixOutgoing} Pix enviados · {parseResult.totalOutgoing} saídas no total
                        {parseResult.ignoredIncomingCount > 0 &&
                          ` · ${parseResult.ignoredIncomingCount} entradas ignoradas`}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => fileInputRef.current?.click()}
                      className="glass-control inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Trocar arquivo</span>
                    </button>
                  </div>

                  {/* Filter Pill: Apenas Pix vs Todas as saídas */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="glass-chrome inline-flex rounded-full p-1">
                      <button
                        type="button"
                        onClick={() => setOnlyPix(true)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                          onlyPix
                            ? 'glass-pill-active text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Apenas Pix ({parseResult.totalPixOutgoing})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOnlyPix(false)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                          !onlyPix
                            ? 'glass-pill-active text-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Todas as saídas ({parseResult.totalOutgoing})
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {duplicateVisibleCount > 0 && (
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          {duplicateVisibleCount} duplicado(s) desmarcado(s)
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleSelectAllVisible}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
                      >
                        <Filter className="h-3 w-3" />
                        <span>Alternar seleção</span>
                      </button>
                    </div>
                  </div>

                  {/* Items List */}
                  {visibleItems.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200/70 bg-white/40 p-6 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                      Nenhum Pix enviado encontrado com o filtro atual. Alterne para{' '}
                      <button
                        type="button"
                        onClick={() => setOnlyPix(false)}
                        className="font-semibold text-emerald-700 underline dark:text-emerald-300"
                      >
                        Todas as saídas
                      </button>{' '}
                      para visualizar os demais débitos.
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {visibleItems.map((item) => (
                        <li
                          key={item.tempId}
                          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border p-3 transition-colors ${
                            item.selected
                              ? 'border-emerald-500/35 bg-white/70 dark:border-emerald-400/30 dark:bg-white/[0.06]'
                              : 'border-slate-200/60 bg-white/35 opacity-70 dark:border-white/10 dark:bg-white/[0.02]'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={() => toggleItemSelected(item.tempId)}
                              aria-label={`Selecionar ${item.estabelecimento}`}
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                                  {item.estabelecimento}
                                </span>
                                <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-white/10 dark:text-slate-300">
                                  {item.metodo}
                                </span>
                                {item.isDuplicate && (
                                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
                                    Duplicado
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {formatDateBr(item.data)} · {item.rawDescription}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <select
                              value={item.categoria}
                              onChange={(e) =>
                                updateItemCategory(item.tempId, e.target.value as Category)
                              }
                              aria-label={`Categoria de ${item.estabelecimento}`}
                              className="glass-input h-8 rounded-full px-2.5 text-[11px] font-medium text-slate-800 dark:text-slate-100"
                            >
                              {CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>

                            <span className="min-w-[76px] text-right font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatCurrency(item.valor)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            {parseResult && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/60 bg-white/40 px-5 py-3.5 dark:border-white/10 dark:bg-black/25">
                <div className="text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {selectedVisibleItems.length} selecionado(s)
                  </span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {formatCurrency(totalSelectedValue)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onClose}
                    className="glass-control min-h-[38px] rounded-full px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={selectedVisibleItems.length === 0 || submitting}
                    onClick={() => void handleConfirmImport()}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Importando...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Importar {selectedVisibleItems.length} lançamento(s)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
