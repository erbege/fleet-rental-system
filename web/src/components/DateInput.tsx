import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp } from 'lucide-react';

const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const ID_WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const pad2 = (n: number) => String(n).padStart(2, '0');

function parseIsoParts(value: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = m[4] !== undefined ? Number(m[4]) : 0;
  const minute = m[5] !== undefined ? Number(m[5]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day, hour, minute };
}

function formatDisplay(value: string, withTime: boolean): string {
  const parts = parseIsoParts(value);
  if (!parts) return '';
  const dateStr = `${pad2(parts.day)}/${pad2(parts.month)}/${parts.year}`;
  return withTime ? `${dateStr} ${pad2(parts.hour)}:${pad2(parts.minute)}` : dateStr;
}

function tryParseDisplayInput(raw: string, withTime: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const m = withTime
    ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\s,]+(\d{1,2}):(\d{1,2}))?$/.exec(trimmed)
    : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const hour = withTime && m[4] !== undefined ? Number(m[4]) : 0;
  const minute = withTime && m[5] !== undefined ? Number(m[5]) : 0;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  if (withTime && (hour < 0 || hour > 23 || minute < 0 || minute > 59)) return null;
  const isoDate = `${year}-${pad2(month)}-${pad2(day)}`;
  return withTime ? `${isoDate}T${pad2(hour)}:${pad2(minute)}` : isoDate;
}

interface BaseDatePickerProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  wrapperClassName?: string;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  withTime?: boolean;
}

