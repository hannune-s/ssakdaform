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

export function findMatchedCustomForm(
  customForms: any[] | undefined | null,
  formId?: string | null,
  responseData?: Record<string, any> | null
) {
  if (!Array.isArray(customForms) || customForms.length === 0) return null;
  const fid = String(formId || '');

  if (fid) {
    const direct = customForms.find(
      (f: any) =>
        String(f?.id) === fid ||
        String(f?.shortCode) === fid ||
        String(f?.formTitle) === fid
    );
    if (direct) return direct;
  }

  // 저장된 _formTitle / formTitle 이 있으면 제목으로 매칭
  const savedTitle = String(responseData?._formTitle || responseData?.formTitle || '').trim();
  if (savedTitle) {
    const byTitle = customForms.find((f: any) => String(f?.formTitle || '').trim() === savedTitle);
    if (byTitle) return byTitle;
  }

  // 사장님이 같은 폼을 지우고 새로 만들어 form_id(custom-...)가 바뀐 경우, 입력 항목 이름 유사도로 자동 매칭
  if (responseData && typeof responseData === 'object') {
    const dataKeys = Object.keys(responseData).filter(
      k => !k.startsWith('_') && k !== 'formTitle' && k !== '총 입금 금액'
    );
    if (dataKeys.length >= 2) {
      let bestForm: any = null;
      let bestRatio = 0;
      for (const f of customForms) {
        const fieldLabels = new Set(
          (Array.isArray(f?.fields) ? f.fields : [])
            .map((fld: any) => String(fld?.label || '').trim())
            .filter(Boolean)
        );
        if (fieldLabels.size === 0) continue;
        const matchCount = dataKeys.filter(k => fieldLabels.has(k.trim())).length;
        const ratio = matchCount / dataKeys.length;
        if (matchCount >= 2 && ratio >= 0.6 && ratio > bestRatio) {
          bestRatio = ratio;
          bestForm = f;
        }
      }
      if (bestForm) return bestForm;
    }
  }

  return null;
}

function isTrailingMemoField(key: string): boolean {
  return /기타\s*요청|요청\s*사항|기타\s*사항|남기실|추가\s*메모|^메모$|^비고$|문의\s*사항/.test(key.trim());
}

function getFallbackFieldRank(key: string): number {
  const k = key.trim();
  if (isTrailingMemoField(k)) return 9000;
  if (/이름|성함|고객명|예약자|신청자|주문자/.test(k)) return 100;
  if (/연락처|전화번호|휴대폰|핸드폰/.test(k)) return 200;
  if (/입금자/.test(k)) return 300;
  if (/수량|상품|품목|메뉴/.test(k)) return 400;
  if (k === '총 입금 금액' || /입금\s*금액|결제\s*금액|합계/.test(k)) return 500;
  if (/날짜|일자|픽업일|예약일/.test(k)) return 600;
  if (/시간/.test(k)) return 700;
  if (/주소|배송지/.test(k)) return 800;
  return 1000;
}

export function buildCanonicalFieldOrder(fields: any[] | undefined | null): string[] {
  if (!Array.isArray(fields) || fields.length === 0) return [];
  const labels: string[] = [];
  let lastPricedOrQtyIdx = -1;

  fields.forEach((f: any) => {
    const label = String(f?.label || '').trim();
    if (!label) return;
    labels.push(label);
    if (parseNumericPrice(f?.unitPrice) > 0 || /수량/.test(label)) {
      lastPricedOrQtyIdx = labels.length - 1;
    }
  });

  if (!labels.includes('총 입금 금액')) {
    if (lastPricedOrQtyIdx >= 0) {
      labels.splice(lastPricedOrQtyIdx + 1, 0, '총 입금 금액');
    } else {
      labels.push('총 입금 금액');
    }
  }

  return labels;
}

export function sortFormResponseEntries<T = any>(
  entries: [string, T][],
  data?: Record<string, any> | null,
  matchedForm?: any | null
): [string, T][] {
  const savedOrder: string[] = Array.isArray(data?._fieldOrder)
    ? data!._fieldOrder.map((x: any) => String(x))
    : buildCanonicalFieldOrder(matchedForm?.fields);

  const orderMap = new Map<string, number>();
  savedOrder.forEach((label, idx) => {
    if (!orderMap.has(label)) {
      orderMap.set(label, idx);
    }
  });

  if (!orderMap.has('총 입금 금액') && savedOrder.length > 0) {
    let lastQtyRank = -1;
    savedOrder.forEach((label, idx) => {
      if (/수량/.test(label)) lastQtyRank = idx;
    });
    if (lastQtyRank >= 0) {
      orderMap.set('총 입금 금액', lastQtyRank + 0.5);
    }
  }

  return [...entries].sort(([keyA], [keyB]) => {
    const memoA = isTrailingMemoField(keyA);
    const memoB = isTrailingMemoField(keyB);
    if (memoA !== memoB) return memoA ? 1 : -1;

    const hasA = orderMap.has(keyA);
    const hasB = orderMap.has(keyB);
    if (hasA && hasB) {
      return (orderMap.get(keyA) as number) - (orderMap.get(keyB) as number);
    }
    if (hasA && !hasB) return -1;
    if (!hasA && hasB) return 1;
    return getFallbackFieldRank(keyA) - getFallbackFieldRank(keyB);
  });
}
