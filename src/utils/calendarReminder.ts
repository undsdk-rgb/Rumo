function escapeIcsText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function buildDailyReminderIcs(
  timeHHMM: string,
  appUrl: string,
  referenceDate: Date = new Date()
): string {
  const match = String(timeHHMM || '').match(/^(\d{1,2}):(\d{2})$/);
  const hh = match ? String(Math.min(23, Math.max(0, Number(match[1])))).padStart(2, '0') : '20';
  const mm = match ? String(Math.min(59, Math.max(0, Number(match[2])))).padStart(2, '0') : '00';

  const pad = (n: number) => String(n).padStart(2, '0');
  const y = referenceDate.getFullYear();
  const m = pad(referenceDate.getMonth() + 1);
  const d = pad(referenceDate.getDate());
  const dtStart = `${y}${m}${d}T${hh}${mm}00`;
  const dtStamp = `${y}${m}${d}T${pad(referenceDate.getHours())}${pad(referenceDate.getMinutes())}00Z`;

  const cleanUrl = String(appUrl || 'https://rumo.pages.dev').trim();
  const summary = escapeIcsText('Rumo — Importar extrato Pix do dia');
  const description = escapeIcsText(
    `Baixe o extrato OFX/CSV do seu banco e importe os Pix de hoje no Rumo: ${cleanUrl}`
  );

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rumo//Lembrete Diario Pix//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:rumo-daily-pix-${hh}${mm}@rumo.app`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    'DURATION:PT10M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `URL:${cleanUrl}`,
    'BEGIN:VALARM',
    'TRIGGER:PT0M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText('Hora de importar seus Pix no Rumo')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadDailyReminderIcs(timeHHMM: string): void {
  const appUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://rumo.pages.dev';
  const icsContent = buildDailyReminderIcs(timeHHMM, appUrl);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = 'rumo-lembrete-pix.ics';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
