import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrVisualProps {
  /** Full URL or text to encode into a real, scannable ISO/IEC 18004 QR code */
  value?: string;
  /** Invite code label (used as fallback payload & download filename) */
  code: string;
  size?: number;
  showDownload?: boolean;
}

export const QrVisual: React.FC<QrVisualProps> = ({
  value,
  code,
  size = 196,
  showDownload = true,
}) => {
  const payload = (value ?? code).trim();
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    setError(false);
    QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: Math.max(size * 2, 360),
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [payload, size]);

  return (
    <div className="flex flex-col items-center gap-2.5">
      <div
        className="bg-white p-2.5 border border-slate-200 rounded-xl shadow-xs flex items-center justify-center"
        style={{ width: size + 20, height: size + 20 }}
      >
        {error ? (
          <div className="text-xs text-rose-700 text-center px-2">
            تعذر توليد رمز QR
          </div>
        ) : dataUrl ? (
          <img
            src={dataUrl}
            width={size}
            height={size}
            alt={`رمز QR حقيقي للدعوة ${code}`}
            className="block rounded-md [image-rendering:pixelated]"
          />
        ) : (
          <div className="text-xs text-slate-400">جارٍ توليد QR...</div>
        )}
      </div>

      {showDownload && dataUrl && (
        <a
          href={dataUrl}
          download={`QR-${code.replace(/[^a-zA-Z0-9_-]/g, '')}.png`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>حفظ صورة QR (PNG)</span>
        </a>
      )}
    </div>
  );
};
