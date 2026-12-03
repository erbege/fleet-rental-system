import { useRef, useState, type DragEvent } from 'react';
import { Camera, ImagePlus, Loader2, UploadCloud, X } from 'lucide-react';
import { uploadImageFile } from '../lib/api';

interface BaseUploadProps {
  label: string;
  folder: 'drivers' | 'inspections' | 'receipts' | 'incidents' | 'misc';
  hint?: string;
}

type SingleImageUploadProps = BaseUploadProps & {
  multiple?: false;
  value: string;
  onChange: (url: string) => void;
};

type MultiImageUploadProps = BaseUploadProps & {
  multiple: true;
  value: string[];
  onChange: (urls: string[]) => void;
};

type ImageUploadFieldProps = SingleImageUploadProps | MultiImageUploadProps;

export function ImageUploadField(props: ImageUploadFieldProps) {
  const { label, folder, hint } = props;
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const urls = props.multiple ? props.value : props.value ? [props.value] : [];

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');
    setUploading(true);

    try {
      const files = Array.from(fileList);
      if (props.multiple) {
        const uploaded = await Promise.all(files.map((f) => uploadImageFile(f, folder)));
        props.onChange([...props.value, ...uploaded]);
      } else {
        const url = await uploadImageFile(files[0], folder);
        props.onChange(url);
      }
    } catch (err: unknown) {
      setUploadError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mengunggah foto. Pastikan format JPG/PNG/WebP/SVG dan ukuran ≤ 5MB.'
      );
    } finally {
      setUploading(false);
      if (galleryInputRef.current) galleryInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const removeAt = (idx: number) => {
    if (props.multiple) {
      props.onChange(props.value.filter((_, i) => i !== idx));
    } else {
      props.onChange('');
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="label-caps block text-on-surface-variant">{label}</label>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-3 text-center transition-colors ${
          dragging
            ? 'border-secondary bg-secondary/10'
            : 'border-outline-variant/70 bg-surface-container-low hover:border-secondary/60'
        }`}
      >
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple={Boolean(props.multiple)}
          onChange={(e) => void handleFiles(e.target.files)}
          className="hidden"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handleFiles(e.target.files)}
          className="hidden"
        />

        {uploading ? (
          <div className="flex items-center gap-2 py-2 text-xs font-semibold text-secondary">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Mengunggah gambar...</span>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
              <UploadCloud className="h-4 w-4 text-secondary" />
              <span className="hidden sm:inline">Drag &amp; drop foto di sini, atau pilih:</span>
              <span className="sm:hidden">Ambil foto kamera atau pilih dari galeri:</span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-secondary/5"
              >
                <ImagePlus className="h-3.5 w-3.5 text-secondary" />
                <span>{props.multiple ? 'Pilih File / Galeri' : 'Upload / Galeri'}</span>
              </button>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs font-semibold text-on-surface hover:border-secondary hover:bg-secondary/5"
              >
                <Camera className="h-3.5 w-3.5 text-secondary" />
                <span>Kamera</span>
              </button>
            </div>

            {hint && <p className="text-[10px] text-on-surface-variant">{hint}</p>}
          </>
        )}
      </div>

      {uploadError && <p className="text-xs text-error">{uploadError}</p>}

      {urls.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {urls.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="group relative h-16 w-16 overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest"
            >
              <a href={url} target="_blank" rel="noreferrer" title="Buka foto penuh">
                <img
                  src={url}
                  alt={`Preview ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
              </a>
              <button
                type="button"
                onClick={() => removeAt(idx)}
                title="Hapus foto"
                className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary-slate/85 text-white hover:bg-error"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
