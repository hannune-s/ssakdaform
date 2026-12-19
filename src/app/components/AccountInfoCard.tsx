"use client";

import { useState } from 'react';
import { CreditCard, Copy, CheckCircle2, ChevronDown } from 'lucide-react';

export interface AccountItem {
  bank: string;
  accountNumber: string;
  holder: string;
}

// 결제 및 계좌 안내: 평소에는 한 줄로 접혀 있고, 누르면 계좌번호·예금주가 펼쳐집니다.
// (예금주 이름이 처음부터 공개되지 않도록 접이식으로 제공)
export default function AccountInfoCard({
  accounts,
  paymentLink,
  className = 'mb-3'
}: {
  accounts: AccountItem[];
  paymentLink?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const hasAccounts = Array.isArray(accounts) && accounts.length > 0;
  const hasPaymentLink = Boolean(paymentLink && String(paymentLink).trim());
  if (!hasAccounts && !hasPaymentLink) return null;

  const handleCopy = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopied(num);
      setTimeout(() => setCopied(null), 2000);
    } catch {}
  };

  return (
    <div
      className={`${className} rounded-xl border border-[#E8D9B8] bg-[#FBF5E8] overflow-hidden`}
    >
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        className="w-full h-[46px] px-3.5 flex items-center justify-between text-left hover:bg-[#F7EEDB] transition-colors"
      >
        <span className="flex items-center gap-2 text-[13.5px] font-bold tracking-tight text-purple-950">
          <CreditCard className="w-4 h-4 text-purple-500" />
          결제 및 계좌 안내
        </span>
        <span className="flex items-center gap-0.5 text-[12px] font-semibold text-[#8A6D2F]">
          {open ? '접기' : '펼쳐보기'}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {open && (
        <div className="px-3.5 pb-3 pt-1 space-y-2 border-t border-[#E8D9B8]/70">
          {hasAccounts &&
            accounts.map((acc, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 pt-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 flex-1 min-w-0">
                  <span className="text-[12px] font-bold text-purple-700">{acc.bank}</span>
                  <span className="text-[15px] font-bold font-mono text-gray-900 tracking-tight">
                    {acc.accountNumber}
                  </span>
                  <span className="text-[12px] font-medium text-gray-500">{acc.holder}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(acc.accountNumber)}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1 bg-white rounded-lg text-[12px] font-bold text-gray-700 hover:bg-gray-50 active:scale-95 transition-all shrink-0 shadow-sm border border-purple-100"
                >
                  {copied === acc.accountNumber ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-gray-400" />
                  )}
                  <span>{copied === acc.accountNumber ? '복사됨' : '복사'}</span>
                </button>
              </div>
            ))}

          {hasPaymentLink && (
            <div className={hasAccounts ? 'pt-2 border-t border-[#E8D9B8]/70' : 'pt-2'}>
              <p className="text-[12px] font-bold text-purple-950 mb-1.5">비대면 카드 결제</p>
              <a
                href={
                  String(paymentLink).startsWith('http')
                    ? String(paymentLink)
                    : `https://${paymentLink}`
                }
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-bold rounded-xl transition-colors text-[13.5px] shadow-sm active:scale-[0.98]"
              >
                <CreditCard className="w-4 h-4" />
                결제하러 가기
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
