import React from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { QrCodeIcon } from '@hugeicons/core-free-icons';
import rwrdLogo from '../assets/rwrd.png';

export const NoTokenScreen: React.FC = () => {
  return (
    <main className="flex-1 flex flex-col items-center justify-between px-5 sm:px-6 customer-page-shell max-w-[420px] mx-auto w-full text-center gap-2">
      <div className="my-auto flex flex-col items-center w-full">
        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#FFE862]/25 border border-[#FFE862]/50 flex items-center justify-center text-stone-900 shadow-2xs mb-3.5">
          <HugeiconsIcon
            icon={QrCodeIcon}
            className="w-7 h-7 sm:w-8 sm:h-8 text-stone-900"
            strokeWidth={1.5}
          />
        </div>

        <h1 className="font-serif text-2xl font-normal text-stone-900 tracking-tight">
          scan table QR code
        </h1>
        <p className="mt-1.5 text-xs text-stone-500 leading-relaxed font-sans max-w-xs">
          To view your restaurant waiter roster and tip directly via UPI, please scan the QR placard
          on your dining table with your phone camera or QR scanner.
        </p>

        <div className="mt-5 p-3.5 sm:p-4 rounded-2xl bg-white border border-stone-200/80 shadow-2xs w-full text-left space-y-1.5 sm:space-y-2">
          <p className="text-[11px] font-semibold text-stone-700 uppercase tracking-wider font-sans">
            How it works
          </p>
          <ol className="text-xs text-stone-600 space-y-1 sm:space-y-1.5 list-decimal list-inside leading-relaxed font-sans">
            <li>Point your phone camera at the table QR code.</li>
            <li>Tap the link to open your server&apos;s profile.</li>
            <li>Choose an amount and pay directly with your UPI app.</li>
          </ol>
        </div>
      </div>

      <footer className="text-center pt-1 sm:pt-2 shrink-0">
        <span className="sr-only">rwrd</span>
        <img
          src={rwrdLogo}
          alt="rwrd"
          className="h-6 sm:h-8 w-auto object-contain mx-auto select-none shrink-0"
          loading="eager"
          decoding="sync"
        />
      </footer>
    </main>
  );
};
