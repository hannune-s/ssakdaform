"use client";

import { useState } from 'react';
import { Minus, Plus, Copy, CheckCircle2 } from 'lucide-react';
import {
  PricedFieldLike,
  parseNumericPrice,
  getEffectiveUnitLabel,
  calculatePricedFieldsSummary
} from '@/lib/formUtils';
import type { AccountItem } from './AccountInfoCard';

export function PricedQuantityControl({
  field,
  qty,
  isBulkApplied,
  onChangeQty,
  includeHiddenInput = true
}: {
  field: PricedFieldLike & { placeholder?: string };
  qty: number;
  isBulkApplied: boolean;
  onChangeQty: (nextQty: number) => void;
  includeHiddenInput?: boolean;
}) {
  const singlePrice = parseNumericPrice(field.unitPrice);
  const pairPrice = parseNumericPrice(field.twoPackPrice);
  const bulkUnit = pairPrice > 0 ? Math.round(pairPrice / 2) : singlePrice;
  const appliedUnit = isBulkApplied ? bulkUnit : singlePrice;
  const unit = getEffectiveUnitLabel(field);
  const subtotal = qty * appliedUnit;

  return (
    <div
      className={`rounded-xl border p-3.5 transition-all ${
        qty > 0
          ? 'bg-[#FAF7FF] border-[#8B5CF6] shadow-xs'
          : 'bg-white border-gray-300 shadow-2xs'
      }`}
    >
      {includeHiddenInput && (
        <input
          type="hidden"
          name={field.label || `item-${field.id}`}
          value={qty > 0 ? `${qty}${unit} (${subtotal.toLocaleString('ko-KR')}원)` : `0${unit}`}
        />
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap text-[12.5px] font-bold text-gray-700">
            <span>
              1{unit} {singlePrice.toLocaleString('ko-KR')}원
            </span>
            {pairPrice > 0 && (
              <span className="text-[#5B21B6] font-extrabold">
                · 2{unit} {pairPrice.toLocaleString('ko-KR')}원
              </span>
            )}
          </div>
          {pairPrice > 0 && (
            <p className="text-[11px] font-semibold text-gray-500 mt-0.5 break-keep">
              {isBulkApplied && qty > 0 ? (
                <span className="text-rose-600 font-extrabold">
                  ✓ 다팩 할인가 적용 중 ({unit}당 {bulkUnit.toLocaleString('ko-KR')}원)
                </span>
              ) : (
                <span>합계 2{unit} 이상 선택 시 {unit}당 {bulkUnit.toLocaleString('ko-KR')}원 적용</span>
              )}
            </p>
          )}
          {field.placeholder && (
            <p className="text-[11px] text-gray-400 mt-0.5 break-keep">{field.placeholder}</p>
          )}
        </div>

        {/* [-] 수량 [+] 스테퍼 */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeQty(Math.max(0, qty - 1))}
            disabled={qty <= 0}
            aria-label="수량 감소"
            className="w-9 h-9 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-35 text-gray-800 flex items-center justify-center transition-colors active:scale-95"
          >
            <Minus className="w-4 h-4" />
          </button>

          <div className="min-w-[54px] text-center">
            <span
              className={`text-[16px] font-black ${
                qty > 0 ? 'text-[#4C1D95]' : 'text-gray-400'
              }`}
            >
              {qty}
            </span>
            <span className="text-[12px] font-bold text-gray-500 ml-0.5">{unit}</span>
          </div>

          <button
            type="button"
            onClick={() => onChangeQty(qty + 1)}
            aria-label="수량 증가"
            className="w-9 h-9 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white flex items-center justify-center shadow-2xs transition-colors active:scale-95"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {qty > 0 && (
        <div className="mt-2.5 pt-2 border-t border-purple-200/70 flex items-center justify-between text-[12.5px]">
          <span className="font-semibold text-gray-600">선택 금액</span>
          <span className="font-extrabold text-[#4C1D95]">
            {subtotal.toLocaleString('ko-KR')}원
          </span>
        </div>
      )}
    </div>
  );
}

export function PricedTotalDepositBox({
  fields,
  quantities,
  accounts
}: {
  fields: PricedFieldLike[];
  quantities: Record<number, number>;
  accounts?: AccountItem[];
}) {
  const [copiedAcc, setCopiedAcc] = useState<string | null>(null);
  const summary = calculatePricedFieldsSummary(fields, quantities);

  if (!summary.hasPricedFields) return null;

  const hasAnyBulkRule = summary.pricedFields.some(f => parseNumericPrice(f.twoPackPrice) > 0);

  const handleCopy = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedAcc(num);
      setTimeout(() => setCopiedAcc(null), 2000);
    } catch {}
  };

  return (
    <div className="mt-4 mb-4 rounded-2xl border-2 border-[#C4B5FD] bg-gradient-to-r from-[#FAF7FF] via-[#F6F0FF] to-[#EFE7FF] p-4 shadow-xs">
      {summary.totalQty === 0 ? (
        <div className="text-center py-1">
          <p className="text-[13px] font-extrabold text-[#4C1D95]">
            수량을 선택하시면 입금하실 합계 금액이 자동 계산됩니다
          </p>
          {hasAnyBulkRule && (
            <p className="text-[11.5px] font-semibold text-[#6D28D9]/85 mt-0.5">
              종류 상관없이 합계 2팩 이상 선택 시 묶음 할인가가 자동 적용됩니다.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[12px] font-bold text-[#4C1D95] break-keep">
              {summary.pickedLines.join(' + ')} (총 {summary.totalQty}
              {getEffectiveUnitLabel(summary.pricedFields[0])})
            </span>
            {summary.savedAmount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">
                -{summary.savedAmount.toLocaleString('ko-KR')}원 할인 적용
              </span>
            )}
          </div>

          <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-purple-200/80">
            <span className="text-[14px] font-extrabold text-gray-900">총 입금하실 금액</span>
            <div className="text-right">
              {summary.savedAmount > 0 && (
                <span className="text-[12px] font-bold text-gray-400 line-through mr-2">
                  {summary.originalTotal.toLocaleString('ko-KR')}원
                </span>
              )}
              <span className="text-[21px] sm:text-[23px] font-black text-[#4C1D95] tracking-tight">
                {summary.finalTotal.toLocaleString('ko-KR')}원
              </span>
            </div>
          </div>

          {/* 수량을 골랐을 때만 바로 복사할 수 있는 입금 계좌 한 줄 표시 */}
          {Array.isArray(accounts) && accounts.length > 0 && (
            <div className="pt-2 border-t border-purple-200/70 space-y-1.5">
              {accounts.map((acc, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 bg-white/90 border border-purple-200/80 rounded-xl px-3 py-2"
                >
                  <div className="min-w-0 flex items-center gap-1.5 flex-wrap text-[12px]">
                    <span className="font-extrabold text-[#5B21B6]">{acc.bank}</span>
                    <span className="font-mono font-bold text-gray-900 text-[13.5px]">
                      {acc.accountNumber}
                    </span>
                    <span className="text-gray-500 font-medium">({acc.holder})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(acc.accountNumber)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-[11.5px] font-extrabold shrink-0 transition-colors active:scale-95"
                  >
                    {copiedAcc === acc.accountNumber ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                        <span>복사됨</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>계좌복사</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
