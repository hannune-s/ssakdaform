export const getSmartPlaceholder = (label: string): string => {
  if (!label) return "내용을 입력해주세요";
  if (label.includes('이름') || label.includes('성함') || label.includes('고객명') || label.includes('입금자')) return "예: 홍길동";
  if (label.includes('연락처') || label.includes('전화번호') || label.includes('휴대폰')) return "예: 010-0000-0000";
  if (label.includes('날짜') || label.includes('일정')) return "예: 2024-12-25";
  if (label.includes('시간')) return "예: 오후 2시 30분";
  if (label.includes('주소')) return "클릭하여 주소 검색";
  if (label.includes('메모') || label.includes('요청') || label.includes('기타') || label.includes('내용') || label.includes('사항')) return "자유롭게 남겨주세요";
  if (label.includes('인원') || label.includes('명')) return "예: 성인 2명";
  if (label.includes('상품')) return "예: 아이스 아메리카노 2잔";
  return `예: ${label}을(를) 입력해주세요`;
};

export interface PricedFieldLike {
  id: number;
  label?: string;
  unitPrice?: number;
  twoPackPrice?: number;
  unitLabel?: string;
}

export function parseNumericPrice(raw?: string | number | null): number {
  if (raw === undefined || raw === null) return 0;
  const digits = String(raw).replace(/[^\d]/g, '');
  if (!digits) return 0;
  const n = parseInt(digits, 10);
  return isNaN(n) ? 0 : n;
}

export function formatCommaNumber(num?: number | string | null): string {
  const n = parseNumericPrice(num);
  return n > 0 ? n.toLocaleString('ko-KR') : '';
}

export function getEffectiveUnitLabel(field: PricedFieldLike): string {
  // 사장님이 '1팩', '1개'처럼 숫자를 같이 적어도 숫자('1')를 자동으로 떼고 '팩', '개' 단위만 사용
  const custom = String(field.unitLabel || '').replace(/^[\d.,\s]+/, '').trim();
  if (custom) return custom;
  const lb = String(field.label || '');
  if (lb.includes('곰탕') || lb.includes('육수') || lb.includes('팩')) return '팩';
  return '개';
}

export function calculatePricedFieldsSummary(
  fields: PricedFieldLike[],
  quantities: Record<number, number>
) {
  const pricedFields = (fields || []).filter(f => parseNumericPrice(f.unitPrice) > 0);
  const totalQty = pricedFields.reduce((sum, f) => sum + Math.max(0, quantities[f.id] || 0), 0);
  const isBulkApplied = totalQty >= 2;

  let originalTotal = 0;
  let finalTotal = 0;
  const pickedLines: string[] = [];

  pricedFields.forEach(f => {
    const qty = Math.max(0, quantities[f.id] || 0);
    if (qty <= 0) return;
    const singlePrice = parseNumericPrice(f.unitPrice);
    const pairPrice = parseNumericPrice(f.twoPackPrice);
    const bulkUnit = pairPrice > 0 ? Math.round(pairPrice / 2) : singlePrice;
    const appliedUnit = isBulkApplied ? bulkUnit : singlePrice;

    originalTotal += singlePrice * qty;
    finalTotal += appliedUnit * qty;

    const cleanName = String(f.label || '상품').replace(/\s*수량\s*$/, '').trim() || String(f.label || '상품');
    const unit = getEffectiveUnitLabel(f);
    pickedLines.push(`${cleanName} ${qty}${unit}`);
  });

  const savedAmount = Math.max(0, originalTotal - finalTotal);

  return {
    hasPricedFields: pricedFields.length > 0,
    pricedFields,
    totalQty,
    isBulkApplied,
    originalTotal,
    finalTotal,
    savedAmount,
    pickedLines
  };
}
