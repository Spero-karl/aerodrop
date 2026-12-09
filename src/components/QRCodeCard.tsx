import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode } from 'lucide-react';
import { formatPairingCodeDisplay } from '../utils/transferProtocol';

interface QRCodeCardProps {
  url: string;
  pairingCode: string;
  title?: string;
  subtitle?: string;
  size?: number;
}

export const QRCodeCard: React.FC<QRCodeCardProps> = ({
  url,
  pairingCode,
  title = 'Scanner pour connecter',
  subtitle,
  size = 184,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!url) return;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [url, size]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col items-center text-center">
      {title && (
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h3>
      )}
      {subtitle && (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
      )}

      <div
        className="mt-4 flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700"
        style={{ width: size + 24, height: size + 24 }}
      >
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`Code QR AeroDrop pour ${formatPairingCodeDisplay(pairingCode)}`}
            width={size}
            height={size}
            referrerPolicy="no-referrer"
            className="h-full w-full rounded-lg object-contain"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 text-slate-400">
            <QrCode className="h-10 w-10" aria-hidden="true" />
            <span className="text-xs">Génération QR...</span>
          </div>
        )}
      </div>

      <div className="mt-4 flex w-full flex-col gap-2">
        <button
          type="button"
          onClick={handleCopyCode}
          aria-label={`Copier le code de jumelage ${formatPairingCodeDisplay(pairingCode)}`}
          className="inline-flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <span className="text-xs text-slate-500 dark:text-slate-400">Code direct</span>
          <span className="font-mono text-base font-semibold tracking-wider text-[#0066FF] dark:text-blue-400">
            {pairingCode ? formatPairingCodeDisplay(pairingCode) : '---'}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
            {copiedCode ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Copié
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copier
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={handleCopyUrl}
          aria-label="Copier le lien de connexion directe"
          className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
        >
          <span className="truncate font-mono">{url}</span>
          <span className="shrink-0 font-medium text-[#0066FF] dark:text-blue-400">
            {copiedUrl ? 'Lien copié' : 'Copier le lien'}
          </span>
        </button>
      </div>
    </div>
  );
};
