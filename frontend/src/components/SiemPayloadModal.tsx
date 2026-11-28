import React, { useState } from 'react';
import { Check, Copy, TerminalWindow, X } from '@phosphor-icons/react';
import type { SiteTelemetry } from '@/types/spoofwatch';
import { buildWazuhSiemPayload } from '@/services/api';

interface SiemPayloadModalProps {
  site: SiteTelemetry | null;
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl: string;
  onChangeApiBaseUrl: (url: string) => void;
}

export const SiemPayloadModal: React.FC<SiemPayloadModalProps> = ({
  site,
  isOpen,
  onClose,
  apiBaseUrl,
  onChangeApiBaseUrl,
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen || !site) return null;

  const payloadJson = JSON.stringify(buildWazuhSiemPayload(site), null, 2);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(payloadJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-[2500] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="graphite-panel w-full max-w-2xl rounded-3xl p-5 text-[#F3F5F8]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
          <div className="flex items-center gap-2.5">
            <TerminalWindow weight="duotone" className="h-5 w-5 text-[#C084FC]" />
            <div>
              <h3 className="text-sm font-bold">
                Wazuh SIEM Alert JSON &amp; FastAPI Contract
              </h3>
              <p className="text-xs text-[#9BA3B0]">
                Unified JSON telemetry shared between SpoofWatch Backend (Cyber B), SOC SIEM, and UI
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#9BA3B0] hover:bg-white/[0.06] hover:text-[#F3F5F8] cursor-pointer"
          >
            <X weight="bold" className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <label
            htmlFor="api-base-input"
            className="text-xs font-semibold text-[#9BA3B0]"
          >
            Backend FastAPI Base URL (Cyber B):
          </label>
          <input
            id="api-base-input"
            type="text"
            value={apiBaseUrl}
            onChange={(e) => onChangeApiBaseUrl(e.target.value)}
            className="graphite-well w-full rounded-xl px-3 py-1.5 font-mono text-xs text-[#F3F5F8] focus:border-[#C084FC] focus:outline-none sm:w-72"
          />
        </div>

        <div className="relative mt-3.5">
          <button
            type="button"
            onClick={handleCopy}
            className="graphite-panel absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold text-[#F3F5F8] hover:border-white/20 cursor-pointer"
          >
            {copied ? (
              <>
                <Check weight="bold" className="h-3.5 w-3.5 text-[#10B981]" />
                <span className="text-[#10B981]">Copied</span>
              </>
            ) : (
              <>
                <Copy weight="bold" className="h-3.5 w-3.5 text-[#C084FC]" />
                <span>Copy JSON</span>
              </>
            )}
          </button>
          <pre className="graphite-well max-h-[340px] overflow-auto rounded-2xl p-4 font-mono text-xs leading-relaxed text-[#F3F5F8]">
            {payloadJson}
          </pre>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#68707E]">
          <span>
            Endpoints: <code className="text-[#9BA3B0]">GET /sites</code> В·{' '}
            <code className="text-[#9BA3B0]">GET /events</code> В·{' '}
            <code className="text-[#9BA3B0]">POST /scenarios/run</code>
          </span>
          <span>12th CASSINI Hackathon В· Challenge #1</span>
        </div>
      </div>
    </div>
  );
};
