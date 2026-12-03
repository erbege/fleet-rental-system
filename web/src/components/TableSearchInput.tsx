import { Search, X } from 'lucide-react';

interface TableSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export function matchesSearchQuery(
  query: string,
  ...fields: Array<string | number | null | undefined>
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => f != null && String(f).toLowerCase().includes(q));
}

export function TableSearchInput({
  value,
  onChange,
  placeholder = 'Cari data...',
  className = 'w-full sm:w-64',
}: TableSearchInputProps) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-outline" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 w-full rounded border border-outline-variant bg-surface-container-lowest pr-7 pl-8 text-xs text-on-surface placeholder:text-outline focus:border-secondary focus:outline-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          title="Hapus pencarian"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-outline hover:bg-surface-container hover:text-on-surface"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