function IndonesianDatePicker({
  value,
  onChange,
  className = '',
  wrapperClassName = '',
  title,
  placeholder,
  disabled = false,
  required = false,
  withTime = false,
}: BaseDatePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => formatDisplay(value, withTime));

  const parsed = useMemo(() => parseIsoParts(value), [value]);
  const today = useMemo(() => new Date(), []);

  const [viewYear, setViewYear] = useState(() => parsed?.year ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsed?.month ?? today.getMonth() + 1) - 1);
  const [selectedHour, setSelectedHour] = useState(() => parsed?.hour ?? today.getHours());
  const [selectedMinute, setSelectedMinute] = useState(() => parsed?.minute ?? today.getMinutes());

  useEffect(() => {
    setText(formatDisplay(value, withTime));
    const p = parseIsoParts(value);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month - 1);
      setSelectedHour(p.hour);
      setSelectedMinute(p.minute);
    }
  }, [value, withTime]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{ year: number; month: number; day: number; inMonth: boolean }> = [];
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
      const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
      const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
      cells.push({ year: prevYear, month: prevMonth, day: daysInPrevMonth - i, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ year: viewYear, month: viewMonth, day: d, inMonth: true });
    }
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
      const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
      cells.push({ year: nextYear, month: nextMonth, day: d, inMonth: false });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const emitDate = (year: number, month0: number, day: number, hour = selectedHour, minute = selectedMinute) => {
    const isoDate = `${year}-${pad2(month0 + 1)}-${pad2(day)}`;
    onChange(withTime ? `${isoDate}T${pad2(hour)}:${pad2(minute)}` : isoDate);
  };

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const handleManualBlur = () => {
    const parsedInput = tryParseDisplayInput(text, withTime);
    if (parsedInput === null) {
      setText(formatDisplay(value, withTime));
    } else if (parsedInput === '' && required) {
      setText(formatDisplay(value, withTime));
    } else {
      onChange(parsedInput);
    }
  };

  const handleTimeUpdate = (newHour: number, newMinute: number) => {
    const clampedH = Math.max(0, Math.min(23, newHour));
    const clampedM = Math.max(0, Math.min(59, newMinute));
    setSelectedHour(clampedH);
    setSelectedMinute(clampedM);
    const target = parsed ?? {
      year: today.getFullYear(),
      month: today.getMonth() + 1,
      day: today.getDate(),
    };
    emitDate(target.year, target.month - 1, target.day, clampedH, clampedM);
  };

  const defaultWidth = withTime ? 'min-w-[162px]' : 'min-w-[132px]';

  return (
    <div ref={containerRef} className={`relative inline-block ${wrapperClassName}`}>
      <div className="relative flex items-center">
        <input
          type="text"
          value={text}
          disabled={disabled}
          required={required}
          title={title}
          placeholder={placeholder ?? (withTime ? 'dd/mm/yyyy HH:mm' : 'dd/mm/yyyy')}
          onChange={(e) => setText(e.target.value)}
          onBlur={handleManualBlur}
          onFocus={() => !disabled && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              handleManualBlur();
              setOpen(false);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className={`${defaultWidth} pr-7 ${className}`}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((prev) => !prev)}
          tabIndex={-1}
          aria-label="Pilih Tanggal"
          className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-40"
        >
          <Calendar className="h-3.5 w-3.5" />
        </button>
      </div>

      {open && !disabled && (
        <>
          <div
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[1290] bg-primary-slate/40 backdrop-blur-[1px] sm:hidden"
          />
          <div className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[1300] rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-3.5 shadow-2xl sm:inset-auto sm:left-0 sm:top-full sm:mt-1 sm:w-64 sm:rounded-lg sm:p-3 sm:shadow-xl">
          {/* Header Month & Year */}
          <div className="mb-2 flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="rounded border border-outline-variant/60 bg-surface-container-low px-1.5 py-1 text-xs font-semibold text-on-surface"
              >
                {ID_MONTHS.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={viewYear}
                min={1990}
                max={2100}
                onChange={(e) => {
                  const y = Number(e.target.value);
                  if (y >= 1900 && y <= 2100) setViewYear(y);
                }}
                className="w-16 rounded border border-outline-variant/60 bg-surface-container-low px-1.5 py-1 font-telemetry text-xs font-semibold text-on-surface"
              />
            </div>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                title="Bulan Sebelumnya"
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                title="Bulan Berikutnya"
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold text-on-surface-variant">
            {ID_WEEKDAYS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
            {calendarCells.map((cell, idx) => {
              const isSelected =
                parsed &&
                parsed.year === cell.year &&
                parsed.month === cell.month + 1 &&
                parsed.day === cell.day;
              const isToday =
                today.getFullYear() === cell.year &&
                today.getMonth() === cell.month &&
                today.getDate() === cell.day;

              return (
                <button
                  key={`${cell.year}-${cell.month}-${cell.day}-${idx}`}
                  type="button"
                  onClick={() => {
                    emitDate(cell.year, cell.month, cell.day);
                    if (!withTime) setOpen(false);
                  }}
                  className={`min-h-[38px] rounded py-1 font-telemetry text-xs transition-colors sm:min-h-0 sm:text-[11px] ${
                    isSelected
                      ? 'bg-secondary font-bold text-white'
                      : isToday
                        ? 'border border-secondary font-semibold text-secondary hover:bg-secondary/10'
                        : cell.inMonth
                          ? 'text-on-surface hover:bg-surface-container'
                          : 'text-on-surface-variant/45 hover:bg-surface-container-low'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Optional 24-hour Time Picker */}
          {withTime && (
            <div className="mt-2 flex items-center justify-between border-t border-surface-container pt-2 text-[11px]">
              <span className="font-semibold text-on-surface-variant">Waktu (WIB/24j):</span>
              <div className="flex items-center gap-1 font-telemetry">
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={pad2(selectedHour)}
                  onChange={(e) => handleTimeUpdate(Number(e.target.value), selectedMinute)}
                  className="h-7 w-11 rounded border border-outline-variant bg-surface-container-low px-1 text-center text-xs text-on-surface"
                />
                <span>:</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={pad2(selectedMinute)}
                  onChange={(e) => handleTimeUpdate(selectedHour, Number(e.target.value))}
                  className="h-7 w-11 rounded border border-outline-variant bg-surface-container-low px-1 text-center text-xs text-on-surface"
                />
              </div>
            </div>
          )}

          {/* Footer: Hapus & Hari Ini */}
          <div className="mt-2 flex items-center justify-between border-t border-surface-container pt-2 text-[11px]">
            {!required ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="font-semibold text-secondary hover:underline"
              >
                Hapus
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const h = now.getHours();
                const m = now.getMinutes();
                setViewYear(now.getFullYear());
                setViewMonth(now.getMonth());
                setSelectedHour(h);
                setSelectedMinute(m);
                emitDate(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
                setOpen(false);
              }}
              className="font-semibold text-secondary hover:underline"
            >
              Hari Ini
            </button>
          </div>
          </div>
        </>
      )}
    </div>
  );
}

export function IdDateInput(props: Omit<BaseDatePickerProps, 'withTime'>) {
  return <IndonesianDatePicker {...props} withTime={false} />;
}

export function IdDateTimeInput(props: Omit<BaseDatePickerProps, 'withTime'>) {
  return <IndonesianDatePicker {...props} withTime />;
}
